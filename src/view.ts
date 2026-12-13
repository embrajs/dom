import {
  AbstractScope,
  type DisposableLike,
  dispose,
  type ManagedDisposer,
  type OwnedScope,
  type Scope,
  type ScopeOptions,
  toDisposable,
} from "@embra/disposable";
import { isReadable } from "@embra/reactivity";
import { bindAttr, bindProp, bindStyle, bindText } from "./bind";
import { listen } from "./listen";
import {
  dev_adoptedDynamicFrags,
  dev_assertFragmentOwner,
  dev_assertTextOnly,
  dynamicFrags,
  isNode,
  isView,
  removeNodes,
  setAttr,
  setStyle,
  toNodes,
} from "./shared";
import type { H, MountHost, MountTarget, StyleProp, View, ViewScope, WritableDomProp } from "./types";

/** @internal */
export type OwnedViewScope = OwnedScope<ViewScope>;

/** @internal */
export const dev_dynamicAnchors = /* @__PURE__ */ new WeakSet<Node>();

const dev_scopeIds = /* @__PURE__ */ new WeakMap<Scope, number>();
const dev_sealedScopes = /* @__PURE__ */ new WeakSet<Scope>();
let dev_nextScopeId = 1;
let dev_minScopeId = 0;

function dev_assertValidScope(s: Scope): void {
  if (dev_sealedScopes.has(s)) {
    throw new Error(
      "Cannot register resources on `s` after its `view`/`when`/`match`/`each` setup callback has returned. Manage dynamic resources with `scopeOne()` / `scopeSet()` / `scopeMap()` created during setup, or use `when`/`match`/`each`.",
    );
  }
  if (dev_minScopeId && (dev_scopeIds.get(s) as number) < dev_minScopeId) {
    throw new Error(
      "Outer `ViewScope` cannot register resources or child views inside a nested `view`/`when`/`match`/`each` callback. Use the callback's own `s` parameter instead.",
    );
  }
}

/** @internal */
export function dev_sealSetupScope(s: Scope): void {
  dev_sealedScopes.add(s);
}

/** @internal */
export function dev_runInBranchScope<R>(sub: Scope, fn: () => R): R {
  const prevMin = dev_minScopeId;
  dev_minScopeId = dev_scopeIds.get(sub) as number;
  try {
    return fn();
  } finally {
    dev_minScopeId = prevMin;
  }
}

/** @internal */
export function dev_hasDynamicAnchor(node: Node): boolean {
  for (let cur = node.firstChild; cur; cur = cur.nextSibling) {
    if (dev_dynamicAnchors.has(cur)) {
      return true;
    }
  }
  return false;
}

function dev_assertHProps(props: Record<string, any>): void {
  if (isView(props)) {
    throw new TypeError("Adopt a child View with s.h(child) before passing it as a child.");
  }
  for (const key in props) {
    if (key === "class") {
      throw new TypeError(
        's.h() does not accept "class". Use "className" (with cls() for reactive classes) or bindClassToggle() in setup.',
      );
    }
    if (key === "ref") {
      throw new TypeError('s.h() does not accept "ref". Use "setup" or assign the returned element directly.');
    }
    if (key === "on") {
      const val = props[key];
      if (val != null && typeof val === "object") {
        for (const event in val) {
          if (isReadable(val[event])) {
            throw new TypeError(`s.h() "on.${event}" expects a fixed event handler, not a Readable.`);
          }
        }
      }
    }
  }
}

function dev_assertHChild(child: unknown, scope: Scope): void {
  if (isView(child) || typeof child === "function") {
    throw new TypeError("Use s.h(Child()) to adopt a component before insertion.");
  }
  if (isNode(child)) {
    dev_assertFragmentOwner(child, scope);
  }
}

function applyProp(scope: Scope, node: HTMLElement, key: string, value: any): void {
  // HTML className is writable here even though the public bindProp excludes it.
  if (isReadable(value)) scope.use(bindProp(node, key as WritableDomProp<HTMLElement>, value));
  else (node as any)[key] = value;
}

// Accepts a single child (recursing only on real Arrays) instead of `(list, start)`
// so `scopeH` never passes `arguments` to a helper (avoiding V8 arguments escape /
// heap allocation and keeping the array loop monomorphic).
function appendChild(scope: Scope, node: HTMLElement, child: any): void {
  if (child == null || child === false) return;
  if (Array.isArray(child)) {
    for (let i = 0; i < child.length; i++) appendChild(scope, node, child[i]);
  } else if (isReadable(child)) {
    const text = document.createTextNode("");
    scope.use(bindText(text, child));
    node.append(text);
  } else {
    if (__DEV__) dev_assertHChild(child, scope);
    node.append(child);
  }
}

