import { type DisposableLike, type Scope, scope, scopeMap, scopeOne } from "@embra/disposable";
import {
  isReadable,
  isWritable,
  type Owned,
  type Readable,
  type ReadonlyReactiveList,
  type Writable,
  watch,
  writable,
} from "@embra/reactivity";
import { listen } from "./listen";
import type {
  AttrValue,
  BindSpec,
  BranchResult,
  Children,
  Dom,
  ElementOf,
  MaybeReadable,
  StyleValue,
  TagName,
} from "./types";
import { isNode, isView, toNodes } from "./utils";

interface KeyedEntry<T> {
  item_: Owned<Writable<T>>;
  index_: Owned<Writable<number>>;
  nodes_: ChildNode[];
  gen_: number;
}

const EMPTY: Record<string, any> = {};
const EMPTY_NODES: ChildNode[] = [];

function toClass(v: any, mode: number): string | null {
  if (typeof v === "string") {
    return v;
  }
  if (!v || typeof v !== "object") {
    return "";
  }
  if (mode && isReadable(v)) {
    return mode > 1 ? toClass(v.get(), 0) : null;
  }
  let out = "";
  if (Array.isArray(v)) {
    for (const item of v) {
      const part = toClass(item, mode);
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
      if (mode && isReadable(val)) {
        if (mode < 2) {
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

// Dev-only tracker preventing outer `h` from leaking bindings into an active child branch callback.
const devBlockedScopes = new Set<Scope>();

function runWithBlockedOuterScope<R>(outerScope: Scope, fn: () => R): R {
  devBlockedScopes.add(outerScope);
  try {
    return fn();
  } finally {
    devBlockedScopes.delete(outerScope);
  }
}

function assertNotOuterScope(s: Scope): void {
  if (devBlockedScopes.has(s)) {
    throw new Error(
      "Outer `h` cannot register reactive bindings or dynamic regions inside a `when`/`match`/`each` callback. Use the callback's own `h` parameter or return a standalone View component.",
    );
  }
}

function mountBranchNodes(result: BranchResult, sub: Scope): ChildNode[] {
  if (!result) {
    return EMPTY_NODES;
  }
  const nodes = toNodes(isView(result) ? sub.use(result).el : result);
  if (nodes.length) {
    sub.use(() => {
      for (const node of nodes) {
        node.remove();
      }
    });
  }
  return nodes;
}

function bindMaybe<T>(value: MaybeReadable<T>, apply: (val: T) => void, s: Scope): void {
  if (isReadable(value)) {
    __DEV__ && assertNotOuterScope(s);
    s.use(value.subscribe(apply));
  } else {
    apply(value);
  }
}

function bindRecord<V>(
  input: Readonly<Record<string, MaybeReadable<V>>> | Readable<Readonly<Record<string, V>>>,
  apply: (key: string, value: V | null) => void,
  s: Scope,
): void {
  if (isReadable(input)) {
    __DEV__ && assertNotOuterScope(s);
    let prev = EMPTY;
    s.use(
      input.subscribe((map) => {
        for (const key in prev) {
          if (!Object.hasOwn(map, key)) {
            apply(key, null);
          }
        }
        for (const key in map) {
          if (prev[key] !== map[key]) {
            apply(key, map[key]);
          }
        }
        prev = map;
      }),
    );
  } else {
    for (const key in input) {
      bindMaybe(input[key], (v) => apply(key, v), s);
    }
  }
}

function bindControl<V>(el: any, prop: "value" | "checked", val: MaybeReadable<V>, s: Scope): void {
  if (isReadable(val)) {
    __DEV__ && assertNotOuterScope(s);
    let composing = false;
    if (isWritable(val) && "validity" in el) {
      const useIme = prop === "value" && el.tagName !== "SELECT";
      if (useIme) {
        s.use(
          listen(el, "compositionstart", () => {
            composing = true;
          }),
        );
        s.use(
          listen(el, "compositionend", () => {
            composing = false;
            val.set(el[prop]);
            // Snap DOM back if a custom setter (e.g. withSetter) clamped/rejected back to the previous value.
            const current = val.peek();
            if (el[prop] !== current) {
              el[prop] = current;
            }
          }),
        );
      }
      s.use(
        listen(el, useIme ? "input" : "change", () => {
          if (!composing) {
            val.set(el[prop]);
            const current = val.peek();
            if (el[prop] !== current) {
              el[prop] = current;
            }
          }
        }),
      );
    }
    s.use(
      val.subscribe(
        (next) => {
          if (!composing && el[prop] !== next) {
            el[prop] = next;
          }
        },
        { sync: true },
      ),
    );
  } else {
    el[prop] = val;
  }
}

function appendChildren(parent: Element, child: Children | undefined, s: Scope, root?: boolean): void {
  if (child == null || child === false) {
    return;
  }
  if (Array.isArray(child)) {
    for (const item of child) {
      appendChildren(parent, item, s);
    }
  } else if (isReadable(child)) {
    __DEV__ && assertNotOuterScope(s);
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
    __DEV__ && assertNotOuterScope(s);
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
      if (val) {
        const initial = toClass(val, 1);
        if (initial === null) {
          __DEV__ && assertNotOuterScope(s);
          s.use(
            watch(() => {
              el.className = toClass(val, 2) as string;
            }),
          );
        } else {
          el.className = initial;
        }
      }
    } else if (key === "style") {
      const style = (el as unknown as HTMLElement).style;
      bindRecord<StyleValue>(
        val,
        (prop, value) => {
          const v = value ?? "";
          if (prop[0] === "-") {
            style.setProperty(prop, v);
          } else {
            (style as any)[prop] = v;
          }
        },
        s,
      );
    } else if (key === "attrs") {
      bindRecord<AttrValue>(
        val,
        (attr, value) => {
          if (value == null || value === false) {
            el.removeAttribute(attr);
          } else {
            el.setAttribute(attr, value === true ? "" : (value as string));
          }
        },
        s,
      );
    } else if (key === "on") {
      for (const eventName in val) {
        const listener = val[eventName];
        if (listener) {
          __DEV__ && assertNotOuterScope(s);
          s.use(listen(el, eventName, listener as EventListener));
        }
      }
    } else if (key !== "value" && key !== "checked" && key !== "ref") {
      bindMaybe(
        val,
        (v) => {
          (el as any)[key] = v;
        },
        s,
      );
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
      __DEV__ && assertNotOuterScope(s);
      if (Array.isArray(cleanup)) {
        s.useAll(cleanup);
      } else {
        s.use(cleanup as DisposableLike);
      }
    }
  }
}

function mountSwitch(
  parentScope: Scope,
  label: string,
  source$: Readable<any>,
  cases: Record<any, (...args: any[]) => BranchResult>,
  getKey?: (val: any) => any,
): DocumentFragment {
  __DEV__ && assertNotOuterScope(parentScope);
  const frag = document.createDocumentFragment();
  const anchor = document.createComment(label);
  frag.append(anchor);
  parentScope.use(() => anchor.remove());

  const branchSlot = parentScope.use(scopeOne<Scope>());
  let activeKey: any = EMPTY;
  let inner$: Owned<Writable<any>> | null = null;

  parentScope.use(
    source$.subscribe((val) => {
      const key = getKey ? getKey(val) : val;
      if (key === activeKey) {
        inner$?.set(val);
        return;
      }
      activeKey = key;

      const handler = Object.hasOwn(cases, key) ? cases[key] : undefined;
      if (handler) {
        const sub = branchSlot.use(scope());
        const childH = dom(sub);
        inner$ = getKey ? sub.use(writable(val)) : null;
        const res = __DEV__
          ? runWithBlockedOuterScope(parentScope, () => (inner$ ? handler(inner$, childH) : handler(childH)))
          : inner$
            ? handler(inner$, childH)
            : handler(childH);
        const nodes = mountBranchNodes(res, sub);
        if (nodes.length) {
          anchor.before(...nodes);
        }
      } else {
        inner$ = null;
        branchSlot.flush();
      }
    }),
  );

  return frag;
}

/**
 * Creates a lightweight DOM builder `h` bound to `scope`.
 *
 * Every call to `h(tag, spec?, children?)` returns a real native `HTMLElement` (zero wrapper
 * objects), and `h.when`, `h.match`, and `h.each` return native `DocumentFragment`s. All reactive
 * subscriptions, event listeners, adopted child {@link View}s, and dynamic regions are registered
 * directly on `scope` (or child branch scopes) and cleaned up deterministically on disposal.
 *
 * Components remain self-owning: each component creates its own `scope()` + `dom(s)` internally
 * and returns `{ el: root, dispose: s.dispose }` without accepting a parent `scope`.
 *
 * @param parentScope - The `@embra/disposable` `Scope` (e.g. `scope()` or `scopeSet()`) owning created bindings.
 * @returns A {@link Dom} builder function `h` with `.scope`, `.when`, `.match`, and `.each`.
 *
 * @example
 * ```ts
 * import { scope } from "@embra/disposable";
 * import { derived, writable } from "@embra/reactivity";
 * import { dom, mount, type View } from "@embra/dom";
 *
 * function Counter(): View<HTMLDivElement> {
 *   const s = scope();
 *   const h = dom(s);
 *   const count$ = writable(0);
 *
 *   const root = h("div", { class: "counter" }, [
 *     h("span", ["Count: ", count$]),
 *     h(
 *       "button",
 *       {
 *         disabled: derived(count$, (n) => n >= 10),
 *         on: { click: () => count$.update((n) => n + 1) },
 *       },
 *       "+1",
 *     ),
 *   ]);
 *
 *   return { el: root, dispose: s.dispose };
 * }
 *
 * const unmount = mount(document.body, Counter());
 * unmount();
 * ```
 *
 * @category Core
 */
export function dom(parentScope: Scope): Dom {
  function h<T extends TagName>(
    tag: T,
    specOrChildren?: BindSpec<ElementOf<T>> | Children,
    maybeChildren?: Children,
  ): ElementOf<T> {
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

  const builder = h as Dom;
  (builder as { scope: Scope }).scope = parentScope;

  builder.when = (source$, render, fallback) =>
    mountSwitch(
      parentScope,
      __DEV__ ? "when" : "",
      source$,
      fallback ? { true: render, false: (_: any, h: Dom) => fallback(h) } : { true: render },
      (val) => val != null && val !== false,
    );

  builder.match = ((source$: Readable<any>, keyOrCases: any, maybeCases?: any) =>
    mountSwitch(
      parentScope,
      __DEV__ ? "match" : "",
      source$,
      maybeCases ?? keyOrCases,
      maybeCases === undefined ? undefined : typeof keyOrCases === "function" ? keyOrCases : (val) => val[keyOrCases],
    )) as Dom["match"];

  builder.each = function each<T, K extends string | number>(
    source$: Readable<readonly T[]> | ReadonlyReactiveList<T>,
    keyFn: (item: T) => K,
    render: (item$: Readable<T>, h: Dom, index$: Readable<number>) => BranchResult,
  ): DocumentFragment {
    __DEV__ && assertNotOuterScope(parentScope);
    const frag = document.createDocumentFragment();
    const anchor = document.createComment(__DEV__ ? "each" : "");
    frag.append(anchor);
    parentScope.use(() => anchor.remove());

    const entries = parentScope.use(scopeMap<K>());
    let gen = 0;

    parentScope.use(
      (isReadable(source$) ? source$ : source$.$).subscribe((raw: any) => {
        const items: readonly T[] = Array.isArray(raw) ? raw : raw.array;
        const nextEntries: KeyedEntry<T>[] = [];
        const run = ++gen;

        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const key = keyFn(item);
          let entry = entries.get(key) as KeyedEntry<T> | undefined;
          if (entry) {
            if (__DEV__ && entry.gen_ === run) {
              throw new Error(`Duplicate key in each: ${String(key)}`);
            }
            entry.gen_ = run;
            entry.item_.set(item);
            entry.index_.set(i);
          } else {
            const sub = scope();
            const item_ = sub.use(writable(item));
            const index_ = sub.use(writable(i));
            entry = entries.adopt(key, { item_, index_, nodes_: EMPTY_NODES, gen_: run }, sub.dispose);
            const res = __DEV__
              ? runWithBlockedOuterScope(parentScope, () => render(item_, dom(sub), index_))
              : render(item_, dom(sub), index_);
            entry.nodes_ = mountBranchNodes(res, sub);
          }
          nextEntries.push(entry);
        }

        for (const key of entries.keys()) {
          if ((entries.get(key) as KeyedEntry<T>).gen_ !== run) {
            entries.flush(key);
          }
        }

        let cursor: ChildNode = anchor;
        for (let i = nextEntries.length - 1; i >= 0; i--) {
          const nodes = nextEntries[i].nodes_;
          for (let j = nodes.length - 1; j >= 0; j--) {
            const node = nodes[j];
            if (node.nextSibling !== cursor) {
              cursor.before(node);
            }
            cursor = node;
          }
        }
      }),
    );

    return frag;
  };

  return builder;
}
