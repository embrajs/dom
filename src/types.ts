import type { DisposableLike, Disposer, IDisposable, Scope } from "@embra/disposable";
import type { Readable } from "@embra/reactivity";

/**
 * Either a static value `T` or a reactive `Readable<T>`.
 * Plain `() => T` thunks are intentionally not accepted — derive explicitly with `derived()` or `computed()`.
 *
 * @category Types
 */
export type MaybeReadable<T> = T | Readable<T>;

/**
 * Pure (non-reactive) class value accepted inside a `Readable` (no nested `Readable`s).
 * Supports strings, falsy/boolean values (ignored when non-string, matching `clsx`), boolean maps,
 * and arbitrarily nested arrays.
 *
 * @category Types
 */
export type ClassValue =
  | string
  | boolean
  | null
  | undefined
  | Readonly<Record<string, boolean | null | undefined>>
  | readonly ClassValue[];

/**
 * Accepted forms for `class` bindings (sets `el.className`):
 * - Static or reactive `ClassValue` (strings, falsy values, boolean maps, or nested arrays)
 * - A static map of class tokens to `MaybeReadable<boolean | null | undefined>`
 * - Arbitrarily nested static arrays mixing any of the above (no nested `Readable` inside a `Readable`)
 *
 * @category Types
 */
export type ClassInput =
  | MaybeReadable<ClassValue>
  | Readonly<Record<string, MaybeReadable<boolean | null | undefined>>>
  | readonly ClassInput[];

/**
 * CSS style property value. Only explicit CSS strings are accepted (e.g. `"12px"`, `"50%"`, `"0.5"`).
 * Numeric values are intentionally not accepted to avoid implicit `number -> px` bugs on unitless properties
 * such as `opacity`, `zIndex`, `lineHeight`, or `flex`. Pass `null`, `undefined`, or `""` to remove a property.
 *
 * @category Types
 */
export type StyleValue = string | null | undefined;

type StyleMap<V> = {
  [K in keyof CSSStyleDeclaration as CSSStyleDeclaration[K] extends string
    ? K extends "length" | "parentRule" | "cssText"
      ? never
      : K
    : never]?: V;
} & {
  [customProp: `--${string}`]: V;
};

/**
 * Accepted forms for `style` bindings (property-level `CSSStyleDeclaration` operations):
 * - A static map of camelCase CSS properties / `--custom-properties` to `StyleValue | Readable<StyleValue>`
 * - A reactive `Readable` producing a plain style map (removed/empty properties call `removeProperty`)
 *
 * @category Types
 */
export type StyleInput = StyleMap<MaybeReadable<StyleValue>> | Readable<StyleMap<StyleValue>>;

/**
 * DOM attribute value. `false`, `null`, and `undefined` remove the attribute; `true` sets `""`;
 * strings and numbers are written as strings.
 *
 * @category Types
 */
export type AttrValue = string | number | boolean | null | undefined;

/**
 * Accepted forms for `attrs` bindings:
 * - A static map of DOM attribute names to `AttrValue | Readable<AttrValue>`
 * - A reactive `Readable` producing a plain attribute map (removed/false/null/undefined keys call `removeAttribute`)
 *
 * @category Types
 */
export type AttrInput =
  | Readonly<Record<string, MaybeReadable<AttrValue>>>
  | Readable<Readonly<Record<string, AttrValue>>>;

type AnyEventHandler = { bivarianceHack(event: Event): void }["bivarianceHack"];

/**
 * Callback invoked by {@link trackSize} with each native `ResizeObserverEntry`.
 *
 * @category Types
 */
export type ResizeCallback = (entry: ResizeObserverEntry) => void;

/**
 * Handlers passed to {@link trackPointerDrag} for element-scoped pointer drag tracking.
 *
 * @category Types
 */
export interface PointerDragHandlers {
  /** Invoked on `pointerdown`; return `false` to ignore the pointer and skip starting a drag. */
  readonly onStart?: (event: PointerEvent) => boolean | undefined;
  /** Invoked on each matching `pointermove` event while pointer buttons remain unchanged. */
  readonly onMove: (event: PointerEvent) => void;
  /** Invoked once when an active drag ends via `pointerup`, `pointercancel`, `lostpointercapture`, or button-state change. */
  readonly onEnd?: (event: PointerEvent) => void;
}

/**
 * Handlers passed to {@link trackDragOver} for nested-safe HTML5 drag-and-drop boundary tracking.
 *
 * @category Types
 */
