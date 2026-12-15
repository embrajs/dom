import { type Disposer, type ScopeOptions, scope, scopeMap, scopeOne } from "@embra/disposable";
import { isReadable, type Owned, type Readable, type Writable, writable } from "@embra/reactivity";
import { dev_assertFragmentOwner, dev_state, isView, removeNodes, toNodes } from "./shared";
import type { BranchResult, DynamicFragment, Present, RowResult, View, ViewScope } from "./types";
import { dev_hasDynamicAnchor, dev_runInBranchScope, dev_sealSetupScope, type OwnedViewScope, viewScope } from "./view";

interface KeyedEntry<T> {
  item_: Owned<Writable<T>>;
  index_: Owned<Writable<number>>;
  nodes_: ChildNode[];
  gen_: number;
  dispose: Disposer;
}

const EMPTY = {};
const EMPTY_NODES: ChildNode[] = [];
const isPresent = (val: any) => val != null && val !== false;

const dev_whenOpt: ScopeOptions = { name: "when" };
const dev_matchOpt: ScopeOptions = { name: "match" };
const dev_eachOpt: ScopeOptions = { name: "each" };
const dev_branchOpt: ScopeOptions = { name: "branch" };
const dev_rowOpt: ScopeOptions = { name: "row" };

function dev_assertEachRoot(result: BranchResult): void {
  if (result) {
    const isV = isView(result);
    const target = isV ? result.el : result;
    if (dev_state.dev_dynamicFrags.has(target)) {
      if (isV) {
        result.dispose();
      }
      throw new Error(
        "each() row renderer cannot return a control-flow View (when/match/each) as its top-level root. Wrap it inside a static root Element (e.g. s.h('li', s.h(...))).",
      );
    }
  }
}

function mountBranchNodes(result: BranchResult, sub: OwnedViewScope): ChildNode[] {
  if (!result) {
    return EMPTY_NODES;
  }
  const isV = isView(result);
  const target = isV ? sub.use(result).el : result;
  if (__DEV__) {
    dev_assertFragmentOwner(target, sub);
  }
  if (target.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */ && (isV || target === sub.frag_)) {
    return [target as unknown as ChildNode];
  }
  if (__DEV__ && target.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */ && dev_hasDynamicAnchor(target)) {
    throw new Error(
      "Branch renderer cannot return a DocumentFragment containing a control-flow anchor mixed with other nodes. Wrap them in a static root Element.",
    );
  }
  const nodes = toNodes(target);
  if (nodes.length) {
    sub.adopt(nodes, removeNodes);
  }
  return nodes;
}

function mountSwitch(
  source$: Readable<any>,
  cases: Record<any, ((...args: any[]) => BranchResult) | undefined> | ((s: ViewScope, value: any) => BranchResult),
  getKey?: (val: any) => any,
  devOpt?: ScopeOptions,
): View<DynamicFragment> {
  const frag = document.createDocumentFragment() as DynamicFragment;
  const anchor = document.createComment(__DEV__ ? (devOpt?.name as string) : "");
  frag.append(anchor);
  if (__DEV__) {
    dev_state.dev_dynamicFrags.add(frag);
    dev_state.dev_dynamicAnchors.add(anchor);
  }

  const owner = __DEV__ ? scope(devOpt) : scope();
  const branchSlot = owner.use(scopeOne<OwnedViewScope>());
  owner.use(() => anchor.remove());

  let activeKey: any = EMPTY;
  let inner$: Owned<Writable<any>> | null = null;

  try {
    owner.use(
      source$.subscribe((val) => {
        const key = getKey ? getKey(val) : val;
        // SameValueZero treats both signs of zero and consecutive NaNs as equal.
        if (key === activeKey || Object.is(key, activeKey)) {
          inner$?.set(val);
          return;
        }

        inner$ = null;
        activeKey = EMPTY;
        branchSlot.flush();

        const handler =
          typeof cases === "function" ? cases : key != null && Object.hasOwn(cases, key) ? cases[key] : undefined;
        if (handler) {
          const sub = __DEV__ ? viewScope(dev_branchOpt) : viewScope();
          try {
            const nextInner = getKey && key !== false ? sub.use(writable(val)) : null;
            const arg = getKey ? nextInner : val;
            const res = __DEV__ ? dev_runInBranchScope(sub, () => handler(sub, arg)) : handler(sub, arg);
            const nodes = mountBranchNodes(res, sub);
            if (__DEV__) {
              dev_sealSetupScope(sub);
            }
            if (nodes.length) {
              anchor.before(...nodes);
            }
            branchSlot.use(sub);
            inner$ = nextInner;
            activeKey = key;
          } catch (err) {
            sub.dispose();
            throw err;
          }
        } else {
          activeKey = key;
        }
      }),
    );
  } catch (err) {
    owner.dispose();
    throw err;
  }

  return { el: frag, dispose: owner.dispose };
}

