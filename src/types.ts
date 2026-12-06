import type { DisposableLike, Disposer, IDisposable, Scope } from "@embra/disposable";
import type { Readable, ReadonlyReactiveList } from "@embra/reactivity";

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

/**
 * Typed DOM event listener map keyed by standard `HTMLElementEventMap` event names or custom event names.
 *
 * @category Types
 */
export type EventHandlers = {
  [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void;
} & {
  [event: string]: ((event: Event) => void) | undefined;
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
 * Static and fine-grained reactive DOM bindings applied by {@link Dom | h()}.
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
 * A self-owning UI unit pairing its root DOM node with a `dispose()` method.
 * Any component returning `{ el, dispose: s.dispose }` satisfies `View` and composes directly
 * as a child of `h(...)`, a branch result of `h.when` / `h.match` / `h.each`, or a target of {@link mount}.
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
 * Valid return value of a `h.when`, `h.match`, or `h.each` branch callback.
 *
 * @category Types
 */
export type BranchResult = Node | View<Node> | null | undefined | false;

/**
 * Value narrowed by `h.when` — excludes `null`, `undefined`, and `false` while preserving `0` and `""`.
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
 * Valid tag name accepted by `h(...)`: any standard HTML tag with full autocomplete, or a custom element tag.
 *
 * @category Types
 */
export type TagName = keyof HTMLElementTagNameMap | (string & {});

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
 * Scope-bound DOM builder returned by {@link dom}.
 *
 * Call directly (`h(tag, spec?, children?)`) to construct real `HTMLElement`s with
 * static and reactive bindings, or use `h.when`, `h.match`, and `h.each` for scoped dynamic
 * regions returning native `DocumentFragment`s.
 *
 * @category Core
 */
export interface Dom {
  /** Creates a real DOM element from an HTML or custom element tag name. */
  <T extends TagName>(tag: T): ElementOf<T>;
  /** Creates a real DOM element with static/reactive bindings and optional children. */
  <T extends TagName>(tag: T, spec: BindSpec<ElementOf<T>>, children?: Children): ElementOf<T>;
  /** Creates a real DOM element with children and no bindings spec. */
  <T extends TagName>(tag: T, children: Children): ElementOf<T>;

  /** The `@embra/disposable` `Scope` owning all bindings, listeners, and dynamic regions created by this builder. */
  readonly scope: Scope;

  /**
   * Renders a dynamic DOM branch while `source$` is present (anything except `null`, `undefined`,
   * or `false`; `0` and `""` count as present) and returns a native `DocumentFragment`.
   *
   * Subsequent updates while present update `value$` in place without rebuilding DOM.
   * Use the callback's `h` parameter (bound to the branch's child `Scope`) for inline reactive elements,
   * or return a standalone {@link View} component.
   */
  when<T>(
    source$: Readable<T>,
    render: (value$: Readable<Present<T>>, h: Dom) => BranchResult,
    fallback?: (h: Dom) => BranchResult,
  ): DocumentFragment;

  /**
   * Renders one of several branches matched directly by the primitive value of `source$`,
   * returning a native `DocumentFragment`.
   */
  match<K extends string | number>(
    source$: Readable<K>,
    cases: Partial<Record<K, (h: Dom) => BranchResult>>,
  ): DocumentFragment;
  /**
   * Renders one of several branches selected by a discriminant property name on `source$`,
   * automatically narrowing `value$` per case and updating same-key changes in place without rebuilding DOM.
   */
  match<T, K extends keyof T>(
    source$: Readable<T>,
    key: T[K] extends string | number ? K : never,
    cases: {
      [P in T[K] & (string | number)]?: (value$: Readable<Extract<T, Record<K, P>>>, h: Dom) => BranchResult;
    },
  ): DocumentFragment;
  /**
   * Renders one of several branches selected by `keyFn`, updating same-key changes in place without rebuilding DOM.
   */
  match<T, K extends string | number>(
    source$: Readable<T>,
    keyFn: (value: T) => K,
    cases: Partial<Record<K, (value$: Readable<T>, h: Dom) => BranchResult>>,
  ): DocumentFragment;

  /**
   * Renders a keyed reactive list from a `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`,
   * returning a native `DocumentFragment`.
   *
   * Each unique key renders once with its own row `h` (bound to a per-key `Scope`), reactive `item$`,
   * and reactive `index$`. Untouched DOM nodes stay in place to preserve focus, scroll position, and transitions.
   */
  each<T, K extends string | number>(
    source$: Readable<readonly T[]> | ReadonlyReactiveList<T>,
    keyFn: (item: T) => K,
    render: (item$: Readable<T>, h: Dom, index$: Readable<number>) => BranchResult,
  ): DocumentFragment;
}