export interface DragOverHandlers {
  /** Invoked once when a drag enters the target boundary (`depth: 0 -> 1`). */
  readonly onEnter?: (event: DragEvent) => void;
  /** Invoked on `dragover`; call `event.preventDefault()` here to accept drops conditionally. */
  readonly onOver?: (event: DragEvent) => void;
  /** Invoked once when a drag leaves the target boundary (`depth: 1 -> 0`). */
  readonly onLeave?: (event: DragEvent) => void;
  /** Invoked on `drop` after resetting drag depth. If `onOver` is omitted, `dragover` prevents default automatically. */
  readonly onDrop?: (event: DragEvent) => void;
}

/**
 * Typed DOM event listener map keyed by standard event map names (`HTMLElementEventMap` by default,
 * or `SVGElementEventMap` for {@link SvgBindSpec}) or custom event names.
 *
 * @typeParam M - Event map interface (defaults to `HTMLElementEventMap`).
 * @category Types
 */
export type EventHandlers<M = HTMLElementEventMap> = {
  [K in keyof M]?: (event: M[K]) => void;
} & {
  [event: string]: AnyEventHandler | undefined;
};

type IfEquals<X, Y, A = X, B = never> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? A : B;

type OmittedDomProp =
  | "class"
  | "className"
  | "classList"
  | "style"
  | "attrs"
  | "on"
  | "ref"
  | "textContent"
  | "innerText"
  | "outerText"
  | "innerHTML"
  | "outerHTML"
  | "nodeValue";

type DomProps<T extends Element> = {
  [K in keyof T as K extends string
    ? K extends OmittedDomProp | `on${string}` | `aria${string}`
      ? never
      : NonNullable<T[K]> extends (...args: any[]) => any
        ? never
        : IfEquals<Pick<T, K>, { -readonly [Q in K]: T[Q] }, K>
    : never]?: MaybeReadable<T[K]>;
};

/**
 * Static and fine-grained reactive DOM bindings applied by {@link H | h()}.
 *
 * Accepts the 5 special binding keys (`class`, `style`, `attrs`, `on`, `ref`) plus any writable
 * DOM property of element `T` directly at the top level (e.g. `id`, `disabled`, `type`, `placeholder`,
 * `href`, `tabIndex`, `value`, `checked`). On form controls (`<input>`, `<textarea>`, `<select>`),
 * `value` and `checked` automatically use synchronous controlled binding (two-way with IME and
 * custom-setter snap-back when passed a `Writable`).
 *
 * @typeParam T - The target DOM element type for typed DOM property bindings.
 * @category Types
 */
export type BindSpec<T extends Element = HTMLElement> = {
  /** Binds `el.className` from strings, falsy values, token maps, arrays, and single-level `Readable`s. */
  class?: ClassInput;
  /** Binds inline CSS properties and `--custom-properties` (no implicit `number -> px` conversion). */
  style?: StyleInput;
  /** Binds DOM attributes via `setAttribute` / `removeAttribute` (e.g. `data-*`, `aria-*`, `role`). */
  attrs?: AttrInput;
  /** Registers DOM event listeners via `addEventListener`, removed automatically on cleanup. */
  on?: EventHandlers;
  /**
   * Invoked synchronously with the element (after bindings and children in `h()`).
   * Returning a `DisposableLike` (`() => void`, `{ dispose() }`, or `Scope`) or an array of them
   * registers each non-nullish cleanup on the active scope automatically.
   */
  ref?: (el: T) => DisposableLike | null | undefined | readonly (DisposableLike | null | undefined)[];
} & DomProps<T>;

/**
 * Static and fine-grained reactive DOM bindings applied by {@link svg}.
 *
 * Accepts the 5 special binding keys (`class`, `style`, `attrs`, `on`, `ref`) plus any SVG/DOM
 * attribute directly at the top level via `setAttribute` / `removeAttribute` (e.g. `viewBox`, `d`,
 * `cx`, `cy`, `r`, `fill`, `stroke`, `"stroke-width"`). `class` automatically binds via
 * `setAttribute("class", ...)` to avoid SVG's read-only `SVGAnimatedString` `className`.
 *
 * @typeParam T - The target `SVGElement` subtype for `ref` inference.
 * @typeParam S - Optional spec shape used internally by {@link svg} to type-check arbitrary top-level attributes strictly.
 * @category Types
 */