// Kept as a module top-level function (attached to `ViewScopeClass.prototype.h` below)
// rather than a class method inside the IIFE or a shared `buildHTML(..., scope?)` helper:
// 1. Inside the IIFE/class, minified local names shift relative to top-level `el()`/`svg()`
//    and lose gzip dictionary sharing across their parallel DOM-building loops.
// 2. Sharing a `buildHTML` helper with `el()` causes esbuild consumers of static `el()` to
//    bundle `bind*`/`listen` (no cross-function `scope === undefined` constant propagation)
//    and escapes `arguments`.
// Keep `arguments` strictly indexed in place (never pass `arguments` out or spread `...rest`).
function scopeH(this: OwnedViewScope, first: any, props?: any): any {
  if (__DEV__) dev_assertValidScope(this);
  if (typeof first !== "string") {
    if (first == null || first === false) {
      if (this.disposed) this.use(undefined);
      return null;
    }
    if (__DEV__ && !isView(first)) {
      throw new TypeError(
        typeof first === "function"
          ? "Call the component first: s.h(Child())."
          : "s.h() expects a View, an HTML tag, or null | undefined | false.",
      );
    }
    return this.use(first).el;
  }
  if (this.disposed) this.use(undefined);
  const node = document.createElement(first);
  let start = 1;

  if (
    typeof props === "object" &&
    props !== null &&
    !("nodeType" in props) &&
    !Array.isArray(props) &&
    !isReadable(props)
  ) {
    if (__DEV__) dev_assertHProps(props);
    start = 2;
    for (const key in props) {
      const val = props[key];
      if (val === undefined || key === "value" || key === "checked" || key === "setup") continue;
      if (key === "attrs") {
        for (const attr in val) {
          const v = val[attr];
          if (isReadable(v)) this.use(bindAttr(node, attr, v));
          else setAttr(node, attr, v);
        }
      } else if (key === "style") {
        for (const prop in val) {
          const v = val[prop];
          if (isReadable(v)) this.use(bindStyle(node, prop as StyleProp, v));
          else setStyle(node.style, prop, v);
        }
      } else if (key === "on") {
        for (const event in val) {
          const fn = val[event];
          if (fn !== undefined) this.use(listen(node, event, fn));
        }
      } else applyProp(this, node, key, val);
    }
  }

  if (arguments.length === start + 1 && isReadable(arguments[start])) {
    this.use(bindText(node, arguments[start]));
  } else {
    for (let i = start; i < arguments.length; i++) {
      appendChild(this, node, arguments[i]);
    }
  }

  if (start === 2) {
    if (props.value !== undefined) applyProp(this, node, "value", props.value);
    if (props.checked !== undefined) applyProp(this, node, "checked", props.checked);
    if (__DEV__) {
      const result = props.setup?.(node, this);
      if (props.setup) {
        if (typeof (result as PromiseLike<unknown> | null | undefined)?.then === "function") {
          throw new TypeError("Element setup must be synchronous.");
        }
        if (arguments.length === 3 && isReadable(arguments[2])) {
          dev_assertTextOnly(node);
        }
      }
    } else {
      props.setup?.(node, this);
    }
  }

  return node;
}

const ViewScopeImpl: new (options?: ScopeOptions) => OwnedViewScope = /* @__PURE__ */ (() => {
  class ViewScopeClass extends AbstractScope {
    declare h: ViewScope["h"];
    getH(): H {
      return this.h.bind(this) as H;
    }
  }
  // Attach top-level `scopeH` instead of defining `h()` inside the class body;
  // see the comment above `scopeH` for why keeping it top-level matters for gzip.
  ViewScopeClass.prototype.h = scopeH;
  return ViewScopeClass;
})();

const dev_ViewScopeImpl: new (options?: ScopeOptions) => OwnedViewScope = /* @__PURE__ */ (() => {
  class DevViewScopeClass extends ViewScopeImpl {
    override use<T extends DisposableLike | null | undefined>(value: T): T {
      dev_assertValidScope(this);
      super.use(value);
      if (isView(value) && dynamicFrags.has(value.el)) {
        dev_adoptedDynamicFrags.set(value.el, this);
      }
      return value;
    }

    override useAll(items: Iterable<DisposableLike | null | undefined>): void {
      dev_assertValidScope(this);
      super.useAll(items);
    }

    override adopt<T>(value: T, onDispose: (value: T) => void): T {
      dev_assertValidScope(this);
      return super.adopt(value, onDispose);
    }
  }
  return DevViewScopeClass;
})();

/**
 * Create an independently owned {@link ViewScope}. Dispose it on construction failure and teardown.
 *
 * @category Views & Control Flow
 */
