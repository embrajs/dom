import { type DisposableLike, type Scope, type ScopeOptions, scope } from "@embra/disposable";
import { isReadable, isWritable, type Readable, watch } from "@embra/reactivity";
import { listen } from "./listen";
import type { AttrValue, BindSpec, Children, ElementOf, H, MaybeReadable, StyleValue, TagName, View } from "./types";
import { isNode, isView } from "./utils";

const EMPTY: Record<string, any> = {};

/** @internal */
export function toClass(v: any, track?: boolean): string | null {
  if (typeof v === "string") {
    return v;
  }
  if (!v || typeof v !== "object") {
    return "";
  }
  if (isReadable(v)) {
    return track ? toClass(v.get(), true) : null;
  }
  let out = "";
  if (Array.isArray(v)) {
    for (const item of v) {
      const part = toClass(item, track);
      if (part === null) {
        return null;
      }
      if (part) {
        if (out) {
          out += " ";
        }
        out += part;
      }
    }
  } else {
    for (const key in v) {
      let val = v[key];
      if (isReadable(val)) {
        if (!track) {
          return null;
        }
        val = val.get();
      }
      if (val) {
        if (out) {
          out += " ";
        }
        out += key;
      }
    }
  }
  return out;
}

// Dev-only trackers preventing outer `h` leaks across branches and post-setup registration after view/branch setup returns.
const dev_scopeIds = new WeakMap<Scope, number>();
const dev_sealedScopes = new WeakSet<Scope>();
let dev_nextScopeId = 1;
let dev_minScopeId = 0;

function dev_getScopeId(s: Scope): number {
  let id = dev_scopeIds.get(s);
  if (id === undefined) {
    id = dev_nextScopeId++;
    dev_scopeIds.set(s, id);
  }
  return id;
}

function dev_throwSealed(): never {
  throw new Error(
    "Cannot use `h` or register resources on `h.scope` after its `view`/`when`/`match`/`each` setup callback has returned. Manage dynamic resources with `scopeOne()` / `scopeSet()` / `scopeMap()` created during setup, or use `when`/`match`/`each`.",
  );
}

/** @internal */
export function dev_assertNotSealed(s: Scope): void {
  if (dev_sealedScopes.has(s)) {
    dev_throwSealed();
  }
}

/** @internal */
export function dev_sealSetupScope(s: Scope): void {
  dev_sealedScopes.add(s);
  s.use = dev_throwSealed;
  s.useAll = dev_throwSealed;
  s.adopt = dev_throwSealed;
}

/** @internal */
export function dev_runInBranchScope<R>(sub: Scope, fn: () => R): R {
  const prevMin = dev_minScopeId;
  dev_minScopeId = dev_getScopeId(sub);
  try {
    return fn();
  } finally {
    dev_minScopeId = prevMin;
  }
}

/** @internal */
export function dev_assertNotOuterScope(s: Scope): void {
  if (dev_minScopeId && dev_getScopeId(s) < dev_minScopeId) {
    throw new Error(
      "Outer `h` cannot register reactive bindings or child views inside a `view`/`when`/`match`/`each` callback. Use the callback's own `h` parameter or return a standalone View component.",
    );
  }
}

/** @internal */
export function setStyle(style: CSSStyleDeclaration, prop: string, value: StyleValue): void {
  const v = value ?? "";
  if (prop[0] === "-") {
    style.setProperty(prop, v);
  } else {
    (style as any)[prop] = v;
  }
}

/** @internal */
export function setAttr(el: Element, attr: string, value: AttrValue): void {
  if (value == null || value === false) {
    el.removeAttribute(attr);
  } else {
    el.setAttribute(attr, value === true ? "" : (value as string));
  }
}

