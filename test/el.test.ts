import { writable } from "@embra/reactivity";
import { describe, expect, expectTypeOf, it } from "vitest";
import { el, svg, type View, view } from "../src";
import { setDevMode } from "./setup";

describe("el", () => {
  it("requires explicit ARIA strings on HTML and SVG in development", () => {
    expect(() => el("div", { attrs: { "aria-hidden": false } })).toThrow(/ARIA attributes require string/);
    expect(() => svg("svg", { "aria-hidden": true })).toThrow(/ARIA attributes require string/);
    expect(svg("svg", { "aria-hidden": "false" }).getAttribute("aria-hidden")).toBe("false");
  });

  it("creates static HTML and custom elements with props, style, attrs, and children", () => {
    const empty = el("div");
    expect(empty).toBeInstanceOf(HTMLDivElement);
    expect(empty.childNodes.length).toBe(0);

    const card = el(
      "section",
      {
        className: "card p-4",
        id: "main",
        tabIndex: 0,
        title: undefined,
        style: {
          color: "red",
          opacity: null,
          "--gap": "8px",
          "--unused": null,
        },
        attrs: {
          "data-id": 42,
          "data-active": true,
          "data-off": false,
          "data-null": null,
          "aria-label": "Card",
        },
      },
      el("h2", "Title"),
      " ",
      0,
      null,
      undefined,
      false,
      document.createTextNode("!"),
    );

    expect(card).toBeInstanceOf(HTMLElement);
    expect(card.className).toBe("card p-4");
    expect(card.id).toBe("main");
    expect(card.tabIndex).toBe(0);
    expect(card.title).toBe("");
    expect(card.style.color).toBe("red");
    expect(card.style.opacity).toBe("");
    expect(card.style.getPropertyValue("--gap")).toBe("8px");
    expect(card.style.getPropertyValue("--unused")).toBe("");
    expect(card.getAttribute("data-id")).toBe("42");
    expect(card.getAttribute("data-active")).toBe("");
    expect(card.hasAttribute("data-off")).toBe(false);
    expect(card.hasAttribute("data-null")).toBe(false);
    expect(card.getAttribute("aria-label")).toBe("Card");
    expect(card.textContent).toBe("Title 0!");

    // Custom element tag name
    const widget = el("my-widget", { id: "w1" }, "hello");
    expect(widget.tagName).toBe("MY-WIDGET");
    expect(widget.id).toBe("w1");
    expect(widget.textContent).toBe("hello");

    // Node as second argument (no props object) and null as second argument
    const wrapped = el("div", el("span", "child"));
    expect(wrapped.innerHTML).toBe("<span>child</span>");
    const leadingFalsy = el("div", null, false, undefined, "kept");
    expect(leadingFalsy.textContent).toBe("kept");
  });

  it("defers value and checked until after regular props and children", () => {
    // <select value> applies after <option> children are appended
    const select = el(
      "select",
      { value: "b", multiple: false },
      el("option", { value: "a" }, "A"),
      el("option", { value: "b" }, "B"),
    );
    expect(select.value).toBe("b");
    expect((select.options[1] as HTMLOptionElement).selected).toBe(true);

    // <select multiple> keeps regular props applied before children
    const multi = el(
      "select",
      { multiple: true },
      el("option", { value: "a", selected: true }, "A"),
      el("option", { value: "b", selected: true }, "B"),
    );
    expect(multi.multiple).toBe(true);
    expect(multi.selectedOptions.length).toBe(2);

    // { checked: true, type: "checkbox" } applies type before checked
    const cb = el("input", { checked: true, type: "checkbox" });
    expect(cb.type).toBe("checkbox");
    expect(cb.checked).toBe(true);

    // <input type="range" value max> applies min/max before value
    const range = el("input", { value: "150", type: "range", min: "0", max: "200" });
    expect(range.max).toBe("200");
    expect(range.value).toBe("150");
  });

  it("accepts cross-iframe Node children via nodeType check", () => {
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const foreignSpan = (iframe.contentDocument as Document).createElement("span");
    foreignSpan.textContent = "iframe";

    const host = el("div", foreignSpan);
    expect(host.firstChild).toBe(foreignSpan);
    expect(host.textContent).toBe("iframe");

    iframe.remove();
  });

  it("validates props and every child argument in dev mode and skips checks in prod mode", () => {
    const sig$ = writable("hi");
    const childView = view(() => el("span", "v"));

    // Invalid 2nd argument (props slot)
    expect(() => el("div", [el("span")] as any)).toThrow(/array children/);
    expect(() => el("div", childView as any)).toThrow(/does not accept a View directly/);
    expect(() => el("div", sig$ as any)).toThrow(/does not accept a Readable child/);

    // Invalid 3rd+ argument (child slot)
    expect(() => el("div", "prefix", [el("span")] as any)).toThrow(/array children/);
    expect(() => el("div", "prefix", childView as any)).toThrow(/does not accept a View directly/);
    expect(() => el("div", "prefix", sig$ as any)).toThrow(/does not accept a Readable child/);

    // Legacy v2 prop keys & Readable values inside props/style/attrs
    expect(() => el("div", { class: "a" } as any)).toThrow(/does not accept "class"/);
    expect(() => el("div", { on: { click: () => {} } } as any)).toThrow(/does not accept "on"/);
    expect(() => el("div", { ref: () => {} } as any)).toThrow(/does not accept "ref"/);
    expect(() => el("div", { setup: () => {} } as any)).toThrow(/does not accept "setup"/);
    expect(() => el("button", { disabled: sig$ } as any)).toThrow(/does not accept a Readable for prop "disabled"/);
    expect(() => el("div", { style: { color: sig$ } } as any)).toThrow(/style\.color.*bindStyle/);
    expect(() => el("div", { attrs: { "data-x": sig$ } } as any)).toThrow(/attrs\.data-x.*bindAttr/);

    // Future @embra/reactivity protocol versions (e.g. "v2") are rejected, while non-string marker values are ignored
    const futureSig = { [Symbol.for("@embra/reactivity")]: "v2" };
    expect(() => el("div", futureSig as any)).toThrow(/does not accept a Readable child/);
    const nonStringMarker = { [Symbol.for("@embra/reactivity")]: {} };
    const ignored = el("div", { title: nonStringMarker } as any);
    expect(ignored.title).toBe(String(nonStringMarker));

    childView.dispose();

    // Production mode skips dev checks
    setDevMode(false);
    const prodEl = el("div", { id: "p" }, "a", 0, null, false);
    expect(prodEl.id).toBe("p");
    expect(prodEl.textContent).toBe("a0");
  });

  it("enforces compile-time negative brands and filtered DOM prop types", () => {
    const label$ = writable("hi");
    const opt = el("option", { value: "a" }, "A");
    const widget: View<HTMLDivElement> & { id?: string } = view(() => el("div"));

    expectTypeOf(el("input")).toEqualTypeOf<HTMLInputElement>();
    expectTypeOf(el("my-el")).toEqualTypeOf<HTMLElement>();

    // Negative brand rejections
    // @ts-expect-error Readable is rejected as 2nd arg
    const _bad1 = () => el("button", label$);
    // @ts-expect-error Readable is rejected as child arg
    const _bad2 = () => el("span", "text", label$);
    // @ts-expect-error Array is rejected on <select> (despite HTMLSelectElement.length)
    const _bad3 = () => el("select", [opt]);
    // @ts-expect-error View is rejected even with matching DOM prop keys
    const _bad4 = () => el("div", widget);
    // @ts-expect-error HTMLFormElement index signature filtered out
    const _bad5 = () => el("form", { typo: 1 });
    // @ts-expect-error Unsafe sinks excluded
    const _bad6 = () => el("div", { innerHTML: "<b>x</b>" });
    // @ts-expect-error Inline event handlers excluded
    const _bad7 = () => el("button", { onclick: () => {} });
    // @ts-expect-error v2 class key excluded
    const _bad8 = () => el("div", { class: "a" });

    expect([_bad1, _bad2, _bad3, _bad4, _bad5, _bad6, _bad7, _bad8]).toHaveLength(8);
    widget.dispose();
  });
});

