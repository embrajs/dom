---

name: embra-dom
description: Build native-first reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using el, svg, bindText, bindProp, bindAttr, bindStyle, bindClassToggle, bindValue, bindChecked, cls, viewScope, view, when, match, each, mount, isView, listen, trackFocus, trackSize, trackPointerDrag, and trackDragOver.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no standalone `h`, `createH` or `ref`, no `() => T` reactive binding thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components, no `innerHTML` / `outerHTML`.

## 1. Export Overview (4 Modules, 22 Value Exports)

| Module                   | Exports                                                                                        | Runtime Peer Deps (Prod)                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Elements**             | `el`, `svg`                                                                                    | None                                                                               |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                               |
| **Views & Control Flow** | `isView`, `mount`, `cls`, `view`, `viewScope`, `when`, `match`, `each`                         | None for `isView`, disposable for `mount`, reactivity for `cls`, both for the rest |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                       | None                                                                               |

## 2. Static Elements (`el` / `svg`)

`el` and `svg` construct native DOM nodes with zero `Scope`, zero reactivity, and zero `innerHTML`:

- **`el(tag, props?, ...children)`**: returns the exact `HTMLElementTagNameMap[T]` subtype (or `HTMLElement` for hyphenated custom elements).
  - Accepts static `className`, `style` (explicit CSS strings & `--custom-properties`), `attrs` (`setAttribute` / `removeAttribute`), and any writable DOM property of `T` (excluding unsafe sinks like `innerHTML`, inline `on*`, and `aria*`).
  - Applies regular `props` (excluding `value`/`checked`) -> appends children (`null | undefined | false` skipped; `0` preserved; arrays, `View`, and `Readable` rejected) -> applies deferred `value` and `checked` so `<select value>`, `<select multiple>`, `{ checked: true, type: "checkbox" }`, and `<input type="range" value max>` work regardless of key order.
- **`svg(tag, attrs?, ...children)`**: creates a native `SVGElement` in the SVG namespace. Every key in `attrs` goes straight to `setAttribute` / `removeAttribute` (`class` for classes, CSS string for static `style`; use `bindStyle` for typed styles).

```ts
import { el, svg } from "@embra/dom";

const icon = svg("svg", { viewBox: "0 0 24 24", class: "icon" }, svg("path", { d: "M4 12h16" }));
const card = el("section", { className: "card", attrs: { "data-id": 1 } }, icon, el("h2", "Title"), false && el("p"));
```

## 3. Fine-Grained Bindings (All `bind*`, `fn(nativeTarget, ...) => Disposer`)

Every binding operates directly on an existing native DOM node (pure JS `el()`, SSR / Astro / `<template>` HTML, or Shadow DOM) and returns a `Disposer`. **Disposing only unsubscribes and removes listeners—it never reverts the current DOM value.**

