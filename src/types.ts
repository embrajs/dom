import type { Disposer, IDisposable, Scope } from "@embra/disposable";
import type { Readable } from "@embra/reactivity";

/**
 * CSS style property value. Only explicit CSS strings are accepted (e.g. `"12px"`, `"50%"`, `"0.5"`).
 * Numeric values are intentionally not accepted to avoid implicit `number -> px` bugs on unitless properties
 * such as `opacity`, `zIndex`, `lineHeight`, or `flex`. Pass `null`, `undefined`, or `""` to remove a property.
 *
 * @category Types
 */
export type StyleValue = string | null | undefined;

type StandardStyleProp = {
  [K in keyof CSSStyleDeclaration]: K extends string
    ? string extends K
      ? never
      : CSSStyleDeclaration[K] extends string
        ? K extends "length" | "parentRule" | "cssText"
          ? never
          : K
        : never
    : never;
}[keyof CSSStyleDeclaration];

/**
 * Valid CSS property key for {@link bindStyle}: any writable camelCase `CSSStyleDeclaration`
 * property or `--custom-property`.
 *
 * @category Types
 */
export type StyleProp = StandardStyleProp | `--${string}`;

/**
 * Static inline style map accepted by {@link el} `props.style`, keyed by standard camelCase CSS
 * properties and `--custom-properties`.
 *
 * @typeParam V - Property value type (defaults to {@link StyleValue}).
 * @category Types
 */
export type StyleMap<V = StyleValue> = {
  [K in StandardStyleProp]?: V;
} & {
  [customProp: `--${string}`]: V;
};

/**
 * DOM attribute value. `false`, `null`, and `undefined` remove the attribute; `true` sets `""`;
 * strings and numbers are written as strings.
 *
 * @category Types
 */
export type AttrValue = string | number | boolean | null | undefined;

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

type IfEquals<X, Y, A = X, B = never> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? A : B;

type OmittedDomProp =
  | "class"
  | "className"
  | "classList"
  | "style"
  | "attrs"
  | "on"
  | "setup"
  | "ref"
  | "textContent"
  | "innerText"
  | "outerText"
  | "innerHTML"
  | "outerHTML"
  | "nodeValue";

/**
 * Writable DOM property keys of element `T` accepted by {@link bindProp} and {@link ElProps}.
 *
 * Filters out numeric/string index signatures (such as on `HTMLFormElement` and `HTMLSelectElement`),
 * read-only properties, methods, unsafe HTML/text sinks (`innerHTML`, `outerHTML`, `textContent`, etc.),
 * inline event handlers (`on*`), `aria*`, `style`, `classList`, and `className`.
 *
 * @typeParam T - Target DOM element subtype.
 * @category Types
 */
export type WritableDomProp<T extends Element> = {
  [K in keyof T]: K extends string
    ? string extends K
      ? never
      : K extends OmittedDomProp | `on${string}` | `aria${string}`
        ? never
        : NonNullable<T[K]> extends (...args: any[]) => any
          ? never
          : IfEquals<Pick<T, K>, { -readonly [Q in K]: T[Q] }, K>
    : never;
}[keyof T];

type NonPropsBrand = {
  readonly nodeType?: never;
  readonly subscribe?: never;
  readonly dispose?: never;
  readonly [Symbol.iterator]?: never;
};

/**
 * Static properties accepted as the optional second argument to {@link el}.
 *
 * Supports `className`, typed `style` ({@link StyleMap}), `attrs` (`setAttribute` / `removeAttribute`),
 * and any writable DOM property of `T` ({@link WritableDomProp}). Negative brand properties reject
 * accidental `Node`, `Readable`, `View`, or `Array` arguments at compile time.
 *
 * @typeParam T - Target HTML element subtype.
 * @category Types
 */
export type ElProps<T extends Element = HTMLElement> = NonPropsBrand & {
  /** Static `el.className` string. For reactive classes, use {@link cls} or {@link bindClassToggle}. */
  className?: string;
  /** Static inline CSS properties and `--custom-properties` (explicit CSS strings only). */
  style?: StyleMap<StyleValue>;
  /** Static DOM attributes applied via `setAttribute` / `removeAttribute` (e.g. `data-*`, `aria-*`, `role`). */
  attrs?: Readonly<Record<string, AttrValue>>;
} & {
  [K in WritableDomProp<T>]?: T[K];
};

/**
 * Flat attribute map accepted as the optional second argument to {@link svg}.
 *
 * Every key is applied as an SVG/DOM attribute via `setAttribute` / `removeAttribute` (`class` for classes,
 * CSS string for static `style`). For typed reactive styles, use {@link bindStyle}.
 *
 * @category Types
 */
export type SvgAttrs = NonPropsBrand & {
  readonly className?: never;
  readonly [attr: string]: AttrValue;
};

/**
 * Valid static child argument accepted by {@link el} and {@link svg}.
 *
 * `null`, `undefined`, and `false` are skipped; `0` and `""` are preserved.
 * Reactive `Readable`s, `View`s, and arrays are intentionally not accepted — use `bindText()`,
 * `s.h()`, or rest arguments instead.
 *
 * @category Types
 */
export type ElChild = Node | string | number | null | undefined | false;

/**
 * A self-owning UI unit pairing its root DOM node with a `dispose()` method.
 *
 * Created via {@link view}, control flow ({@link when} / {@link match} / {@link each}), or a
 * `class` widget owning a `@embra/disposable` `Scope`. Consume inline inside a parent component with
 * `s.h(child)` or mount directly with {@link mount}.
 *
 * @typeParam T - The root DOM node type.
 * @category Types
 */
