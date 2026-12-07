import { type Scope, scope, scopeMap, scopeOne } from "@embra/disposable";
import {
  type Cleanup,
  isReadable,
  type Owned,
  type Readable,
  type ReadonlyReactiveList,
  type Writable,
  writable,
} from "@embra/reactivity";
import { createH, dev_runInBranchScope, dev_sealSetupScope } from "./dom";
import type { BranchResult, H, Present, View } from "./types";
import { isView, toNodes } from "./utils";

interface KeyedEntry<T> {
  item_: Owned<Writable<T>>;
  index_: Owned<Writable<number>>;
  nodes_: ChildNode[];
  gen_: number;
}

const EMPTY = {};
const EMPTY_NODES: ChildNode[] = [];

function removeNodes(nodes: ChildNode[]): void {
  for (const node of nodes) {
    node.remove();
  }
}

function mountBranchNodes(result: BranchResult, sub: Scope): ChildNode[] {
  if (!result) {
    return EMPTY_NODES;
  }
  const nodes = toNodes(isView(result) ? sub.use(result).el : result);
  if (nodes.length) {
    sub.adopt(nodes, removeNodes);
  }
  return nodes;
}

function mountSwitch(
  label: string,
  source$: Readable<any>,
  cases: Record<any, ((...args: any[]) => BranchResult) | undefined>,
  getKey?: (val: any) => any,
): View<DocumentFragment> {
  const frag = document.createDocumentFragment();
  const anchor = document.createComment(label);
  frag.append(anchor);

  const branchSlot = scopeOne<Scope>();
  let activeKey: any = EMPTY;
  let inner$: Owned<Writable<any>> | null = null;
  let stop: Cleanup;

  try {
    stop = source$.subscribe((val) => {
      const key = getKey ? getKey(val) : val;
      if (key === activeKey) {
        inner$?.set(val);
        return;
      }
      activeKey = key;

      const handler = Object.hasOwn(cases, key) ? cases[key] : undefined;
      if (handler) {
        const sub = branchSlot.use(scope());
        const childH = createH(sub);
        inner$ = getKey && key !== false ? sub.use(writable(val)) : null;
        const res = __DEV__ ? dev_runInBranchScope(sub, () => handler(childH, inner$)) : handler(childH, inner$);
        const nodes = mountBranchNodes(res, sub);
        __DEV__ && dev_sealSetupScope(sub);
        if (nodes.length) {
          anchor.before(...nodes);
        }
      } else {
        inner$ = null;
        branchSlot.flush();
      }
    });
  } catch (err) {
    branchSlot.dispose();
    throw err;
  }

  return {
    el: frag,
    dispose() {
      stop();
      anchor.remove();
      branchSlot.dispose();
    },
  };
}

/**
 * Renders a dynamic DOM branch while `source$` is present (anything except `null`, `undefined`,
 * or `false`; `0` and `""` count as present) and returns a self-owning {@link View} wrapping a
 * native `DocumentFragment`.
 *
 * Subsequent updates while present update `value$` in place without rebuilding DOM.
 * Name the callback's first parameter `h` to shadow any outer `h` and bind inline reactive elements
 * to the branch's child `Scope`, or return a standalone {@link View} component directly.
 * Composes directly into `h(...)`, other control-flow callbacks, or {@link mount}.
 *
 * @param source$ - Reactive source controlling presence and branch payload.
 * @param render - Branch renderer receiving `(h, value$)` when `source$` is present.
 * @param fallback - Optional fallback renderer receiving `(h)` while `source$` is absent.
 * @returns A self-owning {@link View} wrapping the branch's `DocumentFragment`.
 *
 * @category Control Flow
 */
export function when<T>(
  source$: Readable<T>,
  render: (h: H, value$: Readable<Present<T>>) => BranchResult,
  fallback?: (h: H) => BranchResult,
): View<DocumentFragment> {
  return mountSwitch(
    __DEV__ ? "when" : "",
    source$,
    { true: render, false: fallback },
    (val) => val != null && val !== false,
  );
}

