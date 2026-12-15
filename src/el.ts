import { isView, setAttr, setStyle } from "./shared";
import type { ElChild, ElementOf, ElProps, SvgAttrs, SvgElementOf, SvgTagName, TagName } from "./types";

const dev_REACTIVITY_SYM = /* @__PURE__ */ Symbol.for("@embra/reactivity");

function dev_isReadable(value: unknown): boolean {
  return typeof (value as Record<symbol, unknown> | null | undefined)?.[dev_REACTIVITY_SYM] === "string";
}

function dev_assertChild(child: unknown, fnName: string): void {
  if (Array.isArray(child)) {
    throw new TypeError(`${fnName}() does not accept array children. Pass children as separate arguments or spread.`);
  }
  if (isView(child)) {
    throw new TypeError(
      `${fnName}() does not accept a View directly. Consume it with s.h(child) inside view()/when()/match()/each(), or mount() it.`,
    );
  }
  if (dev_isReadable(child)) {
    throw new TypeError(`${fnName}() does not accept a Readable child. Use bindText(node, value$) instead.`);
  }
}

function dev_assertElProps(props: Record<string, any>): void {
  for (const key in props) {
    if (key === "class") {
      throw new TypeError(
        'el() does not accept "class". Use "className" for static classes, or bindClassToggle() for reactive classes.',
      );
    }
    if (key === "on") {
      throw new TypeError('el() does not accept "on". Use listen(el, event, handler) instead.');
    }
    if (key === "ref") {
      throw new TypeError('el() does not accept "ref". Assign the returned element to a variable directly.');
    }
    if (key === "setup") {
      throw new TypeError('el() does not accept "setup". Configure the returned element directly.');
    }
    const val = props[key];
    if (dev_isReadable(val)) {
      throw new TypeError(`el() does not accept a Readable for prop "${key}". Use a bind*() primitive instead.`);
    }
    if ((key === "style" || key === "attrs") && val != null && typeof val === "object") {
      for (const k in val) {
        if (dev_isReadable(val[k])) {
          throw new TypeError(
            `el() does not accept a Readable inside "${key}.${k}". Use ${key === "style" ? "bindStyle()" : "bindAttr()"} instead.`,
          );
        }
      }
    }
  }
}

function dev_assertSvgAttrs(attrs: Record<string, any>): void {
  for (const key in attrs) {
    if (key === "className") {
      throw new TypeError('svg() does not accept "className". Use the "class" attribute instead.');
    }
    if (key === "attrs") {
      throw new TypeError('svg() does not accept "attrs". Pass SVG attributes directly at the top level.');
    }
    if (key === "on") {
      throw new TypeError('svg() does not accept "on". Use listen(el, event, handler) instead.');
    }
    if (key === "ref") {
      throw new TypeError('svg() does not accept "ref". Assign the returned element to a variable directly.');
    }
    if (key === "setup") {
      throw new TypeError('svg() does not accept "setup". Configure the returned element directly.');
    }
    const val = attrs[key];
    if (dev_isReadable(val)) {
      throw new TypeError(
        `svg() does not accept a Readable for attribute "${key}". Use bindAttr()/bindStyle()/bindClassToggle() instead.`,
      );
    }
    if (key === "style" && val != null && typeof val === "object") {
      throw new TypeError(
        'svg() static "style" attribute accepts a CSS string only. Use bindStyle() for typed reactive styles.',
      );
    }
  }
}

/**
 * Creates a static native `HTMLElement` (or custom element) with zero reactivity, zero `Scope`,
 * and zero `innerHTML`.
 *
 * Applies static properties (excluding `value` and `checked`), appends non-falsy children
 * (`null`, `undefined`, and `false` are skipped; `0` is preserved), then applies deferred
 * `value` and `checked` so `<select value>`, `<input type="checkbox" checked>`, and
 * `<input type="range" value max>` initialize in the correct DOM order. In development builds,
 * `attrs` rejects booleans on `aria-*` attributes (pass `"true"` / `"false"` strings instead).
 *
 * @param tag - Standard HTML tag name or hyphenated custom element tag.
 * @param children - Static child nodes, strings, numbers, or skipped falsy values (`null | undefined | false`).
 * @returns The created native `HTMLElement` subtype.
 *
 * @example
 * ```ts
 * import { el } from "@embra/dom";
 *
 * const card = el(
 *   "section",
 *   { className: "card", attrs: { "data-id": 1 } },
 *   el("h2", "Title"),
 *   el("p", "Body"),
 * );
 * ```
 *
 * @category Elements
 */
