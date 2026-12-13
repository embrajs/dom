import { computed, derived, flush, type Readable, withSetter, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import {
  bindAttr,
  bindChecked,
  bindClass,
  bindClassToggle,
  bindProp,
  bindStyle,
  bindText,
  bindValue,
  el,
  svg,
} from "../src";
import { setDevMode } from "./setup";

describe("bindText", () => {
  it("syncs Element and Text nodes, skips matching SSR writes, and leaves text intact on dispose", () => {
    const span = el("span", "42");
    const setSpy = vi.spyOn(Node.prototype, "textContent", "set");

    const val$ = writable<string | number | null | undefined>(42);
    const stop = bindText(span, val$);
    // Initial SSR text matches "42" -> zero DOM writes
    expect(setSpy).not.toHaveBeenCalled();

    val$.set("hello");
    flush();
    expect(setSpy).toHaveBeenCalledTimes(1);
    expect(span.textContent).toBe("hello");

    // Equal value skips DOM write
    val$.set("hello");
    flush();
    expect(setSpy).toHaveBeenCalledTimes(1);

    // Null / undefined render as ""
    val$.set(null);
    flush();
    expect(span.textContent).toBe("");
    val$.set(undefined);
    flush();
    expect(setSpy).toHaveBeenCalledTimes(2);

    stop();
    val$.set("after");
    flush();
    expect(span.textContent).toBe("");
    setSpy.mockRestore();

    // Works with cross-iframe Text node
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const textNode = (iframe.contentDocument as Document).createTextNode("");
    const t$ = writable("cross");
    const stopText = bindText(textNode, t$);
    expect(textNode.textContent).toBe("cross");
    stopText();
    iframe.remove();
  });

  it("throws in dev mode when Element has multiple or non-text children, and skips in prod", () => {
    const withIcon = el("button", el("span", "icon"));
    const withComment = el("div", document.createComment("when"));
    const multiText = el("div", document.createTextNode("a"), document.createTextNode("b"));
    const val$ = writable("x");

    expect(() => bindText(withIcon, val$)).toThrow(/non-text or multiple child nodes/);
    expect(() => bindText(withComment, val$)).toThrow(/non-text or multiple child nodes/);
    expect(() => bindText(multiText, val$)).toThrow(/non-text or multiple child nodes/);

    // Empty Element and single-Text Element are allowed
    const empty = el("span");
    const s1 = bindText(empty, val$);
    expect(empty.textContent).toBe("x");
    s1();

    setDevMode(false);
    const s2 = bindText(withIcon, val$);
    expect(withIcon.textContent).toBe("x");
    s2();
  });
});

describe("bindProp", () => {
  it("syncs writable DOM properties and skips equal writes on SSR buttons and read-only inputs", () => {
    const btn = el("button", { disabled: true });
    const setDisabled = vi.spyOn(HTMLButtonElement.prototype, "disabled", "set");
    const disabled$ = writable(true);
    const stopBtn = bindProp(btn, "disabled", disabled$);
    // Initial SSR value already true -> zero writes
    expect(setDisabled).not.toHaveBeenCalled();

    disabled$.set(false);
    flush();
    expect(setDisabled).toHaveBeenCalledTimes(1);
    expect(btn.disabled).toBe(false);
    stopBtn();
    setDisabled.mockRestore();

    // Read-only input value preserves value and skips equal writes
    const input = el("input", { readOnly: true, value: "abc" });
    const ro$ = derived(writable("abc"), (s) => s);
    const setVal = vi.spyOn(HTMLInputElement.prototype, "value", "set");
    const stopInput = bindProp(input, "value", ro$);
    expect(setVal).not.toHaveBeenCalled();
    stopInput();
    setVal.mockRestore();

    // Compile-time checks: className and innerHTML are rejected on bindProp
    const str$ = writable("x");
    // @ts-expect-error className excluded from WritableDomProp
    const _bad1 = () => bindProp(btn, "className", str$);
    // @ts-expect-error innerHTML excluded from WritableDomProp
    const _bad2 = () => bindProp(btn, "innerHTML", str$);
    expect([_bad1, _bad2]).toHaveLength(2);
  });
});

describe("bindAttr", () => {
  it("distinguishes zero progress from indeterminate progress", () => {
    const progress = el("progress", { max: 100 });
    const percent$ = writable<number | null>(0);
    const stop = bindAttr(progress, "value", percent$);
    expect(progress.position).toBe(0);
    percent$.set(80);
    flush();
    expect(progress.position).toBe(0.8);
    percent$.set(null);
    flush();
    expect(progress.position).toBe(-1);
    stop();
  });

  it("syncs attributes on HTML and SVG, skips matching SSR writes, and validates aria-* booleans in dev", () => {
    const div = el("div", { attrs: { "data-state": "open" } });
    const setSpy = vi.spyOn(div, "setAttribute");
    const rmSpy = vi.spyOn(div, "removeAttribute");

    const attr$ = writable<string | number | boolean | null | undefined>("open");
    const stop = bindAttr(div, "data-state", attr$);
    expect(setSpy).not.toHaveBeenCalled();

    attr$.set(true);
    flush();
    expect(div.getAttribute("data-state")).toBe("");

    attr$.set(100);
    flush();
    expect(div.getAttribute("data-state")).toBe("100");

    attr$.set(false);
    flush();
    expect(div.hasAttribute("data-state")).toBe(false);
    expect(rmSpy).toHaveBeenCalledTimes(1);

    // Null after false skips redundant removeAttribute
    attr$.set(null);
    flush();
    expect(rmSpy).toHaveBeenCalledTimes(1);

    attr$.set(undefined);
    flush();
    expect(rmSpy).toHaveBeenCalledTimes(1);

    stop();
    setSpy.mockRestore();
    rmSpy.mockRestore();

    // SVG element support
    const circle = svg("circle");
    const r$ = writable<number | null>(12);
    const stopSvg = bindAttr(circle, "r", r$);
    expect(circle.getAttribute("r")).toBe("12");
    r$.set(null);
    flush();
    expect(circle.hasAttribute("r")).toBe(false);
    stopSvg();

    // Dev mode rejects booleans (both false and true) on aria-* attributes
    expect(() => bindAttr(div, "aria-hidden", writable<boolean>(false))).toThrow(/ARIA attributes require string/);
    expect(() => bindAttr(div, "aria-expanded", writable<boolean>(true))).toThrow(/ARIA attributes require string/);

    // String & null on aria-* are valid
    const aria$ = writable<string | null>("true");
    const stopAria = bindAttr(div, "aria-expanded", aria$);
    expect(div.getAttribute("aria-expanded")).toBe("true");
    aria$.set(null);
    flush();
    expect(div.hasAttribute("aria-expanded")).toBe(false);
    stopAria();

    // Prod mode skips aria boolean check
    setDevMode(false);
    const stopProdAria = bindAttr(div, "aria-hidden", writable<boolean>(false));
    expect(div.hasAttribute("aria-hidden")).toBe(false);
    stopProdAria();
  });
});

describe("bindStyle", () => {
  it("syncs standard and custom CSS properties on HTML and SVG without redundant SSR writes", () => {
    const div = el("div", { style: { color: "red", "--gap": "8px" } });
    const setPropSpy = vi.spyOn(div.style, "setProperty");

    const color$ = writable<string | null | undefined>("red");
    const gap$ = writable<string | null | undefined>("8px");
    const stopColor = bindStyle(div, "color", color$);
    const stopGap = bindStyle(div, "--gap", gap$);

    // Matching initial SSR styles skip writes
    expect(setPropSpy).not.toHaveBeenCalled();

    color$.set("blue");
    gap$.set("16px");
    flush();
    expect(div.style.color).toBe("blue");
    expect(div.style.getPropertyValue("--gap")).toBe("16px");

    color$.set(null);
    gap$.set(undefined);
    flush();
    expect(div.style.color).toBe("");
    expect(div.style.getPropertyValue("--gap")).toBe("");
    expect(div.style.length).toBe(0);

    stopColor();
    stopGap();
    setPropSpy.mockRestore();

    // Works on SVGElement
    const rect = svg("rect");
    const opacity$ = writable<string | null>("0.5");
    const stopSvg = bindStyle(rect, "opacity", opacity$);
    expect(rect.style.opacity).toBe("0.5");
    stopSvg();
  });
});

describe("bindClass", () => {
  it("diffs whitespace-separated tokens incrementally on HTML and SVG without clobbering static classes", () => {
    const div = el("div", { className: "btn px-3 active" });
    const toggleSpy = vi.spyOn(div.classList, "toggle");
    const tokens$ = writable<string | null | undefined | false>("  active   primary ");

    const stop = bindClass(div, tokens$);
    expect(div.classList.contains("btn")).toBe(true);
    expect(div.classList.contains("px-3")).toBe(true);
    expect(div.classList.contains("active")).toBe(true);
    expect(div.classList.contains("primary")).toBe(true);
    expect(toggleSpy).toHaveBeenCalledWith("active", true);
    expect(toggleSpy).toHaveBeenCalledWith("primary", true);

    toggleSpy.mockClear();
    tokens$.set("primary danger");
    flush();
    // "primary" kept untouched; "active" removed; "danger" added
    expect(toggleSpy).toHaveBeenCalledWith("active", false);
    expect(toggleSpy).toHaveBeenCalledWith("danger", true);
    expect(toggleSpy).toHaveBeenCalledTimes(2);
    expect(div.className).toBe("btn px-3 primary danger");

    // Whitespace-only, null, undefined, and false remove managed tokens cleanly
    tokens$.set("   ");
    flush();
    expect(div.className).toBe("btn px-3");

    tokens$.set("temp");
    flush();
    expect(div.className).toBe("btn px-3 temp");

    tokens$.set(false);
    flush();
    expect(div.className).toBe("btn px-3");

    stop();
    toggleSpy.mockRestore();

    // Works on SVGElement
    const icon = svg("svg", { class: "icon" });
    const svgCls$ = writable<string | null>("spin");
    const stopSvg = bindClass(icon, svgCls$);
    expect(icon.getAttribute("class")).toBe("icon spin");
    svgCls$.set(null);
    flush();
    expect(icon.getAttribute("class")).toBe("icon");
    stopSvg();
  });
});

describe("bindClassToggle", () => {
  it("supports single-token fast path, multi-token Tailwind groups, and dev empty-token validation", () => {
    const div = el("div", { className: "base" });
    const on$ = writable<boolean | null | undefined>(false);

    const stopSingle = bindClassToggle(div, " active ", on$);
    expect(div.className).toBe("base");

    on$.set(true);
    flush();
    expect(div.className).toBe("base active");

    on$.set(null);
    flush();
    expect(div.className).toBe("base");
    stopSingle();

    // Multi-token Tailwind group splits once at setup
    const selected$ = writable(true);
    const stopMulti = bindClassToggle(div, " bg-blue-500   text-white ", selected$);
    expect(div.classList.contains("bg-blue-500")).toBe(true);
    expect(div.classList.contains("text-white")).toBe(true);

    selected$.set(false);
    flush();
    expect(div.className).toBe("base");
    stopMulti();

    // Dev mode rejects empty or whitespace-only tokens
    expect(() => bindClassToggle(div, "", on$)).toThrow(/non-empty class token/);
    expect(() => bindClassToggle(div, "   ", on$)).toThrow(/non-empty class token/);

    // Prod mode skips empty-token check
    setDevMode(false);
    const stopProd = bindClassToggle(div, "ok", writable(true));
    expect(div.classList.contains("ok")).toBe(true);
    stopProd();
  });
});

describe("bindValue & bindChecked", () => {
  it("performs synchronous two-way value sync with IME, withSetter snap-back, <select>, and <textarea>", () => {
    const raw$ = writable("12");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));
    const input = el("input");
    const stopInput = bindValue(input, digits$);
    expect(input.value).toBe("12");

    // Normal edit
    input.value = "123";
    input.dispatchEvent(new Event("input"));
    expect(raw$.peek()).toBe("123");
    expect(input.value).toBe("123");

    // Custom setter clamps/rejects -> snaps DOM back immediately
    input.value = "123abc";
    input.dispatchEvent(new Event("input"));
    expect(raw$.peek()).toBe("123");
    expect(input.value).toBe("123");

    // External signal update writes synchronously
    raw$.set("99");
    expect(input.value).toBe("99");

    // IME composition protection
    const text$ = writable("");
    const ime = el("input");
    const stopIme = bindValue(ime, text$);

    ime.dispatchEvent(new Event("compositionstart"));
    ime.value = "ni";
    ime.dispatchEvent(new Event("input"));
    expect(text$.peek()).toBe("");

    // External update during composition does not overwrite IME buffer
    text$.set("ext");
    expect(ime.value).toBe("ni");

    ime.value = "你";
    ime.dispatchEvent(new Event("compositionend"));
    expect(text$.peek()).toBe("你");

    // IME compositionend snaps back with custom setter
    input.dispatchEvent(new Event("compositionstart"));
    input.value = "99汉字";
    input.dispatchEvent(new Event("compositionend"));
    expect(raw$.peek()).toBe("99");
    expect(input.value).toBe("99");

    stopInput();
    stopIme();

    // Disposing removes all listeners and leaves DOM value intact
    ime.value = "post";
    ime.dispatchEvent(new Event("input"));
    expect(text$.peek()).toBe("你");

    // <select> uses "change" without IME listeners
    const sel$ = writable("b");
    const select = el("select", el("option", { value: "a" }, "A"), el("option", { value: "b" }, "B"));
    const stopSelect = bindValue(select, sel$);
    expect(select.value).toBe("b");
    select.value = "a";
    select.dispatchEvent(new Event("change"));
    expect(sel$.peek()).toBe("a");
    stopSelect();

    // <textarea> two-way sync
    const note$ = writable("a");
    const ta = el("textarea");
    const stopTa = bindValue(ta, note$);
    expect(ta.value).toBe("a");
    ta.value = "ab";
    ta.dispatchEvent(new Event("input"));
    expect(note$.peek()).toBe("ab");
    stopTa();
  });

  it("performs synchronous two-way checked sync with withSetter snap-back", () => {
    const rw$ = writable(false);
    const cb = el("input", { type: "checkbox" });
    const stop = bindChecked(cb, rw$);
    expect(cb.checked).toBe(false);

    cb.checked = true;
    cb.dispatchEvent(new Event("change"));
    expect(rw$.peek()).toBe(true);

    rw$.set(false);
    expect(cb.checked).toBe(false);
    stop();

    cb.checked = true;
    cb.dispatchEvent(new Event("change"));
    expect(rw$.peek()).toBe(false);

    // Custom setter rejecting toggle snaps checkbox back
    const locked$ = writable(false);
    const guarded$ = withSetter(locked$, () => {});
    const guardedCb = el("input", { type: "checkbox" });
    const stopGuarded = bindChecked(guardedCb, guarded$);
    guardedCb.checked = true;
    guardedCb.dispatchEvent(new Event("change"));
    expect(guardedCb.checked).toBe(false);
    stopGuarded();
  });

  it("does not leak DOM listeners when initial subscribe throws and guards against synchronous dispose re-entrancy", () => {
    // 1. Initial subscribe throw -> addEventListener never called
    const broken$ = withSetter(
      computed<string>(() => {
        throw new Error("init failed");
      }),
      () => {},
    );
    const input = el("input");
    const addSpy = vi.spyOn(input, "addEventListener");
    expect(() => bindValue(input, broken$)).toThrow("init failed");
    expect(addSpy).not.toHaveBeenCalled();
    addSpy.mockRestore();

    const brokenBool$ = withSetter(
      computed<boolean>(() => {
        throw new Error("bool init failed");
      }),
      () => {},
    );
    const cb = el("input", { type: "checkbox" });
    const addCbSpy = vi.spyOn(cb, "addEventListener");
    expect(() => bindChecked(cb, brokenBool$)).toThrow("bool init failed");
    expect(addCbSpy).not.toHaveBeenCalled();
    addCbSpy.mockRestore();

    // 2. Synchronous dispose triggered during commit skips sync(peek()) re-entrancy
    const v$ = writable("a");
    let stopV!: () => void;
    const stopWatcherV = v$.subscribe(
      (val) => {
        if (val === "close") {
          stopV();
        }
      },
      { sync: true },
    );
    const peekVSpy = vi.spyOn(v$, "peek");
    const inp2 = el("input");
    stopV = bindValue(inp2, v$);
    inp2.value = "close";
    inp2.dispatchEvent(new Event("input"));
    expect(peekVSpy).not.toHaveBeenCalled();
    stopWatcherV();
    peekVSpy.mockRestore();

    const c$ = writable(false);
    let stopC!: () => void;
    const stopWatcherC = c$.subscribe(
      (val) => {
        if (val) {
          stopC();
        }
      },
      { sync: true },
    );
    const peekCSpy = vi.spyOn(c$, "peek");
    const cb2 = el("input", { type: "checkbox" });
    stopC = bindChecked(cb2, c$);
    cb2.checked = true;
    cb2.dispatchEvent(new Event("change"));
    expect(peekCSpy).not.toHaveBeenCalled();
    stopWatcherC();
    peekCSpy.mockRestore();
  });

  it("enforces Writable-only types at compile time", () => {
    const input = el("input");
    const cb = el("input", { type: "checkbox" });
    const roStr$: Readable<string> = derived(writable("a"), (x) => x);
    const roBool$: Readable<boolean> = derived(writable(false), (x) => x);
    const numWritable$ = withSetter(writable("1"), (_v: number) => {});

    // @ts-expect-error Readable<string> rejected by bindValue
    const _bad1 = () => bindValue(input, roStr$);
    // @ts-expect-error Readable<boolean> rejected by bindChecked
    const _bad2 = () => bindChecked(cb, roBool$);
    // @ts-expect-error Writable<string, number> rejected by bindValue
    const _bad3 = () => bindValue(input, numWritable$);
    expect([_bad1, _bad2, _bad3]).toHaveLength(3);
  });
});