/**
 * Renders one of several branches matched directly by the primitive value of `source$`,
 * returning a self-owning {@link View} wrapping a native `DocumentFragment`.
 *
 * @category Control Flow
 */
export function match<K extends string | number>(
  source$: Readable<K>,
  cases: Partial<Record<K, (h: H) => BranchResult>>,
): View<DocumentFragment>;
/**
 * Renders one of several branches selected by a discriminant property name on `source$`,
 * automatically narrowing `value$` per case and updating same-key changes in place without rebuilding DOM.
 *
 * @category Control Flow
 */
export function match<T, K extends keyof T>(
  source$: Readable<T>,
  key: T[K] extends string | number ? K : never,
  cases: {
    [P in T[K] & (string | number)]?: (h: H, value$: Readable<Extract<T, Record<K, P>>>) => BranchResult;
  },
): View<DocumentFragment>;
/**
 * Renders one of several branches selected by `keyFn`, updating same-key changes in place without rebuilding DOM.
 *
 * @category Control Flow
 */
export function match<T, K extends string | number>(
  source$: Readable<T>,
  keyFn: (value: T) => K,
  cases: Partial<Record<K, (h: H, value$: Readable<T>) => BranchResult>>,
): View<DocumentFragment>;
export function match(source$: Readable<any>, keyOrCases: any, maybeCases?: any): View<DocumentFragment> {
  return mountSwitch(
    __DEV__ ? "match" : "",
    source$,
    maybeCases ?? keyOrCases,
    maybeCases === undefined ? undefined : typeof keyOrCases === "function" ? keyOrCases : (val) => val[keyOrCases],
  );
}

/**
 * Renders a keyed reactive list from a `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`,
 * returning a self-owning {@link View} wrapping a native `DocumentFragment`.
 *
 * Each unique key renders once with `(h, item$, index$)`, where `h` is bound to a per-key `Scope`.
 * Untouched DOM nodes stay in place to preserve focus, scroll position, and transitions.
 * Composes directly into `h(...)`, other control-flow callbacks, or {@link mount}.
 *
 * @param source$ - Reactive array or `@embra/reactivity` `ReadonlyReactiveList`.
 * @param keyFn - Extracts a stable unique key (`string | number`) for each item.
 * @param render - Row renderer receiving `(h, item$, index$)`.
 * @returns A self-owning {@link View} wrapping the list's `DocumentFragment`.
 *
 * @category Control Flow
 */
export function each<T, K extends string | number>(
  source$: Readable<readonly T[]> | ReadonlyReactiveList<T>,
  keyFn: (item: T) => K,
  render: (h: H, item$: Readable<T>, index$: Readable<number>) => BranchResult,
): View<DocumentFragment> {
  const frag = document.createDocumentFragment();
  const anchor = document.createComment(__DEV__ ? "each" : "");
  frag.append(anchor);

  const entries = scopeMap<K>();
  let gen = 0;
  let stop: Cleanup;

  try {
    stop = (isReadable(source$) ? source$ : source$.$).subscribe((raw: any) => {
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
          const childH = createH(sub);
          const item_ = sub.use(writable(item));
          const index_ = sub.use(writable(i));
          entry = entries.adopt(key, { item_, index_, nodes_: EMPTY_NODES, gen_: run }, sub.dispose);
          const res = __DEV__
            ? dev_runInBranchScope(sub, () => render(childH, item_, index_))
            : render(childH, item_, index_);
          entry.nodes_ = mountBranchNodes(res, sub);
          __DEV__ && dev_sealSetupScope(sub);
        }
        nextEntries.push(entry);
      }

      if (entries.size > nextEntries.length) {
        for (const key of entries.keys()) {
          if ((entries.get(key) as KeyedEntry<T>).gen_ !== run) {
            entries.flush(key);
          }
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
    });
  } catch (err) {
    entries.dispose();
    throw err;
  }

  return {
    el: frag,
    dispose() {
      stop();
      anchor.remove();
      entries.dispose();
    },
  };
}