export function el<T extends TagName>(tag: T, ...children: ElChild[]): ElementOf<T>;
/** Creates a static native `HTMLElement` with static properties and optional children. @category Elements */
export function el<T extends TagName>(tag: T, props: ElProps<ElementOf<T>>, ...children: ElChild[]): ElementOf<T>;
// Intentionally separate from `scopeH` in `view.ts` (do not merge into a shared `buildHTML`
// helper): keeping `el()` free of `./bind`/`./listen` guarantees esbuild consumers only pay
// for static DOM creation, while matching top-level structure lets gzip share the loop with
// `scopeH`. Index `arguments` only in place so `arguments` never escapes.
export function el(tag: string, props?: ElChild | Record<string, any>): HTMLElement {
  const node = document.createElement(tag);
  let start = 1;

  if (typeof props === "object" && props !== null && !("nodeType" in props)) {
    if (__DEV__) {
      dev_assertChild(props, "el");
      dev_assertElProps(props);
    }
    start = 2;
    for (const key in props) {
      const val = props[key];
      if (val === undefined || key === "value" || key === "checked") continue;
      if (key === "attrs") {
        for (const attr in val) setAttr(node, attr, val[attr]);
      } else if (key === "style") {
        for (const prop in val) setStyle(node.style, prop, val[prop]);
      } else {
        (node as any)[key] = val;
      }
    }
  }

  for (let i = start; i < arguments.length; i++) {
    const child = arguments[i];
    if (child != null && child !== false) {
      if (__DEV__) {
        dev_assertChild(child, "el");
      }
      node.append(child);
    }
  }

  if (start === 2) {
    if ((props as Record<string, any>).value !== undefined) {
      (node as HTMLInputElement).value = (props as Record<string, any>).value;
    }
    if ((props as Record<string, any>).checked !== undefined) {
      (node as HTMLInputElement).checked = (props as Record<string, any>).checked;
    }
  }

  return node;
}

/**
 * Creates a static native `SVGElement` in the `http://www.w3.org/2000/svg` namespace with zero
 * reactivity, zero `Scope`, and zero `innerHTML`.
 *
 * Every key in `attrs` is applied via `setAttribute` / `removeAttribute` (`false`, `null`, and
 * `undefined` are omitted; `true` sets `""`; numbers convert to strings). Static `style` takes a
 * CSS string; use {@link bindStyle} for typed reactive styles. In development builds, rejects
 * booleans on `aria-*` attributes (pass `"true"` / `"false"` strings instead).
 *
 * @param tag - Standard SVG tag name (e.g. `"svg"`, `"path"`, `"circle"`).
 * @param children - Static child nodes, strings, numbers, or skipped falsy values (`null | undefined | false`).
 * @returns The created native `SVGElement` subtype.
 *
 * @example
 * ```ts
 * import { svg } from "@embra/dom";
 *
 * const icon = svg(
 *   "svg",
 *   { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" },
 *   svg("path", { d: "M4 12h16", stroke: "currentColor", "stroke-width": 2 }),
 * );
 * ```
 *
 * @category Elements
 */
export function svg<T extends SvgTagName>(tag: T, ...children: ElChild[]): SvgElementOf<T>;
/** Creates a static native `SVGElement` with SVG attributes and optional children. @category Elements */
export function svg<T extends SvgTagName>(tag: T, attrs: SvgAttrs, ...children: ElChild[]): SvgElementOf<T>;
export function svg(tag: string, props?: ElChild | Record<string, any>): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  let start = 1;

  if (typeof props === "object" && props !== null && !("nodeType" in props)) {
    if (__DEV__) {
      dev_assertChild(props, "svg");
      dev_assertSvgAttrs(props);
    }
    start = 2;
    for (const attr in props) {
      setAttr(node, attr, props[attr]);
    }
  }

  for (let i = start; i < arguments.length; i++) {
    const child = arguments[i];
    if (child != null && child !== false) {
      if (__DEV__) {
        dev_assertChild(child, "svg");
      }
      node.append(child);
    }
  }

  return node;
}
