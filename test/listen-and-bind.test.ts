import { scope } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { derived, flush, withSetter, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { bind, listen } from "../src";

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

describe("bind", () => {
  it("returns a no-op disposer with zero leaks for purely static bindings", () => {
    const report = trackLeaks(() => {
      const span = document.createElement("span");
      const stop = bind(span, { text: "static", attrs: { "data-ready": true } });
      expect(span.textContent).toBe("static");
      expect(span.getAttribute("data-ready")).toBe("");
      // Even without calling stop(), no scope is leaked for static-only bindings
      stop();
    });
    expect(report.leaks).toEqual([]);
  });

  it("binds static and reactive text and cleans up on dispose", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const span = document.createElement("span");
      const text$ = writable<string | number | null | undefined>("hello");
      s.use(bind(span, { text: text$ }));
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

  it("binds classList static maps (including multi-token keys) and whole reactive maps", () => {
    const s = scope();
    const div = document.createElement("div");
    div.className = "existing";

    const active$ = writable(false);
    const error$ = writable(true);

    s.use(
      bind(div, {
        classList: {
          active: active$,
          "bg-red text-white": error$,
          fixed: true,
          off: false,
          "   ": true,
        },
      }),
    );
    expect(div.className).toBe("existing bg-red text-white fixed");

    active$.set(true);
    error$.set(false);
    flush();
    expect(div.classList.contains("active")).toBe(true);
    expect(div.classList.contains("bg-red")).toBe(false);
    expect(div.classList.contains("text-white")).toBe(false);
    expect(div.classList.contains("existing")).toBe(true);
    expect(div.classList.contains("fixed")).toBe(true);

    // Whole reactive classList map (e.g. dynamic variant)
    const box = document.createElement("div");
    box.className = "btn";
    const variant$ = writable<"primary" | "danger">("primary");
    const classMap$ = derived(variant$, (v) => ({
      [v]: true,
      "ring bold": v === "danger",
      kept: true,
      unused: false,
    }));
    s.use(bind(box, { classList: classMap$ }));
    expect(box.className).toBe("btn primary kept");

    variant$.set("danger");
    flush();
    expect(box.className).toBe("btn kept danger ring bold");

    variant$.set("primary");
    flush();
    expect(box.className).toBe("btn kept primary");

    s.dispose();
  });

  it("binds static, per-property reactive, and whole reactive style maps", () => {
    const s = scope();
    const div = document.createElement("div");
    const ratio$ = writable<string | null>("50%");
    const bg$ = writable<string | undefined>("red");

    s.use(bind(div, { style: { "--ratio": ratio$, backgroundColor: bg$, display: "grid", margin: "" } }));
    expect(div.style.getPropertyValue("--ratio")).toBe("50%");
    expect(div.style.getPropertyValue("background-color")).toBe("red");
    expect(div.style.getPropertyValue("display")).toBe("grid");

    ratio$.set(null);
    bg$.set("");
    flush();
    expect(div.style.getPropertyValue("--ratio")).toBe("");
    expect(div.style.getPropertyValue("background-color")).toBe("");

    // Whole reactive style map
    const overlay = document.createElement("div");
    overlay.style.setProperty("position", "fixed");
    const rect$ = writable<{ x: number; y: number; bg: string | null }>({ x: 10, y: 20, bg: "blue" });
    s.use(
      bind(overlay, {
        style: derived(rect$, (r) =>
          r.bg !== null
            ? { left: `${r.x}px`, top: `${r.y}px`, backgroundColor: r.bg, "--x": String(r.x) }
            : { left: `${r.x}px`, backgroundColor: "" },
        ),
      }),
    );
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
    const btn = document.createElement("button");
    const expanded$ = writable<boolean | string | null>(true);
    const disabled$ = writable(false);

    s.use(
      bind(btn, {
        attrs: { "aria-expanded": expanded$, "data-n": 5, "data-off": false },
        props: { disabled: disabled$, tabIndex: 2 },
      }),
    );

    expect(btn.getAttribute("aria-expanded")).toBe("");
    expect(btn.getAttribute("data-n")).toBe("5");
    expect(btn.hasAttribute("data-off")).toBe(false);
    expect(btn.disabled).toBe(false);
    expect(btn.tabIndex).toBe(2);

    expanded$.set("true");
    disabled$.set(true);
    flush();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.disabled).toBe(true);

    expanded$.set(null);
    flush();
    expect(btn.hasAttribute("aria-expanded")).toBe(false);

    // Whole reactive attrs map (also verifies unchanged keys do not rewrite DOM)
    const el = document.createElement("div");
    el.setAttribute("data-static", "1");
    const state$ = writable<"open" | "closed">("open");
    s.use(
      bind(el, {
        attrs: derived(state$, (st) =>
          st === "open"
            ? { "aria-expanded": "true", "data-same": "keep", "data-open": true, "data-code": 200, "data-off": false }
            : { "aria-expanded": "false", "data-same": "keep", "data-code": null },
        ),
      }),
    );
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

    s.dispose();
  });

  it("binds static, read-only Readable, and two-way Writable form value with IME handling", () => {
    const s = scope();

    const staticInput = document.createElement("input");
    s.use(bind(staticInput, { value: "init" }));
    expect(staticInput.value).toBe("init");

    const src$ = writable("hello");
    const ro$ = derived(src$, (v) => v.toUpperCase());
    const roInput = document.createElement("input");
    s.use(bind(roInput, { value: ro$ }));
    expect(roInput.value).toBe("HELLO");
    src$.set("world");
    expect(roInput.value).toBe("WORLD");

    const raw$ = writable("12");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));
    const input = document.createElement("input");
    s.use(bind(input, { value: digits$ }));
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
    const imeInput = document.createElement("input");
    s.use(bind(imeInput, { value: text$ }));

    imeInput.dispatchEvent(new Event("compositionstart"));
    imeInput.value = "ni";
    imeInput.dispatchEvent(new Event("input"));
    expect(text$.peek()).toBe("");

    text$.set("ext");
    expect(imeInput.value).toBe("ni");

    imeInput.value = "你";
    imeInput.dispatchEvent(new Event("compositionend"));
    expect(text$.peek()).toBe("你");

    const sel$ = writable("a");
    const select = document.createElement("select");
    const optA = document.createElement("option");
    optA.value = "a";
    const optB = document.createElement("option");
    optB.value = "b";
    select.append(optA, optB);
    s.use(bind(select, { value: sel$ }));
    expect(select.value).toBe("a");
    select.value = "b";
    select.dispatchEvent(new Event("change"));
    expect(sel$.peek()).toBe("b");

    s.dispose();
  });

  it("binds static, read-only Readable, and two-way Writable checked state", () => {
    const s = scope();

    const staticCb = document.createElement("input");
    staticCb.type = "checkbox";
    s.use(bind(staticCb, { checked: true }));
    expect(staticCb.checked).toBe(true);

    const flag$ = writable(false);
    const roCb = document.createElement("input");
    roCb.type = "checkbox";
    s.use(bind(roCb, { checked: derived(flag$, (v) => v) }));
    expect(roCb.checked).toBe(false);
    flag$.set(true);
    expect(roCb.checked).toBe(true);

    const rw$ = writable(false);
    const rwCb = document.createElement("input");
    rwCb.type = "checkbox";
    s.use(bind(rwCb, { checked: rw$ }));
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
    const guardedCb = document.createElement("input");
    guardedCb.type = "checkbox";
    s.use(bind(guardedCb, { checked: guardedCb$ }));
    guardedCb.checked = true;
    guardedCb.dispatchEvent(new Event("change"));
    expect(guardedCb.checked).toBe(false);

    s.dispose();
  });

  it("binds event handlers and ignores undefined entries", () => {
    const s = scope();
    const btn = document.createElement("button");
    const onClick = vi.fn();

    s.use(bind(btn, { on: { click: onClick, mouseenter: undefined } }));
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);

    s.dispose();
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("runs ref callbacks and registers returned DisposableLike cleanups", () => {
    const report = trackLeaks(() => {
      const div = document.createElement("div");
      const cleanup = vi.fn();
      const disposeObj = { dispose: vi.fn() };

      const stop1 = bind(div, { ref: () => cleanup });
      expect(cleanup).not.toHaveBeenCalled();
      stop1();
      expect(cleanup).toHaveBeenCalledTimes(1);

      const stop2 = bind(div, { ref: () => disposeObj });
      stop2();
      expect(disposeObj.dispose).toHaveBeenCalledTimes(1);

      // Returning an array of DisposableLike / null / undefined registers all non-nullish cleanups in LIFO order
      const order: string[] = [];
      const stopArr = bind(div, {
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
      stopArr();
      expect(order).toEqual(["second", "first"]);

      // Returning undefined (no return) or null requires no scope retention
      const seen: Element[] = [];
      const stop3 = bind(div, {
        ref: (el) => {
          seen.push(el);
        },
      });
      const stop4 = bind(div, { ref: () => null });
      expect(seen).toEqual([div]);
      stop3();
      stop4();
    });

    expect(report.leaks).toEqual([]);
  });
});
