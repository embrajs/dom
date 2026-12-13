import { trackLeaks } from "@embra/disposable/debug";
import { computed, flush, writable } from "@embra/reactivity";
import { inspect } from "@embra/reactivity/debug";
import { describe, expect, it, vi } from "vitest";
import { bindAttr, bindValue, cls, el, view, viewScope, when } from "../src";
import { setDevMode } from "./setup";

describe("cls", () => {
  it("flattens in order, preserves empty static output and computes only when needed", () => {
    expect(cls(false, null, undefined, ["", {}])).toBe("");
    expect(cls("a", ["b", [{ c: true, d: false, "e f": true }]])).toBe("a b c e f");
    const name = writable("a");
    const active = writable(false);
    const names = cls(["base", [name]], { hot: active });
    const node = el("span");
    expect(inspect(name)?.subs).toHaveLength(0);
    const stop = bindAttr(node, "class", names);
    expect(inspect(name)?.subs).toHaveLength(1);
    expect(node.className).toBe("base a");
    name.set("b");
    active.set(true);
    flush();
    expect(node.className).toBe("base b hot");
    stop();
    name.set("c");
    flush();
    expect(node.className).toBe("base b hot");
    expect(inspect(name)?.subs).toHaveLength(0);
    expect(cls([] as (typeof name)[])).toBe("");
  });
});

it("skips identical class strings and distinguishes zero progress from missing progress", () => {
  const value = writable<number | null>(null);
  const token = writable<string | null>(null);
  const s = viewScope();
  const node = s.h("progress", { attrs: { value }, className: cls("bar", token) });
  const writes = vi.spyOn(node, "className", "set");
  expect(node.hasAttribute("value")).toBe(false);
  value.set(0);
  token.set("");
  flush();
  expect(node.getAttribute("value")).toBe("0");
  expect(writes).not.toHaveBeenCalled();
  token.set("done");
  flush();
  expect(writes).toHaveBeenCalledTimes(1);
  s.dispose();
});

describe.each([true, false])("HTML builder (dev=%s)", (dev) => {
  it("owns signals, nested child arrays and listeners until disposal", () => {
    setDevMode(dev);
    const s = viewScope({ name: "widget" });
    const h = s.getH();
    const text = writable<string | null>("start");
    const busy = writable(false);
    const color = writable("red");
    const click = vi.fn();
    const node = h(
      "button",
      {
        title: undefined,
        type: "button",
        disabled: busy,
        className: cls("btn", { "busy dim": busy }),
        style: { color, "--gap": "2px" },
        attrs: { "aria-label": text, "data-id": 4 },
        on: { click, focus: undefined },
      },
      null,
      false,
      undefined,
      0,
      "",
      [h("i", "icon"), [text]],
    );
    expect(node.textContent).toBe("0iconstart");
    expect(node.childNodes).toHaveLength(4);
    expect(node.getAttribute("data-id")).toBe("4");
    expect(node.style.getPropertyValue("--gap")).toBe("2px");
    expect(node.style.color).toBe("red");
    expect(node.getAttribute("aria-label")).toBe("start");
    expect(node.className).toBe("btn");
    node.click();
    busy.set(true);
    text.set(null);
    color.set("blue");
    flush();
    expect(node.disabled).toBe(true);
    expect(node.className).toBe("btn busy dim");
    expect(node.style.color).toBe("blue");
    expect(node.textContent).toBe("0icon");
    expect(node.hasAttribute("aria-label")).toBe(false);
    const label = h("span", text);
    const prefixed = h("span", "v:", text);
    const mixed = h("span", ["a", null, text] as const);
    text.set("ok");
    flush();
    expect(label.textContent).toBe("ok");
    expect(prefixed.textContent).toBe("v:ok");
    expect(mixed.textContent).toBe("aok");
    expect(h("div", null).childNodes).toHaveLength(0);
    expect(h(null)).toBeNull();
    s.dispose();
    busy.set(false);
    text.set("late");
    flush();
    node.dispatchEvent(new Event("click"));
    expect(click).toHaveBeenCalledTimes(1);
    expect(node.disabled).toBe(true);
    expect(label.textContent).toBe("ok");
    expect(() => h("div")).toThrow(ReferenceError);
    expect(() => s.h(false)).toThrow(ReferenceError);
  });

  it("preserves text and form initialization across both HTML entry points", () => {
    setDevMode(dev);
    const s = viewScope();
    const h = s.getH();
    const label = writable("second");
    const select = h(
      "select",
      { value: "b" },
      h("option", { value: "a" }, "first"),
      h("option", { value: "b" }, label),
    );
    const plain = el(
      "select",
      { value: "b" },
      el("option", { value: "a" }, "first"),
      el("option", { value: "b" }, "second"),
    );
    expect(select.outerHTML).toBe(plain.outerHTML);
    expect(select.selectedIndex).toBe(1);
    expect(plain.selectedIndex).toBe(1);
    expect(h("span", "").childNodes).toHaveLength(1);
    expect(h("span", 0).textContent).toBe("0");
    label.set("updated");
    flush();
    expect(select.options[1].text).toBe("updated");
    expect(plain.options[1].text).toBe("second");
    s.dispose();
  });

  it("defers form properties and leaves write-back to setup", () => {
    setDevMode(dev);
    const s = viewScope();
    const h = s.getH();
    const value = writable("b"),
      checked = writable(true);
    const a = vi.fn(),
      b = vi.fn(),
      external = vi.fn();
    const select = h(
      "select",
      {
        value,
        setup(node, owner) {
          expect(node.value).toBe("b");
          expect(node.options).toHaveLength(2);
          owner.use(a);
          owner.use(b);
          return a;
        },
      },
      h("option", "a"),
      h("option", "b"),
    );
    const box = h("input", { checked, type: "checkbox", setup: () => external });
    expect(box.checked).toBe(true);
    box.click();
    expect(checked.get()).toBe(true);
    select.value = "a";
    select.dispatchEvent(new Event("change"));
    expect(value.get()).toBe("b");
    const input = h("input", { setup: (node, owner) => owner.use(bindValue(node, value)) });
    input.value = "a";
    input.dispatchEvent(new Event("input"));
    expect(value.get()).toBe("a");
    const range = h("input", { value: "150", type: "range", max: "200" });
    expect(range.value).toBe("150");
    s.dispose();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    expect(external).not.toHaveBeenCalled();
  });

  it("unwinds siblings, array items and partially configured elements", () => {
    setDevMode(dev);
    const report = trackLeaks(() => {
      const clean = vi.fn(),
        click = vi.fn();
      const child = () =>
        view((s) => {
          s.use(clean);
          return s.h("i");
        });
      let button!: HTMLButtonElement;
      expect(() =>
        view((s) =>
          s.h(
            "main",
            s.h(child()),
            [1, 2, 3].map((i) =>
              i === 3
                ? s.h("button", {
                    on: { click },
                    setup(node) {
                      button = node;
                      throw Error("boom");
                    },
                  })
                : s.h(child()),
            ),
          ),
        ),
      ).toThrow("boom");
      button.click();
      expect(click).not.toHaveBeenCalled();
      expect(clean).toHaveBeenCalledTimes(3);
      const bad = computed<string>(() => {
        throw Error("initial");
      });
      expect(() => view((s) => s.h("p", { setup: undefined }, bad))).toThrow("initial");
      expect(() => view((s) => s.h("input", { type: "file", value: "bad" }))).toThrow();
    });
    expect(report.leaks).toEqual([]);
  });
});