export type SvgBindSpec<T extends SVGElement = SVGElement, S = object> = {
  /** Binds the SVG `class` attribute from strings, falsy values, token maps, arrays, and single-level `Readable`s. */
  class?: ClassInput;
  /** Binds inline CSS properties and `--custom-properties` (no implicit `number -> px` conversion). */
  style?: StyleInput;
  /** Binds SVG/DOM attributes via `setAttribute` / `removeAttribute` (e.g. `data-*`, `aria-*`, `role`). */
  attrs?: AttrInput;
  /** Registers DOM event listeners via `addEventListener`, removed automatically on cleanup. */
  on?: EventHandlers<SVGElementEventMap>;
  /**
   * Invoked synchronously with the element (after bindings and children in `svg()`).
   * Returning a `DisposableLike` (`() => void`, `{ dispose() }`, or `Scope`) or an array of them
   * registers each non-nullish cleanup on the active scope automatically.
   */
  ref?: (el: T) => DisposableLike | null | undefined | readonly (DisposableLike | null | undefined)[];
} & {
  [K in Exclude<keyof S & string, "class" | "style" | "attrs" | "on" | "ref">]?: MaybeReadable<AttrValue>;
};

/**
 * A self-owning UI unit pairing its root DOM node with a `dispose()` method.
 * Created via {@link view}, control flow ({@link when} / {@link match} / {@link each}), or a
 * `class` widget using {@link createH}; composes directly as a child of `h(...)`, a branch result
 * of `when` / `match` / `each`, or a target of {@link mount}.
 *
 * @typeParam T - The root DOM node type.
 * @category Types
 */
export interface View<T extends Node = HTMLElement> extends IDisposable {
  readonly el: T;
  readonly dispose: Disposer;
}

/**
 * Valid single child accepted by `h(...)`.
 *
 * @category Types
 */
export type Child =
  | Node
  | View<Node>
  | string
  | number
  | Readable<string | number | null | undefined>
  | null
  | undefined
  | false;

/**
 * Valid children input accepted by `h(...)` — a single {@link Child} or arbitrarily nested static arrays of children.
 *
 * @category Types
 */
export type Children = Child | readonly Children[];

/**
 * Valid return value of a `when`, `match`, or `each` branch callback.
 *
 * @category Types
 */
export type BranchResult = Node | View<Node> | null | undefined | false;

/**
 * Value narrowed by `when` — excludes `null`, `undefined`, and `false` while preserving `0` and `""`.
 *
 * @category Types
 */
export type Present<T> = Exclude<T, null | undefined | false>;

/**
 * Host container or comment anchor accepted by {@link mount}.
 *
 * @category Types
 */
export type MountHost = Element | DocumentFragment | Comment;

/**
 * Mountable node or {@link View} accepted by {@link mount}.
 *
 * @category Types
 */
export type MountTarget = Node | View<Node> | null | undefined | false;

/**
 * Valid tag name accepted by `h(...)`: any standard HTML tag with full autocomplete, or a valid
 * hyphenated custom element tag (per WHATWG spec, preventing accidental HTML-namespace SVG tags).
 *
 * @category Types
 */
export type TagName = keyof HTMLElementTagNameMap | `${string}-${string}`;

/**
 * Infers the exact `HTMLElement` subtype from a tag name such as `"input"` (`HTMLInputElement`),
 * `"ul"` (`HTMLUListElement`), or `"my-widget"` (`HTMLElement`).
 *
 * @category Types
 */
export type ElementOf<T extends string> = T extends keyof HTMLElementTagNameMap
  ? HTMLElementTagNameMap[T]
  : HTMLElement;

/**
 * Valid tag name accepted by {@link svg}: any standard SVG tag with full `SVGElementTagNameMap` autocomplete.
 *
 * @category Types
 */
export type SvgTagName = keyof SVGElementTagNameMap;

/**
 * Infers the exact `SVGElement` subtype from an SVG tag name such as `"svg"` (`SVGSVGElement`),
 * `"path"` (`SVGPathElement`), or `"circle"` (`SVGCircleElement`).
 *
 * @category Types
 */
export type SvgElementOf<T extends SvgTagName> = SVGElementTagNameMap[T];

/**
 * Scope-bound real-DOM element builder returned by {@link createH} and passed into {@link view},
 * `when`, `match`, and `each` callbacks.
 *
 * Call directly (`h(tag, spec?, children?)`) to construct real native `HTMLElement`s with
 * static and reactive bindings, or read `h.scope` to register imperative cleanups on the active `Scope`.
 *
 * @category Core
 */
export interface H {
  /** Creates a real DOM element from an HTML or custom element tag name. */
  <T extends TagName>(tag: T): ElementOf<T>;
  /** Creates a real DOM element with static/reactive bindings and optional children. */
  <T extends TagName>(tag: T, spec: BindSpec<ElementOf<T>>, children?: Children): ElementOf<T>;
  /** Creates a real DOM element with children and no bindings spec. */
  <T extends TagName>(tag: T, children: Children): ElementOf<T>;

  /** The `@embra/disposable` `Scope` owning all bindings, listeners, and adopted child views created by this builder. */
  readonly scope: Scope;
}
