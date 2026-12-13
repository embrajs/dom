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
import { isView, removeNodes, toNodes } from "./shared";
import type { MountHost, MountTarget, View, ViewScope } from "./types";

/** @internal */
export type OwnedViewScope = OwnedScope<ViewScope>;

/**
 * Tracks control-flow `DocumentFragment`s (`when`/`match`/`each`) whose Views clean up their own
 * anchor and dynamic DOM nodes on `dispose()`, so `mount()` and outer branches never snapshot and
 * pin initial dynamic children in memory.
 * @internal
 */
export const dynamicFrags = /* @__PURE__ */ new WeakSet<Node>();

/** @internal */
export const dev_dynamicAnchors = /* @__PURE__ */ new WeakSet<Node>();

/** @internal */
export const dev_adoptedDynamicFrags = /* @__PURE__ */ new WeakSet<Node>();

const dev_scopeIds = /* @__PURE__ */ new WeakMap<Scope, number>();
const dev_sealedScopes = /* @__PURE__ */ new WeakSet<Scope>();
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

function dev_assertValidScope(s: Scope): void {
  if (dev_sealedScopes.has(s)) {
    throw new Error(
      "Cannot register resources on `s` after its `view`/`when`/`match`/`each` setup callback has returned. Manage dynamic resources with `scopeOne()` / `scopeSet()` / `scopeMap()` created during setup, or use `when`/`match`/`each`.",
    );
  }
  if (dev_minScopeId && dev_getScopeId(s) < dev_minScopeId) {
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
  dev_minScopeId = dev_getScopeId(sub);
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

const ViewScopeImpl: new (options?: ScopeOptions) => OwnedViewScope = /* @__PURE__ */ (() => {
  class ViewScopeClass extends AbstractScope {
    view<T extends Node>(v: View<T>): T;
    view<T extends Node>(v: View<T> | null | undefined | false): T | null;
    view<T extends Node>(v: View<T> | null | undefined | false): T | null {
      return v == null || v === false ? null : this.use(v).el;
    }
  }
  return ViewScopeClass;
})();

const dev_ViewScopeImpl: new (options?: ScopeOptions) => OwnedViewScope = /* @__PURE__ */ (() => {
  class DevViewScopeClass extends ViewScopeImpl {
    override use<T extends DisposableLike | null | undefined>(value: T): T {
      dev_assertValidScope(this);
      if (isView(value) && dynamicFrags.has(value.el)) {
        dev_adoptedDynamicFrags.add(value.el);
      }
      return super.use(value);
    }

    override useAll(items: Iterable<DisposableLike | null | undefined>): void {
      dev_assertValidScope(this);
      super.useAll(items);
    }

    override adopt<T>(value: T, onDispose: (value: T) => void): T {
      dev_assertValidScope(this);
      return super.adopt(value, onDispose);
    }

    override view<T extends Node>(v: View<T>): T;
    override view<T extends Node>(v: View<T> | null | undefined | false): T | null;
    override view<T extends Node>(v: View<T> | null | undefined | false): T | null {
      dev_assertValidScope(this);
      if (v == null || v === false) {
        return null;
      }
      if (!isView(v)) {
        throw new TypeError(
          "s.view() expects a View ({ el: Node, dispose() }) or null | undefined | false. Use s.use() for Disposers or other disposables.",
        );
      }
      if (dynamicFrags.has(v.el)) {
        dev_adoptedDynamicFrags.add(v.el);
      }
      return super.use(v).el;
    }
  }
  return DevViewScopeClass;
})();

/** @internal */
export function createViewScope(options?: ScopeOptions): OwnedViewScope {
  return __DEV__ ? new dev_ViewScopeImpl(options) : new ViewScopeImpl(options);
}

/**
 * Builds a self-owning {@link View} (`{ el, dispose }`) backed by its own {@link ViewScope}.
 *
 * Inside `fn(s)`, construct static DOM with {@link el} / {@link svg}, adopt child views inline
 * with `s.view(Child())` / `s.view(when(...))`, and register bindings or widgets with `s.use(...)`
 * / `s.useAll(...)`. If `fn` throws during setup, all resources already registered on `s` are
 * disposed automatically before rethrowing.
 *
 * To keep the tree in one expression, assign a node to a local variable where it appears
 * in the tree. A local function called during setup can register resources on `s` and
 * return a native node. The enclosing view disposes those resources.
 *
 * @param fn - Setup callback receiving a {@link ViewScope} `s` and returning a root `Node` or child `View`.
 * @param options - Optional `@embra/disposable` `ScopeOptions` (e.g. `{ name }` for `@embra/disposable/debug`; ignored in production).
 * @returns A self-owning {@link View} pairing the root node with `dispose`.
 *
 * @example
 * ```ts
 * import { bindText, el, listen, mount, view } from "@embra/dom";
 * import { writable } from "@embra/reactivity";
 *
 * const Counter = () =>
 *   view((s) => {
 *     const count$ = writable(0);
 *     let label: HTMLSpanElement;
 *     const root = el("div", (label = el("span")), incrementButton());
 *     s.use(bindText(label, count$));
 *     return root;
 *
 *     function incrementButton() {
 *       const button = el("button", { type: "button" }, "+1");
 *       s.use(listen(button, "click", () => count$.update((n) => n + 1)));
 *       return button;
 *     }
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
    ? createViewScope(options?.name !== undefined ? options : fn.name ? { name: fn.name } : options)
    : createViewScope();
  try {
    const res = __DEV__ ? dev_runInBranchScope(s, () => fn(s)) : fn(s);
    const root = isView(res) ? (s.use(res).el as T) : res;
    if (__DEV__) {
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
 * into `host` (`Element`, `ShadowRoot`, `DocumentFragment`, or a connected `Comment` anchor)
 * and returns an idempotent `ManagedDisposer` that removes the mounted DOM and disposes the `View`.
 *
 * Works standalone (`const unmount = mount(document.body, App())`), with `using`, adopted by a
 * parent scope for portals (`s.use(mount(document.body, Dialog()))`), or directly as a React
 * `useEffect` cleanup (`useEffect(() => mount(ref.current!, App()), [])`).
 *
 * @param host - Target container (`Element` / `ShadowRoot` / `DocumentFragment`) or connected `Comment` anchor.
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
