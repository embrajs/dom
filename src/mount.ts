import { type Disposer, dispose, toDisposable } from "@embra/disposable";
import type { MountHost, MountTarget } from "./types";
import { isView, NOOP, removeNodes, toNodes } from "./utils";

/**
 * Mounts a native `Node` (`HTMLElement`, `DocumentFragment`, `Text`, etc.) or {@link View}
 * into `host` (`Element`, `DocumentFragment`, or a `Comment` anchor) and returns an idempotent
 * `Disposer` that removes the mounted DOM node(s) and disposes the `View` (if applicable).
 *
 * Works standalone (`const unmount = mount(document.body, App())`), inside `@embra/disposable`
 * (`s.use(mount(host, child))`), or directly as a React `useEffect` callback
 * (`useEffect(() => mount(ref.current!, App()), [])`).
 *
 * @param host - Target container (`Element` / `DocumentFragment`) or `Comment` anchor (inserts before anchor).
 * @param target - A native `Node`, a {@link View}, or `null` / `undefined` / `false` (no-op).
 * @returns An idempotent `Disposer` that unmounts the DOM and disposes `target` if it is a {@link View}.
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
 *   const root = h("div.counter", [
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
export function mount(host: MountHost, target: MountTarget): Disposer {
  if (!target) {
    return NOOP;
  }

  const view = isView(target) ? target : null;
  const nodes = toNodes(view ? view.el : (target as Node));

  if (nodes.length) {
    host instanceof Comment ? host.before(...nodes) : host.append(...nodes);
  }

  return toDisposable(() => {
    removeNodes(nodes);
    dispose(view);
  });
}
