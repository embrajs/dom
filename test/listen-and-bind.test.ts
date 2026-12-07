import { scope } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { batch, derived, flush, withSetter, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { createH, listen } from "../src";

describe("listen", () => {
  it("attaches and detaches DOM event listeners", () => {
    const btn = document.createElement("button");
    const calls: number[] = [];
    const off = listen(btn, "click", () => calls.push(1));

    btn.click();
    expect(calls).toEqual([1]);

    off();
    btn.click();
    expect(calls).toEqual([1]);
  });

  it("composes cleanly with scope", () => {
    const s = scope();
    const el = document.createElement("div");
    let count = 0;
    s.use(
      listen(
        el,
        "custom",
        () => {
          count++;
        },
        { capture: true },
      ),
    );

    el.dispatchEvent(new Event("custom"));
    expect(count).toBe(1);

    s.dispose();
    el.dispatchEvent(new Event("custom"));
    expect(count).toBe(1);
  });
});

describe("h() bindings", () => {
  it("applies purely static bindings without registering unnecessary cleanups", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const span = h("span", { attrs: { "data-ready": true } }, "static");
      expect(span.textContent).toBe("static");
      expect(span.getAttribute("data-ready")).toBe("");
      expect(s.size).toBe(0);
      s.dispose();
    });
    expect(report.leaks).toEqual([]);
  });

  it("binds static and reactive text and cleans up on dispose", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const text$ = writable<string | number | null | undefined>("hello");
      const span = h("span", text$);
      expect(span.textContent).toBe("hello");

      text$.set(42);
      flush();
      expect(span.textContent).toBe("42");

      text$.set(null);
      flush();
      expect(span.textContent).toBe("");

      text$.set(undefined);
      flush();
      expect(span.textContent).toBe("");

      s.dispose();
      text$.set("after-dispose");
      flush();
      expect(span.textContent).toBe("");
    });
    expect(report.leaks).toEqual([]);
  });

  it("binds static and reactive class forms (strings, falsy, maps, nested arrays, and single-level Readables)", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);

      // Purely static forms register zero cleanups on scope
      const sStatic = scope();
      const hs = createH(sStatic);
      expect(hs("div", { class: "flex items-center w-0.5 hover:bg-blue-500" }).className).toBe(
        "flex items-center w-0.5 hover:bg-blue-500",
      );
      expect(hs("div", { class: false }).className).toBe("");
      expect(hs("div", { class: null }).className).toBe("");
      expect(
        hs("div", { class: ["card", false, true, null, undefined, "", ["p-4", { rounded: true, hidden: false }]] })
          .className,
      ).toBe("card p-4 rounded");
      expect(hs("div", { class: { fixed: true, off: false, "text-sm": true } }).className).toBe("fixed text-sm");
      expect(sStatic.size).toBe(0);
      sStatic.dispose();

      // Static array combining base Tailwind classes, reactive variant string, and per-key reactive map
      const variant$ = writable<string | false | null>("btn btn-primary");
      const active$ = writable(false);
      const error$ = writable(true);
      const div = h("div", {
        class: [
          "btn px-3",
          false,
          variant$,
          {
            active: active$,
            "bg-red text-white": error$,
            fixed: true,
            off: false,
          },
        ],
      });
      expect(div.className).toBe("btn px-3 btn btn-primary bg-red text-white fixed");

      // Switching variant$ from "btn btn-primary" -> "btn-secondary" never clobbers static "btn",
      // and batched multi-signal updates coalesce cleanly
      batch(() => {
        variant$.set("btn-secondary");
        active$.set(true);
        error$.set(false);
      });
      flush();
      expect(div.className).toBe("btn px-3 btn-secondary active fixed");

      variant$.set(null);
      flush();
      expect(div.className).toBe("btn px-3 active fixed");

      // Reactive whole ClassValue (string, array with falsy, and record inside Readable) + single derived evaluation on mount
      const mode$ = writable<"primary" | "danger" | "empty">("primary");
      let derivedRuns = 0;
      const wholeClass$ = derived(mode$, (m) => {
        derivedRuns++;
        if (m === "empty") {
          return false;
        }
        return [
          "base",
          m === "primary" ? "is-primary" : ["is-danger", false, { "ring bold": true, unused: false }],
          { kept: true },
        ];
      });
      const box = h("div", { class: wholeClass$ });
      expect(derivedRuns).toBe(1);
      expect(box.className).toBe("base is-primary kept");

      mode$.set("danger");
      flush();
      expect(box.className).toBe("base is-danger ring bold kept");

      mode$.set("empty");
      flush();
      expect(box.className).toBe("");

      // Standalone Readable<string | null>
      const theme$ = writable<string | null>("dark");
      const themed = h("div", { class: theme$ });
      expect(themed.className).toBe("dark");
      theme$.set(null);
      flush();
      expect(themed.className).toBe("");

      s.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("binds static, per-property reactive, and whole reactive style maps", () => {
    const s = scope();
    const h = createH(s);
    const ratio$ = writable<string | null>("50%");
    const bg$ = writable<string | undefined>("red");

    const div = h("div", { style: { "--ratio": ratio$, backgroundColor: bg$, display: "grid", margin: "" } });
    expect(div.style.getPropertyValue("--ratio")).toBe("50%");
    expect(div.style.getPropertyValue("background-color")).toBe("red");
    expect(div.style.getPropertyValue("display")).toBe("grid");

    ratio$.set(null);
    bg$.set("");
    flush();
    expect(div.style.getPropertyValue("--ratio")).toBe("");
    expect(div.style.getPropertyValue("background-color")).toBe("");

    // Whole reactive style map
    const rect$ = writable<{ x: number; y: number; bg: string | null }>({ x: 10, y: 20, bg: "blue" });
    const overlay = h("div", {
      style: derived(rect$, (r) =>
        r.bg !== null
          ? { left: `${r.x}px`, top: `${r.y}px`, backgroundColor: r.bg, "--x": String(r.x) }
          : { left: `${r.x}px`, backgroundColor: "" },
      ),
    });
    overlay.style.setProperty("position", "fixed");
    expect(overlay.style.getPropertyValue("position")).toBe("fixed");
    expect(overlay.style.getPropertyValue("left")).toBe("10px");
    expect(overlay.style.getPropertyValue("top")).toBe("20px");
    expect(overlay.style.getPropertyValue("background-color")).toBe("blue");
    expect(overlay.style.getPropertyValue("--x")).toBe("10");

    rect$.set({ x: 30, y: 0, bg: null });
    flush();
    expect(overlay.style.getPropertyValue("position")).toBe("fixed");
    expect(overlay.style.getPropertyValue("left")).toBe("30px");
    expect(overlay.style.getPropertyValue("top")).toBe("");
    expect(overlay.style.getPropertyValue("background-color")).toBe("");
    expect(overlay.style.getPropertyValue("--x")).toBe("");

    s.dispose();
  });

  it("binds static, per-key reactive, and whole reactive attributes and properties", () => {
    const s = scope();
    const h = createH(s);
    const expanded$ = writable<boolean | string | null>(true);
    const disabled$ = writable(false);

    const btn = h("button", {
      attrs: { "aria-expanded": expanded$, "data-n": 5, "data-off": false },
      disabled: disabled$,
      tabIndex: 2,
      id: undefined,
    });

    expect(btn.getAttribute("aria-expanded")).toBe("");
    expect(btn.getAttribute("data-n")).toBe("5");
    expect(btn.hasAttribute("data-off")).toBe(false);
    expect(btn.disabled).toBe(false);
    expect(btn.tabIndex).toBe(2);
    expect(btn.id).toBe("");

    expanded$.set("true");
    disabled$.set(true);
    flush();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.disabled).toBe(true);

    expanded$.set(null);
    flush();
    expect(btn.hasAttribute("aria-expanded")).toBe(false);

    // Whole reactive attrs map (also verifies unchanged keys do not rewrite DOM)
    const state$ = writable<"open" | "closed">("open");
    const el = h("div", {
      attrs: derived(state$, (st) =>
        st === "open"
          ? { "aria-expanded": "true", "data-same": "keep", "data-open": true, "data-code": 200, "data-off": false }
          : { "aria-expanded": "false", "data-same": "keep", "data-code": null },
      ),
    });
    el.setAttribute("data-static", "1");
    expect(el.getAttribute("data-static")).toBe("1");
    expect(el.getAttribute("aria-expanded")).toBe("true");
    expect(el.getAttribute("data-same")).toBe("keep");
    expect(el.getAttribute("data-open")).toBe("");
    expect(el.getAttribute("data-code")).toBe("200");
    expect(el.hasAttribute("data-off")).toBe(false);

    const setAttrSpy = vi.spyOn(el, "setAttribute");
    state$.set("closed");
    flush();
    expect(setAttrSpy).toHaveBeenCalledTimes(1);
    expect(setAttrSpy).toHaveBeenCalledWith("aria-expanded", "false");
    setAttrSpy.mockRestore();
    expect(el.getAttribute("data-static")).toBe("1");
    expect(el.getAttribute("aria-expanded")).toBe("false");
    expect(el.getAttribute("data-same")).toBe("keep");
    expect(el.hasAttribute("data-open")).toBe(false);
    expect(el.hasAttribute("data-code")).toBe(false);

    // Keys matching Object.prototype names are cleaned up properly when removed
    const protoKey$ = writable<string | null>("constructor");
    const protoBox = h("div", {
      attrs: derived(protoKey$, (k) => (k ? { [k]: "1" } : {})),
    });
    expect(protoBox.getAttribute("constructor")).toBe("1");
    protoKey$.set(null);
    flush();
    expect(protoBox.hasAttribute("constructor")).toBe(false);

    s.dispose();
  });

  it("binds static, read-only Readable, and two-way Writable form value with IME handling and <select> children", () => {
    const s = scope();
    const h = createH(s);

    const staticInput = h("input", { value: "init" });
    expect(staticInput.value).toBe("init");

    const src$ = writable("hello");
    const ro$ = derived(src$, (v) => v.toUpperCase());
    const roInput = h("input", { value: ro$ });
    expect(roInput.value).toBe("HELLO");
    src$.set("world");
    expect(roInput.value).toBe("WORLD");

    const raw$ = writable("12");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));
    const input = h("input", { value: digits$ });
    expect(input.value).toBe("12");

    input.value = "123";
    input.dispatchEvent(new Event("input"));
    expect(raw$.peek()).toBe("123");
    expect(input.value).toBe("123");

    input.value = "123abc";
    input.dispatchEvent(new Event("input"));
    expect(raw$.peek()).toBe("123");
    expect(input.value).toBe("123");

    raw$.set("99");
    expect(input.value).toBe("99");

    const text$ = writable("");
    const imeInput = h("input", { value: text$ });

    imeInput.dispatchEvent(new Event("compositionstart"));
    imeInput.value = "ni";
    imeInput.dispatchEvent(new Event("input"));
    expect(text$.peek()).toBe("");

    text$.set("ext");
    expect(imeInput.value).toBe("ni");

    imeInput.value = "你";
    imeInput.dispatchEvent(new Event("compositionend"));
    expect(text$.peek()).toBe("你");

    // IME compositionend also snaps DOM back when a custom setter clamps/rejects the composed text
    input.dispatchEvent(new Event("compositionstart"));
    input.value = "99汉字";
    input.dispatchEvent(new Event("compositionend"));
    expect(raw$.peek()).toBe("99");
    expect(input.value).toBe("99");

    // <select> binds value after children are appended so initial non-first option is selected
    const sel$ = writable("b");
    const select = h("select", { value: sel$ }, [h("option", { value: "a" }, "A"), h("option", { value: "b" }, "B")]);
    expect(select.value).toBe("b");
    select.value = "a";
    select.dispatchEvent(new Event("change"));
    expect(sel$.peek()).toBe("a");

    // <textarea> supports two-way value sync with IME, and non-form value elements (e.g. <progress>) sync without input listeners
    const note$ = writable("a");
    const textarea = h("textarea", { value: note$ });
    expect(textarea.value).toBe("a");
    textarea.value = "ab";
    textarea.dispatchEvent(new Event("input"));
    expect(note$.peek()).toBe("ab");

    const pct$ = writable(40);
    const progress = h("progress", { value: pct$, max: 100 });
    expect(progress.max).toBe(100);
    expect(progress.value).toBe(40);
    pct$.set(75);
    expect(progress.value).toBe(75);

    s.dispose();
  });

  it("binds static, read-only Readable, and two-way Writable checked state", () => {
    const s = scope();
    const h = createH(s);

    const staticCb = h("input", { checked: true, type: "checkbox" });
    expect(staticCb.checked).toBe(true);

    const flag$ = writable(false);
    const roCb = h("input", { attrs: { type: "checkbox" }, checked: derived(flag$, (v) => v) });
    expect(roCb.checked).toBe(false);
    flag$.set(true);
    expect(roCb.checked).toBe(true);

    const rw$ = writable(false);
    const rwCb = h("input", { attrs: { type: "checkbox" }, checked: rw$ });
    expect(rwCb.checked).toBe(false);

    rwCb.checked = true;
    rwCb.dispatchEvent(new Event("change"));
    expect(rw$.peek()).toBe(true);

    rw$.set(true);
    expect(rwCb.checked).toBe(true);

    rw$.set(false);
    expect(rwCb.checked).toBe(false);

    const locked$ = writable(false);
    const guardedCb$ = withSetter(locked$, () => {});
    const guardedCb = h("input", { attrs: { type: "checkbox" }, checked: guardedCb$ });
    guardedCb.checked = true;
    guardedCb.dispatchEvent(new Event("change"));
    expect(guardedCb.checked).toBe(false);

    s.dispose();
  });

  it("binds event handlers and ignores undefined entries", () => {
    const s = scope();
    const h = createH(s);
    const onClick = vi.fn();

    const btn = h("button", { on: { click: onClick, mouseenter: undefined } });
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);

    s.dispose();
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("runs ref callbacks and registers returned DisposableLike cleanups", () => {
    const report = trackLeaks(() => {
      const cleanup = vi.fn();
      const disposeObj = { dispose: vi.fn() };

      const s1 = scope();
      createH(s1)("div", { ref: () => cleanup });
      expect(cleanup).not.toHaveBeenCalled();
      s1.dispose();
      expect(cleanup).toHaveBeenCalledTimes(1);

      const s2 = scope();
      createH(s2)("div", { ref: () => disposeObj });
      s2.dispose();
      expect(disposeObj.dispose).toHaveBeenCalledTimes(1);

      // Returning an array of DisposableLike / null / undefined registers all non-nullish cleanups in LIFO order
      const order: string[] = [];
      const sArr = scope();
      createH(sArr)("div", {
        ref: () => [
          () => order.push("first"),
          null,
          undefined,
          {
            dispose: () => {
              order.push("second");
            },
          },
        ],
      });
      sArr.dispose();
      expect(order).toEqual(["second", "first"]);

      // Returning undefined (no return) or null registers no cleanup
      const seen: Element[] = [];
      const s3 = scope();
      const el3 = createH(s3)("div", {
        ref: (el) => {
          seen.push(el);
        },
      });
      createH(s3)("div", { ref: () => null });
      expect(seen).toEqual([el3]);
      expect(s3.size).toBe(0);
      s3.dispose();
    });

    expect(report.leaks).toEqual([]);
  });
});