/** @internal */
export function bindRecord<T, V>(
  target: T,
  input: Readonly<Record<string, MaybeReadable<V>>> | Readable<Readonly<Record<string, V>>>,
  apply: (target: T, key: string, value: V | null) => void,
  s: Scope,
): void {
  if (isReadable(input)) {
    __DEV__ && dev_assertNotOuterScope(s);
    let prev = EMPTY;
    s.use(
      input.subscribe((map) => {
        for (const key in prev) {
          if (!Object.hasOwn(map, key)) {
            apply(target, key, null);
          }
        }
        for (const key in map) {
          if (prev[key] !== map[key]) {
            apply(target, key, map[key]);
          }
        }
        prev = map;
      }),
    );
  } else {
    for (const key in input) {
      const val = input[key];
      if (isReadable(val)) {
        __DEV__ && dev_assertNotOuterScope(s);
        s.use(val.subscribe((v) => apply(target, key, v)));
      } else {
        apply(target, key, val);
      }
    }
  }
}

function bindControl<V>(el: any, prop: "value" | "checked", val: MaybeReadable<V>, s: Scope): void {
  if (isReadable(val)) {
    __DEV__ && dev_assertNotOuterScope(s);
    let composing = false;
    const sync = (next: any) => {
      if (!composing && el[prop] !== next) {
        el[prop] = next;
      }
    };
    if (isWritable(val) && "validity" in el) {
      const useIme = prop === "value" && el.tagName !== "SELECT";
      const commit = () => {
        if (!composing) {
          val.set(el[prop]);
          // Snap DOM back if a custom setter (e.g. withSetter) clamped/rejected back to the previous value.
          sync(val.peek());
        }
      };
      if (useIme) {
        s.use(
          listen(el, "compositionstart", () => {
            composing = true;
          }),
        );
        s.use(
          listen(el, "compositionend", () => {
            composing = false;
            commit();
          }),
        );
      }
      s.use(listen(el, useIme ? "input" : "change", commit));
    }
    s.use(val.subscribe(sync, { sync: true }));
  } else {
    el[prop] = val;
  }
}

/** @internal */
export function appendChildren(parent: Element, child: Children | undefined, s: Scope, root?: boolean): void {
  if (child == null || child === false) {
    return;
  }
  if (Array.isArray(child)) {
    for (const item of child) {
      appendChildren(parent, item, s);
    }
  } else if (isReadable(child)) {
    __DEV__ && dev_assertNotOuterScope(s);
    // Write `parent.textContent` directly for a sole root `Readable` to avoid a JS `Text` wrapper and
    // `createTextNode` + `append` crossings; engines update single-text children in place (use `[child$]` with `ref` siblings).
    const target: Node = root ? parent : document.createTextNode("");
    if (!root) {
      parent.append(target);
    }
    s.use(
      child.subscribe((v) => {
        target.textContent = (v ?? "") as string;
      }),
    );
  } else if (isView(child)) {
    __DEV__ && dev_assertNotOuterScope(s);
    parent.append(s.use(child).el);
  } else {
    parent.append(child as Node | string);
  }
}