export function viewScope(options?: ScopeOptions): OwnedScope<ViewScope> {
  if (__DEV__) {
    const s = new dev_ViewScopeImpl(options);
    dev_scopeIds.set(s, dev_nextScopeId++);
    return s;
  }
  return new ViewScopeImpl(options);
}

/**
 * Builds a self-owning {@link View} (`{ el, dispose }`) backed by its own {@link ViewScope}.
 *
 * Use `s.h(tag, props?, ...children)` for HTML with scoped bindings, or adopt a child
 * immediately with `s.h(Child())`. Register additional resources individually with `s.use`.
 * If setup throws, the scope releases everything registered so far.
 *
 * @param fn - Setup callback receiving a {@link ViewScope} `s` and returning a root `Node` or child `View`.
 * @param options - Optional `@embra/disposable` `ScopeOptions` (e.g. `{ name }` for `@embra/disposable/debug`; ignored in production).
 * @returns A self-owning {@link View} pairing the root node with `dispose`.
 *
 * @example
 * ```ts
 * import { mount, view } from "@embra/dom";
 * import { writable } from "@embra/reactivity";
 *
 * const Counter = () =>
 *   view((s) => {
 *     const count$ = s.use(writable(0));
 *     return s.h("button", {
 *       on: { click: () => count$.update(n => n + 1) },
 *     }, "Count: ", count$);
 *   });
 *
 * const unmount = mount(document.body, Counter());
 * unmount();
 * ```
 *
 * @category Views & Control Flow
 */
export function view<T extends Node>(fn: (s: ViewScope) => T | View<T>, options?: ScopeOptions): View<T> {
  const s = __DEV__
    ? viewScope(options?.name !== undefined ? options : fn.name ? { name: fn.name } : options)
    : viewScope();
  try {
    const res = __DEV__ ? dev_runInBranchScope(s, () => fn(s)) : fn(s);
    const root = isView(res) ? (s.use(res).el as T) : res;
    if (__DEV__) {
      dev_assertFragmentOwner(root, s);
      dev_sealSetupScope(s);
    }
    return { el: root, dispose: s.dispose };
  } catch (err) {
    s.dispose();
    throw err;
  }
}

/**
 * Mounts a native `Node` (`HTMLElement`, `DocumentFragment`, `Text`, etc.) or {@link View}
 * into `host` (`Element`, `ShadowRoot`, `DocumentFragment`, or a `Comment` anchor with a parent node)
 * and returns an idempotent `ManagedDisposer` that removes the mounted DOM and disposes the `View`.
 *
 * Works standalone (`const unmount = mount(document.body, App())`), with `using`, adopted by a
 * parent scope for portals (`s.use(mount(document.body, Dialog()))`), or directly as a React
 * `useEffect` cleanup (`useEffect(() => mount(ref.current!, App()), [])`).
 *
 * @param host - Target container (`Element` / `ShadowRoot` / `DocumentFragment`) or a `Comment` anchor with a parent node.
 * @param target - A native `Node`, a {@link View}, or `null` / `undefined` / `false` (no-op).
 * @returns An idempotent `ManagedDisposer` that unmounts the DOM and disposes `target` if it is a {@link View}.
 *
 * @category Views & Control Flow
 */
export function mount(host: MountHost, target: MountTarget): ManagedDisposer {
  if (__DEV__ && host.nodeType === 8 /* COMMENT_NODE */ && !host.parentNode) {
    throw new Error(
      "mount() cannot mount before a detached Comment anchor. Insert the Comment into a parent node before calling mount().",
    );
  }
  if (!target) {
    return toDisposable(() => {});
  }

  const v = isView(target) ? target : null;
  const root = v ? v.el : (target as Node);

  const dynamic = dynamicFrags.has(root);
  if (__DEV__) {
    if (dynamic && !v) {
      throw new Error(
        "mount() received a raw control-flow DocumentFragment without its View. Pass the View returned by when()/match()/each() directly so its scope is disposed on unmount.",
      );
    }
    if (!dynamic && root.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */ && dev_hasDynamicAnchor(root)) {
      throw new Error(
        "mount() received a DocumentFragment containing a control-flow anchor mixed with other nodes. Wrap them in a static root Element or mount the control-flow View directly.",
      );
    }
  }

  // A fragment empties on insertion. Only static roots need a snapshot for unmount.
  const nodes = dynamic ? null : toNodes(root);
  if (host.nodeType === 8 /* COMMENT_NODE */) {
    (host as Comment).before(root);
  } else {
    (host as ParentNode).append(root);
  }
  return toDisposable(() => {
    if (nodes) {
      removeNodes(nodes);
    }
    dispose(v);
  });
}