export interface View<T extends Node = HTMLElement> extends IDisposable {
  readonly el: T;
  readonly dispose: Disposer;
}

type TextValue = string | number | null | undefined;
type MaybeReadable<T> = T | Readable<T>;

/**
 * A static class list or the value of a single class signal.
 *
 * @category Types
 */
export type ClassValue =
  | string
  | false
  | null
  | undefined
  | Readonly<Record<string, boolean | null | undefined>>
  | readonly ClassValue[];

/**
 * Class input with optional reactive names, nested lists and boolean switches.
 *
 * @category Types
 */
export type ClassInput =
  | MaybeReadable<ClassValue>
  | Readonly<Record<string, MaybeReadable<boolean | null | undefined>>>
  | readonly ClassInput[];

type HasGuaranteedReadable<T> = [T] extends [Readable<any>]
  ? true
  : [T] extends [readonly [infer Head, ...infer Tail]]
    ? HasGuaranteedReadable<Head> extends true
      ? true
      : HasGuaranteedReadable<Tail>
    : [T] extends [Readonly<Record<string, any>>]
      ? true extends {
          [K in keyof T]: string extends K
            ? never
            : number extends K
              ? never
              : [T[K]] extends [Readable<any>]
                ? true
                : never;
        }[keyof T]
        ? true
        : false
      : false;

/**
 * Static strings, guaranteed signals and possibly reactive inputs retain distinct result types.
 *
 * @category Types
 */
export type ClsResult<T extends readonly ClassInput[]> = T extends readonly ClassValue[]
  ? string
  : HasGuaranteedReadable<T> extends true
    ? Readable<string>
    : MaybeReadable<string>;

/**
 * Native child, text signal, static text or a nested list. Adopt Views with `s.h` first.
 *
 * @category Types
 */
export type HChild = Node | TextValue | false | Readable<TextValue> | readonly HChild[];

/**
 * HTML properties and scoped bindings. Form properties are one-way even for writable signals.
 *
 * @category Types
 */
export type HProps<E extends HTMLElement> = NonPropsBrand & {
  attrs?: Readonly<Record<string, MaybeReadable<AttrValue>>>;
  style?: StyleMap<MaybeReadable<StyleValue>>;
  className?: MaybeReadable<string>;
  on?: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void };
  /** Runs synchronously after children and form properties. Register cleanup with s.use. */
  setup?: (node: E, s: ViewScope) => void;
} & {
  [K in WritableDomProp<E>]?: MaybeReadable<E[K]>;
};

/**
 * Bound HTML builder and child View adopter returned by {@link ViewScope.getH}.
 *
 * @category Types
 */
export interface H {
  <T extends Node>(this: void, view: View<T>): T;
  <T extends Node>(this: void, view: View<T> | null | undefined | false): T | null;
  <K extends TagName>(this: void, tag: K, ...children: HChild[]): ElementOf<K>;
  <K extends TagName>(this: void, tag: K, props: HProps<ElementOf<K>>, ...children: HChild[]): ElementOf<K>;
}

/**
 * Build HTML and register resources during view or branch setup.
 *
 * @category Types
 */
export interface ViewScope extends Scope {
  h<T extends Node>(this: ViewScope, view: View<T>): T;
  h<T extends Node>(this: ViewScope, view: View<T> | null | undefined | false): T | null;
  h<K extends TagName>(this: ViewScope, tag: K, ...children: HChild[]): ElementOf<K>;
  h<K extends TagName>(this: ViewScope, tag: K, props: HProps<ElementOf<K>>, ...children: HChild[]): ElementOf<K>;
  /** Bind h once for local use in nested markup. */
  getH(): H;
}

// Type-only marker for roots whose children can change after insertion.
declare const dynamicRoot: unique symbol;

/**
 * A control-flow fragment whose children may change after insertion.
 * Use a stable wrapper element when rendering it inside an {@link each} row.
 *
 * @category Types
 */
export interface DynamicFragment extends DocumentFragment {
  readonly [dynamicRoot]: true;
}

/**
 * Valid return value of a {@link when} or {@link match} branch callback.
 *
 * @category Types
 */
export type BranchResult = Node | View<Node> | null | undefined | false;

type StaticRoot = Node & { readonly [dynamicRoot]?: never };

/**
 * Valid return value of an {@link each} row callback: a static root `Node` or {@link View}
 * (excluding {@link DynamicFragment} and `View<DynamicFragment>`), or a falsy value to render nothing.
 *
 * @category Types
 */
export type RowResult = StaticRoot | View<StaticRoot> | null | undefined | false;

/**
 * Value narrowed by {@link when} — excludes `null`, `undefined`, and `false` while preserving `0` and `""`.
 *
 * @category Types
 */
export type Present<T> = Exclude<T, null | undefined | false>;

/**
 * Host container (`Element`, `ShadowRoot`, `DocumentFragment`) or `Comment` anchor accepted by {@link mount}.
 *
 * @category Types
 */
export type MountHost = Element | ShadowRoot | DocumentFragment | Comment;

/**
 * Mountable native `Node` or {@link View} accepted by {@link mount}.
 *
 * @category Types
 */
export type MountTarget = Node | View<Node> | null | undefined | false;

/**
 * Valid tag name accepted by {@link el}: any standard HTML tag with full autocomplete, or a valid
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
