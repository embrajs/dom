import { scope } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { derived, flush, reactiveList, writable } from "@embra/reactivity";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { createH, each, mount, type SvgBindSpec, svg, view, when } from "../src";
import { setDevMode } from "./setup";

const SVG_NS = "http://www.w3.org/2000/svg";

describe("svg", () => {
  it("creates native SVGElements in the SVG namespace with typed tags, children, and compile-time guards", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const label$ = writable("Hi");

      const bare = svg(h, "g");
      expect(bare.namespaceURI).toBe(SVG_NS);
      expect(bare.tagName).toBe("g");
      expectTypeOf(bare).toEqualTypeOf<SVGGElement>();

      const textEl = svg(h, "text", label$);
      expect(textEl.namespaceURI).toBe(SVG_NS);
      expect(textEl.textContent).toBe("Hi");
      expectTypeOf(textEl).toEqualTypeOf<SVGTextElement>();

      // Overlapping tag names ("a") resolve to the right namespace & element type
      const svgLink = svg(h, "a", { href: "#top" }, "Go");
      expect(svgLink.namespaceURI).toBe(SVG_NS);
      expect(svgLink.getAttribute("href")).toBe("#top");
      expectTypeOf(svgLink).toEqualTypeOf<SVGAElement>();

      const htmlLink = h("a", { href: "#top" }, "Go");
      expect(htmlLink.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
      expectTypeOf(htmlLink).toEqualTypeOf<HTMLAnchorElement>();

      label$.set("Updated");
      flush();
      expect(textEl.textContent).toBe("Updated");

      const childDisposed = vi.fn();
      const childView = view((ch) => {
        ch.scope.use(childDisposed);
        return svg(ch, "rect", { x: 0, y: 0, width: 10, height: 10 });
      });

      const root = svg(h, "svg", { viewBox: "0 0 24 24", width: 24, height: 24 }, [
        svg(h, "g", [svg(h, "path", { d: "M0 0L24 24" }), childView]),
        textEl,
        svg(h, "foreignObject", { x: 0, y: 0, width: 24, height: 24 }, [h("div", "html-in-svg")]),
      ]);

      expect(root.namespaceURI).toBe(SVG_NS);
      expect(root.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(root.getAttribute("width")).toBe("24");
      expect(root.getAttribute("height")).toBe("24");
      expect(root.querySelector("path")?.namespaceURI).toBe(SVG_NS);
      expect(root.querySelector("rect")?.namespaceURI).toBe(SVG_NS);
      expect(root.querySelector("div")?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
      expectTypeOf(root).toEqualTypeOf<SVGSVGElement>();

      // Standalone SvgBindSpec type check
      const baseSpec: SvgBindSpec<SVGCircleElement> = {
        class: "dot",
        style: { opacity: "0.5" },
        ref: (el) => {
          expectTypeOf(el).toEqualTypeOf<SVGCircleElement>();
        },
      };
      expect(baseSpec.class).toBe("dot");

      // Compile-time checks: invalid tags & invalid SVG attribute values are rejected
      if (false as boolean) {
        // @ts-expect-error HTML h() rejects SVG-only tag names
        h("circle");
        // @ts-expect-error HTML h() rejects "svg"
        h("svg");
        // @ts-expect-error HTML h() rejects non-hyphenated unknown tags
        h("divv");
        // @ts-expect-error svg() rejects HTML-only tags
        svg(h, "div");
        // @ts-expect-error svg() rejects non-AttrValue on top-level SVG attributes
        svg(h, "circle", { cx: { invalid: true } });
        // @ts-expect-error svg() rejects numeric style values
        svg(h, "circle", { style: { opacity: 0.5 } });
      }

      s.dispose();
      expect(childDisposed).toHaveBeenCalledTimes(1);
    });

    expect(report.leaks).toEqual([]);
  });

  it("binds static and reactive SVG attributes, class, style, attrs, events, and ref cleanly", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);

      const cx$ = writable<number | null>(10);
      const active$ = writable(true);
      const opacity$ = writable("0.8");
      const role$ = writable<string | null>("img");
      const clicked = vi.fn();
      const refCleanup = vi.fn();
      let refEl: SVGCircleElement | undefined;

      // Empty static class, undefined listener, void ref, and array ref cleanups
      const emptyClassDot = svg(h, "circle", {
        class: "",
        on: { mouseenter: undefined },
        ref: () => undefined,
      });
      expect(emptyClassDot.hasAttribute("class")).toBe(false);

      // Static class + static SVG attributes (including undefined, false, true, numbers, kebab-case, and "value")
      const arrayCleanup = vi.fn();
      const staticDot = svg(h, "circle", {
        class: ["dot", "static"],
        cx: 5,
        cy: 6,
        r: 3,
        "stroke-width": 2,
        "aria-hidden": true,
        fill: false,
        stroke: undefined,
        value: "raw-attr",
        ref: () => [arrayCleanup, undefined],
      });
      expect(staticDot.getAttribute("class")).toBe("dot static");
      expect(staticDot.getAttribute("cx")).toBe("5");
      expect(staticDot.getAttribute("cy")).toBe("6");
      expect(staticDot.getAttribute("r")).toBe("3");
      expect(staticDot.getAttribute("stroke-width")).toBe("2");
      expect(staticDot.getAttribute("aria-hidden")).toBe("");
      expect(staticDot.hasAttribute("fill")).toBe(false);
      expect(staticDot.hasAttribute("stroke")).toBe(false);
      expect(staticDot.getAttribute("value")).toBe("raw-attr");

      // Reactive class, top-level SVG attr, style, attrs, on (typed + custom), ref
      const customFired = vi.fn();
      const nonFreshHandlers = {
        click: (e: PointerEvent) => clicked(e),
      };
      const dot = svg(h, "circle", {
        class: { active: active$ },
        cx: cx$,
        cy: 20,
        r: 8,
        style: { opacity: opacity$, "--scale": "1" },
        attrs: { role: role$ },
        on: {
          ...nonFreshHandlers,
          customsvg: (e) => {
            expectTypeOf(e).toEqualTypeOf<Event>();
            customFired(e);
          },
        },
        ref: (el) => {
          expectTypeOf(el).toEqualTypeOf<SVGCircleElement>();
          refEl = el;
          return refCleanup;
        },
      });

      expect(refEl).toBe(dot);
      expect(dot.getAttribute("class")).toBe("active");
      expect(dot.getAttribute("cx")).toBe("10");
      expect(dot.style.opacity).toBe("0.8");
      expect(dot.getAttribute("role")).toBe("img");

      dot.dispatchEvent(new MouseEvent("click"));
      dot.dispatchEvent(new Event("customsvg"));
      expect(clicked).toHaveBeenCalledTimes(1);
      expect(customFired).toHaveBeenCalledTimes(1);

      cx$.set(42);
      active$.set(false);
      opacity$.set("0.4");
      role$.set(null);
      flush();

      expect(dot.getAttribute("cx")).toBe("42");
      expect(dot.getAttribute("class")).toBe("");
      expect(dot.style.opacity).toBe("0.4");
      expect(dot.hasAttribute("role")).toBe(false);

      cx$.set(null);
      flush();
      expect(dot.hasAttribute("cx")).toBe(false);

      s.dispose();
      expect(refCleanup).toHaveBeenCalledTimes(1);
      expect(arrayCleanup).toHaveBeenCalledTimes(1);

      // Post-dispose updates and events are ignored
      cx$.set(99);
      flush();
      expect(dot.hasAttribute("cx")).toBe(false);
      dot.dispatchEvent(new MouseEvent("click"));
      expect(clicked).toHaveBeenCalledTimes(1);
    });

    expect(report.leaks).toEqual([]);
  });

  it("composes cleanly inside when/each control flow and enforces dev-only outer-h leak guard", () => {
    const report = trackLeaks(() => {
      const container = document.createElement("div");
      const showGrid$ = writable(true);
      const nodes = reactiveList([
        { id: "a", x: 10, y: 20 },
        { id: "b", x: 30, y: 40 },
      ]);

      const unmount = mount(
        container,
        view((h) =>
          svg(h, "svg", { viewBox: "0 0 100 100" }, [
            when(showGrid$, (h) => svg(h, "rect", { class: "grid", x: 0, y: 0, width: 100, height: 100 })),
            each(
              nodes,
              (n) => n.id,
              (h, node$) =>
                svg(h, "circle", {
                  cx: derived(node$, (n) => n.x),
                  cy: derived(node$, (n) => n.y),
                  r: 4,
                }),
            ),
          ]),
        ),
      );

      const svgEl = container.firstElementChild as SVGSVGElement;
      expect(svgEl.namespaceURI).toBe(SVG_NS);
      expect(svgEl.querySelector("rect.grid")?.namespaceURI).toBe(SVG_NS);
      const circles = svgEl.querySelectorAll("circle");
      expect(circles.length).toBe(2);
      expect(circles[0].getAttribute("cx")).toBe("10");
      expect(circles[1].getAttribute("cy")).toBe("40");

      nodes.set(0, { id: "a", x: 55, y: 20 });
      showGrid$.set(false);
      flush();

      expect(svgEl.querySelector("rect.grid")).toBeNull();
      expect(svgEl.querySelectorAll("circle")[0]).toBe(circles[0]);
      expect(circles[0].getAttribute("cx")).toBe("55");

      unmount();
      expect(container.childNodes.length).toBe(0);

      // Dev guard catches outer `h` used with svg() inside a branch callback
      const flag$ = writable(true);
      const rx$ = writable(5);
      expect(() =>
        view((outerH) => svg(outerH, "svg", [when(flag$, () => svg(outerH, "circle", { cx: rx$ }))])),
      ).toThrow(/Outer `h` cannot register/);

      // Prod mode skips outer-h guard across reactive attr, class, on, and ref
      setDevMode(false);
      const prodRefCleanup = vi.fn();
      const prodClass$ = writable("prod");
      const prodView = view((outerH) =>
        svg(outerH, "svg", [
          when(flag$, () =>
            svg(outerH, "circle", {
              cx: rx$,
              class: prodClass$,
              on: { click: () => {} },
              ref: () => prodRefCleanup,
            }),
          ),
        ]),
      );
      expect(prodView.el.querySelector("circle")?.getAttribute("cx")).toBe("5");
      expect(prodView.el.querySelector("circle")?.getAttribute("class")).toBe("prod");
      prodView.dispose();
      expect(prodRefCleanup).toHaveBeenCalledTimes(1);
    });

    expect(report.leaks).toEqual([]);
  });
});