describe("svg", () => {
  it("creates SVG namespace elements with flat setAttr semantics and children", () => {
    const icon = svg(
      "svg",
      {
        viewBox: "0 0 24 24",
        class: "icon",
        style: "width: 16px",
        "data-active": true,
        "data-off": false,
        "data-null": null,
        "stroke-width": 2,
      },
      svg("path", { d: "M0 0h24" }),
      svg("circle"),
      null,
      undefined,
      false,
      0,
    );

    expect(icon.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(icon.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(icon.getAttribute("class")).toBe("icon");
    expect(icon.getAttribute("style")).toBe("width: 16px");
    expect(icon.getAttribute("data-active")).toBe("");
    expect(icon.hasAttribute("data-off")).toBe(false);
    expect(icon.hasAttribute("data-null")).toBe(false);
    expect(icon.getAttribute("stroke-width")).toBe("2");
    expect(icon.children[0].namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(icon.children[0].getAttribute("d")).toBe("M0 0h24");
    expect(icon.children[1].tagName).toBe("circle");
    expect(icon.textContent).toBe("0");

    // Node as second argument without attrs
    const g = svg("g", svg("rect"));
    expect(g.children[0].tagName).toBe("rect");
  });

  it("validates attrs and children in dev mode and skips checks in prod mode", () => {
    const sig$ = writable("10");
    const childView = view(() => svg("circle"));

    expect(() => svg("g", [svg("rect")] as any)).toThrow(/array children/);
    expect(() => svg("g", childView as any)).toThrow(/does not accept a View directly/);
    expect(() => svg("g", sig$ as any)).toThrow(/does not accept a Readable child/);
    expect(() => svg("g", svg("rect"), sig$ as any)).toThrow(/does not accept a Readable child/);

    expect(() => svg("svg", { className: "x" } as any)).toThrow(/does not accept "className"/);
    expect(() => svg("svg", { attrs: { id: "x" } } as any)).toThrow(/does not accept "attrs"/);
    expect(() => svg("svg", { on: { click: () => {} } } as any)).toThrow(/does not accept "on"/);
    expect(() => svg("svg", { ref: () => {} } as any)).toThrow(/does not accept "ref"/);
    expect(() => svg("svg", { setup: () => {} } as any)).toThrow(/does not accept "setup"/);
    expect(() => svg("circle", { r: sig$ } as any)).toThrow(/does not accept a Readable for attribute "r"/);
    expect(() => svg("svg", { style: { fill: "red" } } as any)).toThrow(/CSS string only/);

    childView.dispose();

    setDevMode(false);
    const prodSvg = svg("svg", { viewBox: "0 0 10 10" }, svg("rect"), null, false);
    expect(prodSvg.getAttribute("viewBox")).toBe("0 0 10 10");
    expect(prodSvg.children.length).toBe(1);
  });

  it("enforces compile-time SvgAttrs types", () => {
    const sig$ = writable("10");
    const v = view(() => svg("rect"));

    expectTypeOf(svg("svg")).toEqualTypeOf<SVGSVGElement>();
    expectTypeOf(svg("path")).toEqualTypeOf<SVGPathElement>();

    // @ts-expect-error className rejected on svg()
    const _bad1 = () => svg("svg", { className: "x" });
    // @ts-expect-error object style rejected on svg()
    const _bad2 = () => svg("svg", { style: { fill: "red" } });
    // @ts-expect-error Readable rejected
    const _bad3 = () => svg("g", sig$);
    // @ts-expect-error View rejected
    const _bad4 = () => svg("g", v);
    // @ts-expect-error Array rejected
    const _bad5 = () => svg("g", [svg("rect")]);

    expect([_bad1, _bad2, _bad3, _bad4, _bad5]).toHaveLength(5);
    v.dispose();
  });
});