- **`bindText(node, value$)`**: binds `node.textContent` (`Element` or `Text`; `null`/`undefined` -> `""`, numbers stringify). Reads once at setup to skip matching SSR writes. In dev, throws if `Element` has multiple or non-text children (bind a dedicated `document.createTextNode("")` inside mixed containers).
- **`bindProp(el, key, value$)`**: binds any writable DOM property (`disabled`, `hidden`, `open`, `tabIndex`, `indeterminate`, etc.) with `el[key] !== v` guard. **Use `bindProp` for one-way / read-only `Readable` form values (`bindProp(input, "value", ro$)`), `<option>` (`value` / `selected`), and `<input type="radio">` groups (`checked`).** Prefer `bindAttr` for relative URL attributes (`a.href`, `img.src`, `iframe.src`).
- **`bindAttr(el, name, value$)`**: binds HTML or SVG attributes (`false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify). Use `bindAttr(progress, "value", percent$)` for `<progress>`: `0` sets 0% and `null` removes the attribute for indeterminate progress. Reads `getAttribute` once at setup to skip matching SSR writes. In dev, rejects booleans on `aria-*` attributes (pass `"true"` / `"false"`).
- **`bindStyle(el, prop, value$)`**: binds one camelCase CSS property or `--custom-property` on `HTMLElement | SVGElement` (CSS strings only; `null`/`undefined`/`""` clears the property).
- **`bindClassToggle(el, token, active$)`**: toggles one token (zero-alloc fast path) or whitespace-separated Tailwind utility group (pre-split once at setup) on `el.classList` (HTML & SVG). Non-overlapping token contract applies.
- **`bindValue(el, value$)`**: **strictly `Writable<string, string>`** two-way controlled binding on `<input>`, `<textarea>`, or `<select>` (`{ sync: true }`, caret preservation, IME `compositionstart`/`compositionend` on text controls, `"change"` on `<select>`, immediate `withSetter` snap-back). For read-only `Readable<string>` form inputs, use `bindProp(el, "value", ro$)`.
- **`bindChecked(el, checked$)`**: **strictly `Writable<boolean, boolean>`** two-way controlled binding on checkbox `<input>` (`{ sync: true }` + `withSetter` snap-back). For read-only `Readable<boolean>` or `<input type="radio">` groups, use `bindProp(el, "checked", ro$)`.

## 4. Views, Scoped HTML, Control Flow & Mounting (`view` / `viewScope` / `cls` / `when` / `match` / `each` / `mount` / `isView`)

- **`view((s) => root, options?)`**: builds a self-owning `View<T>` (`{ el, dispose }`) backed by a `ViewScope` (`s`, which extends `@embra/disposable` `Scope` and hides `dispose()`/`flush()` at compile time). If `fn` throws, already-registered resources on `s` are disposed automatically.
- **`viewScope(options?)`**: creates an independently owned `OwnedScope<ViewScope>` for stateful `class` widgets that want `s.h` / `s.getH()` while exposing methods; the owner must dispose it on construction failure and teardown.
- **Scoped HTML & child adoption (`s.h` / `s.getH()`)**:
  - `s.h(tag, props?, ...children)` builds a native HTML element whose bindings and listeners belong to `s`. Use `const h = s.getH()` for a local alias in nested trees; never destructure `s.h` (loses `this`).
  - Pass constants or signals to writable properties, `className`, individual `attrs` and `style` entries, and text children. Nested arrays flatten recursively at creation time (subsequent array mutations do not update the DOM).
  - `on` takes fixed event handlers. Use `setup(node, s)` for listener options, two-way bindings, or custom behaviors—it runs synchronously after children, `value`, and `checked`, ignores its return value, and must register resources with `s.use`.
  - `value` and `checked` are strictly one-way even for `Writable` signals; use `setup: (node, s) => s.use(bindValue(node, query$))` or `bindChecked` for two-way editing.
  - `s.h(child)` adopts a child `View` (`Child()`, `when(...)`, `match(...)`, `each(...)`, `new Widget()`) onto `s` and returns its native `child.el` inline (accepts `null | undefined | false` -> `null`). Adopting each child immediately protects earlier siblings if a later child throws.
  - Use `s.use(resource)` / `s.useAll([...])` for `Disposer`s or stateful `class` widgets when you need method access (`const box = s.use(new SearchBox())`, then insert `box.el`).
  - For a group of nodes or behaviors sharing the current lifetime, call a local helper during setup that registers on the current `s` and returns a native node. Inside a branch or row, always use that callback's own scope.
- **`cls(...inputs)`**: combines strings, nested arrays, and boolean switch maps into a static `string` (when all inputs are static), a guaranteed `Readable<string>` (when a signal is statically guaranteed), or `string | Readable<string>` (`computed` lazy signal). Whole-class writes replace every token; use `bindClassToggle` for disjoint state classes on an existing element.
- **`when(source$, (s, value$) => ..., fallback?)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present); pushes updates into narrowed `value$` without rebuilding DOM. Always tears down the old branch before constructing the new branch.
- **`match(source$, (s, value) => ...)`**: renders a snapshot of any value, including `null` and `undefined`. SameValueZero changes rebuild the branch.
- **`match(source$, key, cases)`**: updates the narrowed branch signal in place while the discriminant stays the same under SameValueZero. Nullish sources and missing cases clear the branch.
- **`each(source$, keyFn, (s, item$, index$) => ...)`**: accepts any `Readable<Iterable<T>>`—pass arrays directly, and pass **`collection.$`** for `ReactiveList`, `ReactiveSet`, and `ReactiveMap`. Reuses per-key DOM and row scopes; uses native `parent.moveBefore` on connected same-parent reorders when supported. Wrap a control-flow `View` or its `DynamicFragment` in a stable row root such as `row.h("li", row.h(when(...)))`. If rendering fails, new rows are disposed while existing rows retain updates already delivered.
- **`mount(host, target)`**: mounts a `View`, `Node`, or falsy target into `Element | ShadowRoot | DocumentFragment | Comment` and returns an idempotent `ManagedDisposer` (supports `using`, portals `s.use(mount(document.body, Dialog()))`, and React `useEffect(() => mount(ref.current!, App()), [])`). Control-flow `View`s clean up dynamically without pinning initial nodes.
- **`isView(value)`**: runtime type guard for `View<Node>`.