it("guards invalid children, async setup and text-only targets", () => {
  const s = viewScope();
  expect(() => s.h((() => {}) as any)).toThrow(/component first/);
  const child = view((x) => x.h("p"));
  expect(() => s.h("p", child as any)).toThrow(/Adopt/);
  expect(() => s.h("p", [child as any])).toThrow(/adopt/);
  expect(() => s.h("p", "x", (() => {}) as any)).toThrow(/adopt/);
  child.dispose();
  expect(() => s.h("p", { class: "a" } as any)).toThrow(/does not accept "class"/);
  expect(() => s.h("p", { ref: () => {} } as any)).toThrow(/does not accept "ref"/);
  expect(() => s.h("p", { on: { click: writable(() => {}) } } as any)).toThrow(/fixed event handler/);
  expect(s.h("p", { on: undefined }).tagName).toBe("P");
  expect(() => s.h("p", { setup: async () => {} })).toThrow(/synchronous/);
  const iframe = document.createElement("iframe");
  document.body.append(iframe);
  const foreignPromise = (iframe.contentWindow as unknown as Window & typeof globalThis).Promise.resolve();
  expect(() => s.h("p", { setup: () => foreignPromise })).toThrow(/synchronous/);
  iframe.remove();
  expect(() => s.h("p", { attrs: { "aria-busy": true } })).toThrow(/ARIA/);
  expect(() => s.h("p", writable(el("i")) as any)).toThrow(/expects a string/);
  const text = writable("one");
  expect(s.h("p", { setup: () => {} }, text).textContent).toBe("one");
  expect(() => s.h("p", { setup: (p) => p.append(el("i")) }, text)).toThrow(/non-text/);
  const node = s.h("p", text);
  node.append(el("i"));
  text.set("two");
  expect(() => flush()).toThrow(/non-text/);
  expect(node.firstElementChild).not.toBeNull();
  s.dispose();
});

it("requires local fragment ownership at roots, branch returns and inside child arrays", () => {
  const report = trackLeaks(() => {
    const open = writable(true);
    const region = () => when(open, (b) => b.h("span", "ok"));
    const raw = region();
    expect(() => view(() => raw.el)).toThrow(/raw control-flow/);
    expect(() => view((s) => s.h("main", raw.el))).toThrow(/raw control-flow/);
    raw.dispose();
    for (const nested of [true, false]) {
      expect(() =>
        view((s) => {
          const frag = s.h(region());
          return when(open, (b) => (nested ? b.h("div", [[frag]]) : frag));
        }),
      ).toThrow(/raw control-flow/);
    }
    const good = view((s) => s.h("main", s.h(view((b) => b.h(region())))));
    expect(good.el.textContent).toBe("ok");
    good.dispose();
  });
  expect(report.leaks).toEqual([]);
});

it("checks the owner even for a previously unused standalone scope and cached builder", () => {
  const outer = viewScope();
  const h = outer.getH();
  expect(() => view(() => h("div"))).toThrow(/Outer/);
  let stale!: typeof h;
  const app = view((s) => {
    stale = s.getH();
    return stale("span");
  });
  expect(() => stale("div")).toThrow(/after/);
  app.dispose();
  outer.dispose();
});