/**
 * Renders a dynamic DOM branch while `source$` is present (anything except `null`, `undefined`,
 * or `false`; `0` and `""` count as present) and returns a self-owning {@link View} wrapping a
 * native `DocumentFragment`.
 *
 * Subsequent updates while present update `value$` in place without rebuilding DOM. Consume inline
 * inside a parent view via `s.h(when(...))` or mount directly via {@link mount}.
 *
 * @param source$ - Reactive source controlling presence and branch payload.
 * @param render - Branch renderer receiving `(s, value$)` when `source$` is present.
 * @param fallback - Optional fallback renderer receiving `(s)` while `source$` is absent.
 * @returns A self-owning {@link View} wrapping the branch's `DocumentFragment`.
 *
 * @category Views & Control Flow
 */
export function when<T>(
  source$: Readable<T>,
  render: (s: ViewScope, value$: Readable<Present<T>>) => BranchResult,
  fallback?: (s: ViewScope) => BranchResult,
): View<DynamicFragment> {
  const cases = { true: render, false: fallback };
  return __DEV__ ? mountSwitch(source$, cases, isPresent, dev_whenOpt) : mountSwitch(source$, cases, isPresent);
}

type MatchKey<P extends string | number, V> = P extends V
  ? P
  : `${P}` extends `${infer N extends number}`
    ? N extends V
      ? N
      : number
    : number;

/**
 * Render a snapshot of any value, including null and undefined. Recreate the branch
 * only when the value changes under SameValueZero. Use the field overload to keep
 * a branch alive across updates to objects with the same discriminant.
 * @category Views & Control Flow
 */
export function match<T>(source$: Readable<T>, render: (s: ViewScope, value: T) => BranchResult): View<DynamicFragment>;
/**
 * Renders one of several branches selected by a discriminant property name `key` on `source$`
 * (clears the branch when `source$` is `null` or `undefined`), automatically narrowing `value$`
 * per case and updating same-key changes in place without rebuilding DOM.
 *
 * @category Views & Control Flow
 */
export function match<T, K extends keyof NonNullable<T>>(
  source$: Readable<T>,
  key: NonNullable<T>[K] extends string | number ? K : never,
  cases: {
    [P in NonNullable<T>[K] & (string | number)]?: (
      s: ViewScope,
      // Object literal keys are contextually typed as strings; parse numeric literals back and fall back to number for NaN.
      value$: Readable<NonNullable<T> & Record<K, MatchKey<P, NonNullable<T>[K]>>>,
    ) => BranchResult;
  },
): View<DynamicFragment>;
export function match(source$: Readable<any>, keyOrCases: any, maybeCases?: any): View<DynamicFragment> {
  const cases = maybeCases ?? keyOrCases;
  const getKey = maybeCases === undefined ? undefined : (val: any) => (val == null ? val : val[keyOrCases]);
  return __DEV__ ? mountSwitch(source$, cases, getKey, dev_matchOpt) : mountSwitch(source$, cases, getKey);
}