function applySpec<T extends Element>(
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
            el.className = toClass(val, true) as string;
          }),
        );
      } else if (initial) {
        el.className = initial;
      }
    } else if (key === "style") {
      bindRecord<CSSStyleDeclaration, StyleValue>((el as unknown as HTMLElement).style, val, setStyle, s);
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
    } else if (key !== "value" && key !== "checked" && key !== "ref") {
      if (isReadable(val)) {
        __DEV__ && dev_assertNotOuterScope(s);
        s.use(
          val.subscribe((v) => {
            (el as any)[key] = v;
          }),
        );
      } else {
        (el as any)[key] = val;
      }
    }
  }

  appendChildren(el, children, s, true);

  if (spec.value !== undefined) {
    bindControl(el, "value", spec.value, s);
  }

  if (spec.checked !== undefined) {
    bindControl(el, "checked", spec.checked, s);
  }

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
 * Creates a real-DOM element builder `h` bound to an existing `@embra/disposable` `Scope`.
 *
 * Every call to `h(tag, spec?, children?)` returns a real native `HTMLElement` (zero wrapper
 * objects). All reactive subscriptions, event listeners, `ref` cleanups, and adopted child
 * {@link View}s are registered directly on `parentScope` and cleaned up deterministically on
 * disposal.
 *
 * Prefer {@link view} for function components and inline mounts. Use `createH(this.#s)` when a
 * stateful `class` widget or custom lifecycle host owns its own `Scope` directly (never pass a
 * parent component's `Scope` down into a child component).
 *
 * @param parentScope - The `@embra/disposable` `Scope` (e.g. `scope()` or `scopeSet()`) owned by the host.
 * @returns An {@link H} builder function with `.scope`.
 *
 * @example
 * ```ts
 * import { scope } from "@embra/disposable";
 * import { createH, type View } from "@embra/dom";
 *
 * class SearchBox implements View<HTMLDivElement> {
 *   readonly #s = scope({ name: "SearchBox" });
 *   readonly #input: HTMLInputElement;
 *   readonly el: HTMLDivElement;
 *   readonly dispose = this.#s.dispose;
 *
 *   constructor(defaultValue = "") {
 *     const h = createH(this.#s);
 *     this.#input = h("input", { type: "search", value: defaultValue });
 *     this.el = h("div", { class: "search-box" }, [this.#input]);
 *   }
 *
 *   get value() {
 *     return this.#input.value;
 *   }
 *
 *   reset() {
 *     this.#input.value = "";
 *     this.#input.focus();
 *   }
 * }
 * ```
 *
 * @category Core
 */
export function createH(parentScope: Scope): H {
  __DEV__ && dev_getScopeId(parentScope);

  function h<T extends TagName>(
    tag: T,
    specOrChildren?: BindSpec<ElementOf<T>> | Children,
    maybeChildren?: Children,
  ): ElementOf<T> {
    __DEV__ && dev_assertNotSealed(parentScope);
    const el = document.createElement(tag) as ElementOf<T>;

    if (
      typeof specOrChildren === "object" &&
      specOrChildren !== null &&
      !Array.isArray(specOrChildren) &&
      !isNode(specOrChildren) &&
      !isReadable(specOrChildren) &&
      !isView(specOrChildren)
    ) {
      applySpec(el, specOrChildren as BindSpec<ElementOf<T>>, maybeChildren, parentScope);
    } else {
      appendChildren(el, specOrChildren as Children | undefined, parentScope, true);
    }

    return el;
  }

  const builder = h as H;
  (builder as { scope: Scope }).scope = parentScope;

  return builder;
}

/**
 * Builds a self-owning {@link View} (`{ el, dispose }`) backed by its own internal
 * `@embra/disposable` `Scope` (accessible inside the callback as `h.scope`).
 *
 * Recommended default for function components and inline {@link mount} calls: automatically binds
 * the returned `Node` (or adopted child `View`) to the scope's `dispose`, disposes cleanly if `fn`
 * throws during construction, and composes directly into `h(...)`, `when`/`match`/`each`, or `mount`.
 *
 * @param fn - Builder callback receiving a scoped {@link H} element builder `h` and returning a root `Node` or child `View`.
 * @param options - Optional `@embra/disposable` `ScopeOptions` (e.g. `{ name }` for `@embra/disposable/debug` leak reports; ignored in production).
 * @returns A self-owning {@link View} pairing the root node with `dispose`.
 *
 * @example
 * ```ts
 * import { derived, writable } from "@embra/reactivity";
 * import { mount, view } from "@embra/dom";
 *
 * const Counter = () =>
 *   view((h) => {
 *     const count$ = writable(0);
 *     const disabled$ = derived(count$, (n) => n >= 10);
 *
 *     return h("div", { class: "counter" }, [
 *       h("span", ["Count: ", count$]),
 *       h("button", { disabled: disabled$, on: { click: () => count$.update((n) => n + 1) } }, "+1"),
 *     ]);
 *   });
 *
 * const unmount = mount(document.body, Counter());
 * unmount();
 * ```
 *
 * @category Core
 */
export function view<T extends Node>(fn: (h: H) => T | View<T>, options?: ScopeOptions): View<T> {
  const s = scope(options);
  const h = createH(s);
  try {
    const res = __DEV__ ? dev_runInBranchScope(s, () => fn(h)) : fn(h);
    const el = isView(res) ? (s.use(res).el as T) : res;
    __DEV__ && dev_sealSetupScope(s);
    return { el, dispose: s.dispose };
  } catch (err) {
    s.dispose();
    throw err;
  }
}
