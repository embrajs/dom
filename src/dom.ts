import type { Scope } from "@embra/disposable";
import { isReadable, type Readable } from "@embra/reactivity";
import { bindInto, runRef } from "./bind";
import { attachControlFlow } from "./control-flow";
import type { BindSpec, Children, Dom, ElementOf } from "./types";
import { assertNotOuterScope, isView } from "./utils";

const SELECTOR_RE = /^([a-zA-Z][a-zA-Z0-9-]*)?(?:#([a-zA-Z0-9_-]+))?((?:\.[a-zA-Z0-9_-]+)*)$/;

function isSpec<T extends Element>(value: BindSpec<T> | Children | undefined): value is BindSpec<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Node) &&
    !isReadable(value) &&
    !isView(value)
  );
}

function appendChildren(parent: Element, child: Children | undefined, s: Scope): void {
  if (child == null || child === false) {
    return;
  }
  if (Array.isArray(child)) {
    for (const item of child) {
      appendChildren(parent, item, s);
    }
    return;
  }
  if (typeof child !== "object" || child instanceof Node) {
    parent.append(child as Node | string);
    return;
  }
  if (isView(child)) {
    __DEV__ && assertNotOuterScope(s);
    parent.append(s.use(child).el);
    return;
  }
  __DEV__ && assertNotOuterScope(s);
  const textNode = document.createTextNode("");
  parent.append(textNode);
  s.use(
    (child as Readable<string | number | null | undefined>).subscribe((v) => {
      textNode.data = `${v ?? ""}`;
    }),
  );
}

/**
 * Creates a lightweight DOM builder `h` bound to `scope`.
 *
 * Every call to `h(selector, spec?, children?)` returns a real native `HTMLElement` (zero wrapper
 * objects), and `h.when`, `h.match`, and `h.each` return native `DocumentFragment`s. All reactive
 * subscriptions, event listeners, adopted child {@link View}s, and dynamic regions are registered
 * directly on `scope` (or child branch scopes) and cleaned up deterministically on disposal.
 *
 * Components remain self-owning: each component creates its own `scope()` + `dom(s)` internally
 * and returns `{ el: root, dispose: s.dispose }` without accepting a parent `scope`.
 *
 * @param scope - The `@embra/disposable` `Scope` (e.g. `scope()` or `scopeSet()`) owning created bindings.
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
 *   const root = h("div.counter", [
 *     h("span", ["Count: ", count$]),
 *     h(
 *       "button",
 *       {
 *         props: { disabled: derived(count$, (n) => n >= 10) },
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
export function dom(scope: Scope): Dom {
  function h<S extends string>(
    selector: S,
    specOrChildren?: BindSpec<ElementOf<S>> | Children,
    maybeChildren?: Children,
  ): ElementOf<S> {
    if (__DEV__ && (!selector || !SELECTOR_RE.test(selector))) {
      throw new Error(`Invalid selector: "${selector}"`);
    }
    const [head, ...classes] = selector.split(".");
    const [tag, id] = head.split("#");
    const el = document.createElement(tag || "div") as ElementOf<S>;
    if (id) {
      el.id = id;
    }
    if (classes.length) {
      el.className = classes.join(" ");
    }

    if (isSpec(specOrChildren)) {
      bindInto(el, specOrChildren, scope);
      appendChildren(el, maybeChildren, scope);
      runRef(el, specOrChildren.ref, scope);
    } else {
      appendChildren(el, specOrChildren, scope);
    }

    return el;
  }

  const builder = h as Dom;
  (builder as { scope: Scope }).scope = scope;
  attachControlFlow(builder, scope, dom);
  return builder;
}