/**
 * Renders a keyed reactive list from any `Readable<Iterable<T>>` (arrays, `ReactiveList.$`,
 * `ReactiveSet.$`, or `ReactiveMap.$`), returning a self-owning {@link View} wrapping a native
 * `DocumentFragment`.
 *
 * Each unique key renders once with `(s, item$, index$)`, where `s` is a per-key {@link ViewScope}.
 * Reordering connected sibling nodes uses native `parent.moveBefore` when available to preserve
 * focus, iframe, and Custom Element state, falling back to `cursor.before`.
 *
 * If iteration or rendering throws, new rows created during that update are disposed.
 * Existing rows retain their identity and any item or index updates already delivered.
 *
 * Note: For `ReactiveMap.$`, each iteration yields fresh `[key, value]` tuples; consider storing
 * entries in a `ReactiveList` if avoiding per-update tuple allocation matters on hot lists.
 *
 * @param source$ - Reactive `Iterable<T>` source (pass `collection.$` for reactive collections).
 * @param keyFn - Extracts a stable unique key (`string | number`) for each item.
 * @param render - Row renderer receiving `(s, item$, index$)` and returning a static root node or `View`.
 * @returns A self-owning {@link View} wrapping the list's `DocumentFragment`.
 *
 * @category Views & Control Flow
 */
export function each<T, K extends string | number>(
  source$: Readable<Iterable<T>>,
  keyFn: (item: T) => K,
  render: (s: ViewScope, item$: Readable<T>, index$: Readable<number>) => RowResult,
): View<DynamicFragment> {
  if (__DEV__ && !isReadable(source$)) {
    throw new TypeError(
      "each() expects a Readable<Iterable<T>>. For ReactiveList / ReactiveSet / ReactiveMap, pass `collection.$` instead of the collection itself.",
    );
  }

  const frag = document.createDocumentFragment() as DynamicFragment;
  const anchor = document.createComment(__DEV__ ? "each" : "");
  frag.append(anchor);
  if (__DEV__) {
    dev_state.dev_dynamicFrags.add(frag);
    dev_state.dev_dynamicAnchors.add(anchor);
  }

  const owner = __DEV__ ? scope(dev_eachOpt) : scope();
  const entries = owner.use(scopeMap<K>());
  owner.use(() => anchor.remove());
  let gen = 0;

  try {
    owner.use(
      source$.subscribe((items) => {
        const nextEntries: KeyedEntry<T>[] = [];
        const run = ++gen;
        // New keys append in insertion order. Defer removals until all rows render.
        let previousSize = entries.size;
        try {
          for (const item of items) {
            const i = nextEntries.length;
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
              const sub = __DEV__ ? viewScope(dev_rowOpt) : viewScope();
              try {
                const item_ = sub.use(writable(item));
                const index_ = sub.use(writable(i));
                const res = __DEV__
                  ? dev_runInBranchScope(sub, () => render(sub, item_, index_))
                  : render(sub, item_, index_);
                if (__DEV__) {
                  dev_assertEachRoot(res);
                }
                const nodes_ = mountBranchNodes(res, sub);
                if (__DEV__) {
                  dev_sealSetupScope(sub);
                }
                entry = entries.use(key, { item_, index_, nodes_, gen_: run, dispose: sub.dispose });
              } catch (err) {
                sub.dispose();
                throw err;
              }
            }
            nextEntries.push(entry);
          }
        } catch (err) {
          for (const key of entries.keys()) {
            if (previousSize-- <= 0) {
              entries.flush(key);
            }
          }
          throw err;
        }

        if (entries.size > nextEntries.length) {
          for (const key of entries.keys()) {
            if ((entries.get(key) as KeyedEntry<T>).gen_ !== run) {
              entries.flush(key);
            }
          }
        }

        const parent = anchor.parentNode as
          | (ParentNode & { moveBefore?: (node: Node, child: Node | null) => void })
          | null;
        const move = parent?.isConnected && typeof parent.moveBefore === "function";
        let cursor: ChildNode = anchor;
        for (let idx = nextEntries.length - 1; idx >= 0; idx--) {
          const nodes = nextEntries[idx].nodes_;
          for (let j = nodes.length - 1; j >= 0; j--) {
            const node = nodes[j];
            if (node.nextSibling !== cursor) {
              if (move && node.parentNode === parent) {
                (parent as { moveBefore: (node: Node, child: Node | null) => void }).moveBefore(node, cursor);
              } else {
                cursor.before(node);
              }
            }
            cursor = node;
          }
        }
      }),
    );
  } catch (err) {
    owner.dispose();
    throw err;
  }

  return { el: frag, dispose: owner.dispose };
}