```ts
import { derived, writable } from "@embra/reactivity";
import { bindValue, each, match, view, when } from "@embra/dom";

type State = { status: "loading" } | { status: "ready"; title: string };

export function App() {
  return view((s) => {
    const h = s.getH();
    const query$ = s.use(writable(""));
    const tab$ = s.use(writable<"list" | "search">("list"));
    const items$ = s.use(writable([{ id: 1, title: "Write tests" }]));
    const state$ = s.use(writable<State>({ status: "loading" }));

    return h(
      "main",
      h("button", { on: { click: () => tab$.set("search") } }, "Search"),
      h(
        match(tab$, (branch, tab) => {
          if (tab === "search") {
            return branch.h("input", {
              type: "search",
              setup: (node, owner) => owner.use(bindValue(node, query$)),
            });
          }
          return branch.h(
            "ul",
            branch.h(
              each(
                items$,
                (item) => item.id,
                (row, item$) => row.h("li", row.use(derived(item$, (item) => item.title))),
              ),
            ),
          );
        }),
      ),
      h(
        match(state$, "status", {
          loading: (branch) => branch.h("p", "Loading…"),
          ready: (branch, data$) => branch.h("h2", branch.use(derived(data$, (data) => data.title))),
        }),
      ),
      h(when(s.use(derived(query$, (q) => q || null)), (branch, q$) => branch.h("p", "Query: ", q$))),
    );
  });
}
```

## 5. Events & Native Observers (`listen` / `track*`)

All return a `Disposer` and have zero peer runtime dependencies:

- **`listen(target, type, fn, opts?)`**: typed `addEventListener` / `removeEventListener` cleanup for `Window`, `Document`, `HTMLElement`, `SVGElement`, `MediaQueryList`, `AbortSignal`, `VisualViewport`, `ShadowRoot`, `WebSocket`, and `EventSource`. Other `EventTarget` instances and custom event names use the generic listener signature.
- **`trackFocus(el, onChange)`**: flicker-free subtree focus tracking (including Shadow DOM).
- **`trackSize(el, onResize, opts?)`**: shared per-`box` `ResizeObserver` forwarding native `ResizeObserverEntry`. Disposal cancels pending callbacks in the current delivery.
- **`trackPointerDrag(el, { onStart?, onMove, onEnd? })`**: element-scoped pointer drag tracking with `setPointerCapture` (`window` fallback), `pointerId`/`buttons` checks, and automatic teardown.
- **`trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`**: nested-safe HTML5 drag-and-drop enter/leave depth counter.

## 6. SSR / Progressive Enhancement & Web Components

```ts
// SSR / Astro / <template>: bind directly to existing HTML without rebuilding DOM
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen } from "@embra/dom";

const btn = document.querySelector<HTMLButtonElement>("#counter")!;
const count$ = writable(Number(btn.textContent));
const stop = scope([
  bindText(btn, count$),
  bindClassToggle(
    btn,
    "is-high",
    derived(count$, (n) => n > 10),
  ),
  listen(btn, "click", () => count$.update((n) => n + 1)),
]);

// Web Component: build static Shadow DOM once in constructor, bind/flush on connect/disconnect
import { scopeOne } from "@embra/disposable";
import { el } from "@embra/dom";

class MyCounter extends HTMLElement {
  readonly #conn = scopeOne();
  readonly #label: HTMLSpanElement;

  constructor() {
    super();
    this.#label = el("span");
    this.attachShadow({ mode: "open" }).append(el("div", this.#label));
  }

  connectedCallback() {
    this.#conn.use(scope([bindText(this.#label, count$)]));
  }

  disconnectedCallback() {
    this.#conn.flush();
  }
}
```

## 7. Testing & Dev-Only Guards

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after writes, wrap runs in `trackLeaks()`, and inspect hierarchy with `formatTree(rootScope)` from `@embra/disposable/debug`.
- **Dev-only guards (pruned to 0 B in production)**:
  - `el()` / `svg()` reject arrays, raw `View`s, `Readable`s (in props or any child slot), and disallowed keys (`class`/`on`/`ref`/`setup`).
  - `s.h()` rejects `"class"`, `"ref"`, reactive handlers in `on`, async/thenable `setup` callbacks, uninvoked component functions, raw `View` children, and unowned dynamic fragments.
  - `bindText()` (and single-text `s.h` after `setup`) rejects non-text signal values and `Element`s with multiple or non-text children; `el()` attrs, `svg()`, and `bindAttr()` reject booleans on `aria-*`; `bindClassToggle()` rejects empty tokens.
  - `ViewScope` throws when registering on an outer `s` inside a nested `view`/`when`/`match`/`each`, when mutating `s` after setup returns (create `scopeOne()`/`scopeSet()`/`scopeMap()` during setup for dynamic post-mount resources), or when passing a component function to `s.h()` or inserting an unowned dynamic fragment.
  - `each()` rejects duplicate keys, non-`Readable` collections (reminding to pass `collection.$`), and top-level control-flow `View`s as row roots.
  - `mount()` and branch renderers reject detached `Comment` anchors, raw control-flow `DocumentFragment`s without their `View`, and manually mixed `DocumentFragment`s containing control-flow anchors.
