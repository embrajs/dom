import type { DisposableLike, Scope } from "@embra/disposable";
import { isReadable, watch } from "@embra/reactivity";
import {
  appendChildren,
  bindRecord,
  dev_assertNotOuterScope,
  dev_assertNotSealed,
  setAttr,
  setStyle,
  toClass,
} from "./dom";
import { listen } from "./listen";
import type { AttrValue, Children, H, StyleValue, SvgBindSpec, SvgElementOf, SvgTagName } from "./types";
import { isNode, isView } from "./utils";

function applySvgSpec<T extends SVGElement>(
  el: T,
  spec: Record<string, any>,
  children: Children | undefined,
  s: Scope,
): void {
  for (const key in spec) {
    const val = spec[key];
    if (val === undefined) {
      continue;
    }
    if (key === "class") {
      const initial = toClass(val);
      if (initial === null) {
        __DEV__ && dev_assertNotOuterScope(s);
        s.use(
          watch(() => {
            setAttr(el, key, toClass(val, true));
          }),
        );
      } else if (initial) {
        setAttr(el, key, initial);
      }
    } else if (key === "style") {
      bindRecord<CSSStyleDeclaration, StyleValue>(el.style, val, setStyle, s);
    } else if (key === "attrs") {
      bindRecord<Element, AttrValue>(el, val, setAttr, s);
    } else if (key === "on") {
      for (const eventName in val) {
        const listener = val[eventName];
        if (listener) {
          __DEV__ && dev_assertNotOuterScope(s);
          s.use(listen(el, eventName, listener as EventListener));
        }
      }
    } else if (key !== "ref") {
      if (isReadable(val)) {
        __DEV__ && dev_assertNotOuterScope(s);
        s.use(
          val.subscribe((v) => {
            setAttr(el, key, v);
          }),
        );
      } else {
        setAttr(el, key, val);
      }
    }
  }

  appendChildren(el, children, s, true);

  if (spec.ref) {
    const cleanup = spec.ref(el);
    if (cleanup != null) {
      __DEV__ && dev_assertNotOuterScope(s);
      if (Array.isArray(cleanup)) {
        s.useAll(cleanup);
      } else {
        s.use(cleanup as DisposableLike);
      }
    }
  }
}

/**
 * Creates a real native `SVGElement` in the SVG namespace (`http://www.w3.org/2000/svg`)
 * bound to `h.scope` with zero extra builder closures.
 *
 * Accepts the 5 special binding keys (`class`, `style`, `attrs`, `on`, `ref`) plus any SVG/DOM
 * attribute directly at the top level via `setAttribute` / `removeAttribute` (exact attribute
 * casing is preserved, e.g. `viewBox`, `d`, `cx`, `cy`, `r`, `fill`, `"stroke-width"`).
 * `class` binds via `setAttribute("class", ...)` to avoid SVG's read-only `SVGAnimatedString`.
 *
 * @param h - Active {@link H} builder whose `scope` owns all reactive bindings, listeners, and adopted child views.
 * @param tag - Standard SVG tag name (with full `SVGElementTagNameMap` autocomplete and return type inference).
 * @param spec - Optional static/reactive SVG bindings spec.
 * @param children - Optional child or nested static array of children.
 * @returns A native `SVGElement` matching `tag`.
 *
 * @example
 * ```ts
 * import { writable } from "@embra/reactivity";
 * import { svg, view } from "@embra/dom";
 *
 * const Dot = () =>
 *   view((h) => {
 *     const r$ = writable(6);
 *     return svg(h, "svg", { viewBox: "0 0 24 24", width: 24, height: 24 }, [
 *       svg(h, "circle", { cx: 12, cy: 12, r: r$, fill: "currentColor" }),
 *     ]);
 *   });
 * ```
 *
 * @category Core
 */
export function svg<T extends SvgTagName>(h: H, tag: T): SvgElementOf<T>;
/** Creates a real `SVGElement` with static/reactive bindings and optional children. @category Core */
export function svg<T extends SvgTagName, S extends SvgBindSpec<SvgElementOf<T>, S>>(
  h: H,
  tag: T,
  spec: S,
  children?: Children,
): SvgElementOf<T>;
/** Creates a real `SVGElement` with children and no bindings spec. @category Core */
export function svg<T extends SvgTagName>(h: H, tag: T, children: Children): SvgElementOf<T>;
export function svg<T extends SvgTagName>(
  h: H,
  tag: T,
  specOrChildren?: SvgBindSpec<SvgElementOf<T>, any> | Children,
  maybeChildren?: Children,
): SvgElementOf<T> {
  __DEV__ && dev_assertNotSealed(h.scope);
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag) as SvgElementOf<T>;

  if (
    typeof specOrChildren === "object" &&
    specOrChildren !== null &&
    !Array.isArray(specOrChildren) &&
    !isNode(specOrChildren) &&
    !isReadable(specOrChildren) &&
    !isView(specOrChildren)
  ) {
    applySvgSpec(el, specOrChildren as Record<string, any>, maybeChildren, h.scope);
  } else {
    appendChildren(el, specOrChildren as Children | undefined, h.scope, true);
  }

  return el;
}
