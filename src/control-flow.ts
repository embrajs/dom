import { type Scope, scope, scopeMap, scopeOne } from "@embra/disposable";
import {
  batch,
  isReadable,
  type Owned,
  type Readable,
  type ReadonlyReactiveList,
  type Writable,
  writable,
} from "@embra/reactivity";
import type { BranchResult, Dom } from "./types";
import { assertNotOuterScope, mountBranchNodes, runWithBlockedOuterScope } from "./utils";

type CreateDom = (s: Scope) => Dom;

interface KeyedEntry<T> {
  item_: Owned<Writable<T>>;
  index_: Owned<Writable<number>>;
  nodes_: ChildNode[];
  dispose: () => void;
}

const NO_KEY = {};

function createAnchor(parentScope: Scope, label: string): [DocumentFragment, Comment] {
  __DEV__ && assertNotOuterScope(parentScope);
  const frag = document.createDocumentFragment();
  const anchor = document.createComment(label);
  frag.append(anchor);
  parentScope.use(() => anchor.remove());
  return [frag, anchor];
}

/** @internal */
export function attachControlFlow(builder: Dom, parentScope: Scope, createDom: CreateDom): void {
  function mountSwitch(
    label: string,
    source$: Readable<any>,
    getKey: (val: any) => any,
    getHandler: (key: any) => ((...args: any[]) => BranchResult) | undefined,
    isStateful: (key: any) => boolean,
  ): DocumentFragment {
    const [frag, anchor] = createAnchor(parentScope, label);
    const branchSlot = parentScope.use(scopeOne<Scope>());
    let activeKey: any = NO_KEY;
    let inner$: Owned<Writable<any>> | null = null;

    parentScope.use(
      source$.subscribe((val) => {
        const key = getKey(val);
        if (key === activeKey) {
          inner$?.set(val);
          return;
        }
        activeKey = key;

        const handler = getHandler(key);
        if (handler) {
          const sub = branchSlot.use(scope());
          const childH = createDom(sub);
          inner$ = isStateful(key) ? sub.use(writable(val)) : null;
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

  builder.when = (source$, render, fallback) =>
    mountSwitch(
      __DEV__ ? "when" : "",
      source$,
      (val) => val != null && val !== false,
      (present) => (present ? render : fallback),
      (present) => present,
    );

  builder.match = ((source$: Readable<any>, keyOrCases: any, maybeCases?: any) => {
    const isDirect = maybeCases === undefined;
    const cases = isDirect ? keyOrCases : maybeCases;
    return mountSwitch(
      __DEV__ ? "match" : "",
      source$,
      isDirect ? (val) => val : typeof keyOrCases === "function" ? keyOrCases : (val) => val[keyOrCases],
      (key) => cases[key],
      () => !isDirect,
    );
  }) as Dom["match"];

  builder.each = function each<T, K extends string | number>(
    source$: Readable<readonly T[]> | ReadonlyReactiveList<T>,
    keyFn: (item: T) => K,
    render: (item$: Readable<T>, h: Dom, index$: Readable<number>) => BranchResult,
  ): DocumentFragment {
    const [frag, anchor] = createAnchor(parentScope, __DEV__ ? "each" : "");
    const entries = parentScope.use(scopeMap<K>());
    const isPlainReadable = isReadable(source$);
    const list$: Readable<any> = isPlainReadable ? source$ : source$.$;

    parentScope.use(
      list$.subscribe((raw) => {
        const items: readonly T[] = isPlainReadable ? raw : (raw as ReadonlyReactiveList<T>).array;
        const nextEntries: KeyedEntry<T>[] = [];
        const nextKeys = new Set<K>();

        batch(() => {
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const key = keyFn(item);
            if (__DEV__ && nextKeys.has(key)) {
              throw new Error(`Duplicate key in each: ${String(key)}`);
            }
            nextKeys.add(key);

            let entry = entries.get(key) as KeyedEntry<T> | undefined;
            if (entry) {
              entry.item_.set(item);
              entry.index_.set(i);
            } else {
              const sub = scope();
              const item_ = sub.use(writable(item));
              const index_ = sub.use(writable(i));
              entry = entries.use(key, { item_, index_, nodes_: [], dispose: sub.dispose });
              const res = __DEV__
                ? runWithBlockedOuterScope(parentScope, () => render(item_, createDom(sub), index_))
                : render(item_, createDom(sub), index_);
              entry.nodes_ = mountBranchNodes(res, sub);
            }
            nextEntries.push(entry);
          }

          for (const key of entries.keys()) {
            if (!nextKeys.has(key)) {
              entries.flush(key);
            }
          }
        });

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
}
