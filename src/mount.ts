import { dispose, type ManagedDisposer, toDisposable } from "@embra/disposable";
import type { MountHost, MountTarget } from "./types";
import { isView, toNodes } from "./utils";

/**
 * Mounts a native `Node` (`HTMLElement`, `DocumentFragment`, `Text`, etc.) or {@link View}
 * into `host` (`Element`, `DocumentFragment`, or a `Comment` anchor) and returns an idempotent
 * `ManagedDisposer` (supporting `using`, `.dispose()`, and auto-detachment from parent scopes)
 * that removes the mounted DOM node(s) and disposes the `View` (if applicable).
 *
 * Works standalone (`const unmount = mount(document.body, App())`), with `using`
 * (`using _ = mount(document.body, Dialog())`), inside `@embra/disposable`
 * (`s.use(mount(host, child))`), or directly as a React `useEffect` callback
 * (`useEffect(() => mount(ref.current!, App()), [])`).
 *
 * @param host - Target container (`Element` / `DocumentFragment`) or `Comment` anchor (inserts before anchor).
 * @param target - A native `Node`, a {@link View}, or `null` / `undefined` / `false` (no-op).
 * @returns An idempotent `ManagedDisposer` that unmounts the DOM and disposes `target` if it is a {@link View}.
 *
 * @example
 * ```ts
 * import { scope } from "@embra/disposable";
 * import { writable } from "@embra/reactivity";
 * import { dom, mount, type View } from "@embra/dom";
 *
 * function Counter(): View<HTMLDivElement> {
 *   const s = scope();
 *   const h = dom(s);
 *   const count$ = writable(0);
 *   const root = h("div", { class: "counter" }, [
 *     h("span", ["Count: ", count$]),
 *     h("button", { on: { click: () => count$.update((n) => n + 1) } }, "+1"),
 *   ]);
 *   return { el: root, dispose: s.dispose };
 * }
 *
 * const unmount = mount(document.body, Counter());
 * unmount();
 * ```
 *
 * @category Core
 */
export function mount(host: MountHost, target: MountTarget): ManagedDisposer {
  if (!target) {
    return toDisposable(() => {});
  }

  const view = isView(target) ? target : null;
  const nodes = toNodes(view ? view.el : (target as Node));

  if (nodes.length) {
    if (host.nodeType === 8 /* COMMENT_NODE */) {
      (host as Comment).before(...nodes);
    } else {
      (host as ParentNode).append(...nodes);
    }
  }

  return toDisposable(() => {
    for (const node of nodes) {
      node.remove();
    }
    dispose(view);
  });
}
