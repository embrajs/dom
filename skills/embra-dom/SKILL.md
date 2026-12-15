---

name: embra-dom
description: Build native-first reactive browser UIs on @embra/reactivity and @embra/disposable. Use when authoring components with view/viewScope/s.h/cls and when/match/each/mount, enhancing existing DOM (SSR, templates, Web Components, setup callbacks) with bind*/listen/track*, or creating static HTML/SVG nodes with el/svg.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no standalone `h`, `createH`, or `ref`, no `bindClass` (removed; use `cls()` or `bindClassToggle()`), no 2-arg object-map `match(val$, { a, b })` (use `match(val$, (s, val) => ...)` or 3-arg `match(state$, key, cases)`), no `() => T` reactive binding thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components, no `innerHTML` / `outerHTML`.

## 1. Mental Model & Decision Guide

Choose the right layer by where the DOM comes from:

| Scenario                        | Use                                                                                                                | Notes                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Reactive UI & components**    | `view`, `s.h`, `cls`, `when`, `match`, `each`, `mount` (`viewScope` for `class` widgets)                           | Build native HTML with inline reactive bindings/events and adopt child `View`s via `s.h(Child())`.                                                     |
| **Existing DOM or `s.h` setup** | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClassToggle`, `bindValue`, `bindChecked`, `listen`, `track*` | Enhance SSR / `<template>` / Shadow DOM / third-party DOM directly, or wire two-way forms & observers inside `setup(node, s)`. Zero peer runtime deps. |
| **Static HTML & SVG**           | `el`, `svg`                                                                                                        | Plain native HTML/SVG trees with zero reactivity, zero `Scope`, and zero peer runtime deps (SVG icons, Web Component `constructor()`).                 |

**Export Overview (4 Modules, 22 Value Exports):**

| Module                   | Exports                                                                                        | Runtime Peer Deps (Prod)                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Views & Control Flow** | `view`, `viewScope`, `cls`, `when`, `match`, `each`, `mount`, `isView`                         | None for `isView`, disposable for `mount`, reactivity for `cls`, both for the rest |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                               |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                       | None                                                                               |
| **Static Elements**      | `el`, `svg`                                                                                    | None                                                                               |

## 2. Views, Scoped HTML & Classes (`view` / `viewScope` / `s.h` / `cls`)

- **`view((s) => root, options?)`**: builds a self-owning `View<T>` (`{ el, dispose }`) backed by a `ViewScope` (`s`, which extends `@embra/disposable` `Scope` and hides `dispose()`/`flush()` at compile time). If `fn` throws, already-registered resources on `s` are disposed automatically.
- **`viewScope(options?)`**: creates an independently owned `OwnedScope<ViewScope>` for stateful `class` widgets that want `s.h` while exposing methods; the owner must dispose it on construction failure (`try/catch`) and teardown. If `el` is a `DocumentFragment` (other than one adopted from `when`/`match`/`each`), register removal of its inserted nodes on the scope so `dispose()` fulfills the `View<DocumentFragment>` cleanup contract.
- **Scoped HTML & child adoption (`s.h`)**:
  - `s.h(tag, props?, ...children)` builds a native HTML element whose bindings and listeners belong to `s`. Call `s.h` directly to preserve its `this` binding.
  - Pass pure `derived()` and `computed()` signals directly to bindings and control flow. They disconnect from upstream dependencies when their last observer leaves. Use `s.use` for owned state (`writable`) and subscriptions you create yourself.
  - Pass constants or signals to writable properties, `className`, individual `attrs` and `style` entries, and text children. A single `Readable` text child binds `node.textContent` directly (`bindText` fast path); mixed or array `Readable` children create dedicated `Text` nodes.
  - Nested child arrays flatten recursively at creation time (subsequent array mutations do not update the DOM); `null`/`undefined`/`false` are skipped, `0` and `""` are preserved.
  - Initialization order: regular props (excluding `value`/`checked`/`setup`), `attrs`, `style`, `on` -> children -> deferred `value` and `checked` -> synchronous `setup(node, s)`.
  - `on` takes fixed `HTMLElementEventMap` handlers. Use `setup(node, s)` for listener options, custom events, two-way forms, or `track*` observers—it runs synchronously, ignores its return value, and must register resources with `s.use`.
  - `value` and `checked` props are always **one-way**, even for `Writable` signals; use `setup: (node, s) => s.use(bindValue(node, query$))` or `bindChecked` for two-way editing.
  - `s.h(child)` adopts a child `View` (`Child()`, `when(...)`, `match(...)`, `each(...)`, `new Widget()`) onto `s` and returns its native `child.el` inline (accepts `null | undefined | false` -> `null`). Adopting each child immediately protects earlier siblings if a later child throws.
  - Use `s.use(widget)` when you need method access on a stateful `class` widget (`const box = s.use(new SearchBox())`, then insert `box.el`).
  - For a local helper sharing the current lifetime, pass `s` during setup and return a native node. Inside any branch/row callback, always use that callback's own scope.
- **`cls(...inputs)`**: combines strings, nested arrays, and boolean switch maps into a static `string` (when all inputs are static), a guaranteed `Readable<string>` (when a signal is statically guaranteed), or `string | Readable<string>` (lazy `computed`). Whole-class writes replace every token; use `bindClassToggle` for disjoint state classes on an existing element.

```ts
import { derived, writable, type Writable } from "@embra/reactivity";
import { bindValue, cls, type View, view, viewScope } from "@embra/dom";

// Idiomatic component with s.h, cls, and setup
function SearchField() {
  return view((s) => {
    const query$ = s.use(writable(""));
    const empty$ = derived(query$, (q) => q.length === 0);
    const input = s.h("input", {
      type: "search",
      className: cls("input", { empty: empty$ }),
      setup: (node, owner) => owner.use(bindValue(node, query$)),
    });
    return s.h(
      "div",
      input,
      s.h("button", { disabled: empty$, on: { click: () => (query$.set(""), input.focus()) } }, "Clear"),
    );
  });
}

// Stateful class widget with viewScope()
class SearchBox implements View<HTMLDivElement> {
  readonly #s = viewScope({ name: "SearchBox" });
  readonly #query$: Writable<string>;
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$?: Writable<string>) {
    try {
      this.#query$ = query$ ?? this.#s.use(writable(""));
      this.#input = this.#s.h("input", {
        type: "search",
        setup: (node, s) => s.use(bindValue(node, this.#query$)),
      });
      this.el = this.#s.h("div", { className: "search-box" }, this.#input);
    } catch (err) {
      this.dispose();
      throw err;
    }
  }

  focus() {
    this.#input.focus();
  }
}

// Common mistakes:
// ❌ const { h } = s; h("div");                       -> ✅ s.h("div");
// ❌ s.h("main", Header(), Editor());                   -> ✅ s.h("main", s.h(Header()), s.h(Editor()));
// ❌ s.h("input", { value: query$ }) // for two-way     -> ✅ s.h("input", { setup: (n, s) => s.use(bindValue(n, query$)) })
// ❌ view((s) => { const n = el("span"); s.use(bindText(n, v$)); return n; }) -> ✅ view((s) => s.h("span", v$))
```

## 3. Control Flow & Mounting (`when` / `match` / `each` / `mount` / `isView`)

All three control-flow functions return `View<DynamicFragment>`. When switching branches, `when` and `match` dispose the previous branch before building the next. `each` reuses rows by key and renders new rows before disposing removed ones.

| Primitive                                         | Rebuilds when                                                                     | Updates in place                                                    | Key constraints                                                                                    |
| ------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `when(source$, (s, val$) => ..., fallback?)`      | Present <-> absent (`null \| undefined \| false`; `0` and `""` stay present)      | `val$: Readable<Present<T>>`                                        | Always use branch `s`, never outer scope.                                                          |
| `match(source$, (s, val) => ...)`                 | `SameValueZero` change of `val` (including `null`/`undefined`)                    | None (receives snapshot `val`)                                      | Use native `switch` or dynamic components (`Page && s.h(Page())`).                                 |
| `match(source$, key, cases)`                      | `source$[key]` changes (`SameValueZero`) or source becomes nullish / missing case | Narrowed `data$` signal                                             | Preserves DOM/focus across same-discriminant updates.                                              |
| `each(source$, keyFn, (row, item$, idx$) => ...)` | Key added / removed                                                               | `item$` and `idx$` per key; uses `moveBefore` on connected reorders | Pass `collection.$` for `ReactiveList`/`Set`/`Map`. Wrap nested control flow in a stable row root. |

- **`each` rows**: A row can return a static `Node`, a `View` with a static root, or `null`, `undefined`, or `false` to render nothing. Wrap nested control flow in a stable element such as `row.h("li", row.h(when(...)))`. If iteration or rendering throws, `each` disposes newly created rows. Existing rows retain updates already delivered.
- **`mount(host, target)`**: mounts a `View`, `Node`, or falsy target into `Element | ShadowRoot | DocumentFragment | Comment` and returns an idempotent `ManagedDisposer` (supports `using`, portals `s.use(mount(document.body, Dialog()))`, and React `useEffect(() => mount(ref.current!, App()), [])`). A `Comment` anchor must have a parent node. Any `View<DocumentFragment>` owns its own DOM cleanup in `dispose()` without pinning initial nodes (`view()`, `when()`, `match()`, and `each()` fulfill this automatically; custom `View<DocumentFragment>` implementations must remove their inserted nodes in `dispose()`).
- **`isView(value)`**: runtime type guard for `View<Node>`.

```ts
import { derived, writable } from "@embra/reactivity";
import { bindValue, each, match, view, when } from "@embra/dom";

type State = { status: "loading" } | { status: "ready"; title: string };

export function App() {
  return view((s) => {
    const query$ = s.use(writable(""));
    const tab$ = s.use(writable<"list" | "search">("list"));
    const items$ = s.use(writable([{ id: 1, title: "Write tests" }]));
    const state$ = s.use(writable<State>({ status: "loading" }));

    return s.h(
      "main",
      s.h("button", { on: { click: () => tab$.set("search") } }, "Search"),
      s.h(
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
                (row, item$) =>
                  row.h(
                    "li",
                    derived(item$, (item) => item.title),
                  ),
              ),
            ),
          );
        }),
      ),
      s.h(
        match(state$, "status", {
          loading: (branch) => branch.h("p", "Loading…"),
          ready: (branch, data$) =>
            branch.h(
              "h2",
              derived(data$, (data) => data.title),
            ),
        }),
      ),
      s.h(
        when(
          derived(query$, (q) => q || null),
          (branch, q$) => branch.h("p", "Query: ", q$),
        ),
      ),
    );
  });
}

// Common mistakes:
// ❌ match(tab$, { list: ..., search: ... })          -> ✅ match(tab$, (branch, tab) => ...)
// ❌ each(items$, k, (row, x$) => row.h(when(...)))   -> ✅ each(items$, k, (row, x$) => row.h("li", row.h(when(...))))
// ❌ each(reactiveList, k, render)                    -> ✅ each(reactiveList.$, k, render)
// ❌ when(show$, (branch) => s.h("p", "leaks!"))      -> ✅ when(show$, (branch) => branch.h("p", "scoped"))
```

## 4. Enhancing Existing DOM (`bind*` / `listen` / `track*`)

Every primitive operates directly on an existing native DOM node (SSR / Astro / `<template>` / Shadow DOM / third-party DOM, or inside `s.h` `setup(node, s)`), returns a `Disposer`, and has **zero peer runtime dependencies** in production. **Disposing only unsubscribes and removes listeners—it never reverts the current DOM value.**

### Fine-Grained Bindings (`bind*`)

- **`bindText(node, value$)`**: binds `node.textContent` (`Element` or `Text`; `null`/`undefined` -> `""`, numbers stringify). Reads once at setup to skip matching SSR writes. In dev, throws if `Element` has multiple or non-text children (bind a dedicated `document.createTextNode("")` inside mixed containers).
- **`bindProp(el, key, value$)`**: binds any writable DOM property (`disabled`, `hidden`, `open`, `tabIndex`, `indeterminate`, etc.) with `el[key] !== v` guard. **Use `bindProp` for one-way / read-only `Readable` form values (`bindProp(input, "value", ro$)`), `<option>` (`value` / `selected`), and `<input type="radio">` groups (`checked`).** Prefer `bindAttr` for relative URL attributes (`a.href`, `img.src`, `iframe.src`).
- **`bindAttr(el, name, value$)`**: binds HTML or SVG attributes (`false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify). Use `bindAttr(progress, "value", percent$)` for `<progress>`: `0` sets 0% and `null` removes the attribute for indeterminate progress. Reads `getAttribute` once at setup to skip matching SSR writes. In dev, rejects booleans on `aria-*` attributes (pass `"true"` / `"false"`).
- **`bindStyle(el, prop, value$)`**: binds one camelCase CSS property or `--custom-property` on `HTMLElement | SVGElement` (CSS strings only; `null`/`undefined`/`""` clears the property).
- **`bindClassToggle(el, token, active$)`**: toggles one token (zero-alloc fast path) or whitespace-separated Tailwind utility group (pre-split once at setup) on `el.classList` (HTML & SVG). Non-overlapping token contract applies.
- **`bindValue(el, value$)`**: **strictly `Writable<string, string>`** two-way controlled binding on `<input>`, `<textarea>`, or `<select>` (`{ sync: true }`, caret preservation, IME `compositionstart`/`compositionend` on text controls, `"change"` on `<select>`, immediate `withSetter` snap-back). For read-only `Readable<string>` form inputs, use `bindProp(el, "value", ro$)`.
- **`bindChecked(el, checked$)`**: **strictly `Writable<boolean, boolean>`** two-way controlled binding on checkbox `<input>` (`{ sync: true }` + `withSetter` snap-back). For read-only `Readable<boolean>` or `<input type="radio">` groups, use `bindProp(el, "checked", ro$)`.

### Events & Native Observers (`listen` / `track*`)

- **`listen(target, type, fn, opts?)`**: typed `addEventListener` / `removeEventListener` cleanup for `Window`, `Document`, `HTMLElement`, `SVGElement`, `MediaQueryList`, `AbortSignal`, `VisualViewport`, `ShadowRoot`, `WebSocket`, and `EventSource`. Other `EventTarget` instances and custom event names use the generic listener signature.
- **`trackFocus(el, onChange)`**: flicker-free subtree focus tracking (including Shadow DOM).
- **`trackSize(el, onResize, opts?)`**: shared per-`box` `ResizeObserver` forwarding native `ResizeObserverEntry`. Disposal cancels pending callbacks in the current delivery.
- **`trackPointerDrag(el, { onStart?, onMove, onEnd? })`**: element-scoped pointer drag tracking with `setPointerCapture` (`window` fallback), `pointerId`/`buttons` checks, and automatic teardown.
- **`trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`**: nested-safe HTML5 drag-and-drop enter/leave depth counter.

```ts
// SSR / Astro / <template>: enhance existing HTML directly without rebuilding DOM
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen, trackFocus } from "@embra/dom";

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
  trackFocus(btn, (focused) => btn.toggleAttribute("data-focused", focused)),
]);
```

## 5. Static Elements (`el` / `svg`) & Web Components

Use `el(tag, props?, ...children)` and `svg(tag, attrs?, ...children)` for static HTML and SVG trees, such as a Web Component's initial Shadow DOM. They require no scope, reactivity, or `innerHTML` and have zero peer runtime dependencies in production. Inside a `ViewScope`, you can pass static nodes directly to `s.h`, for example `s.h("button", svg("svg", { viewBox: "0 0 24 24" }), "Save")`.

- **`el(tag, props?, ...children)`**: returns the exact `HTMLElementTagNameMap[T]` subtype (or `HTMLElement` for hyphenated custom elements).
  - Accepts static `className`, `style` (explicit CSS strings & `--custom-properties`), `attrs` (`setAttribute` / `removeAttribute`), and any writable DOM property of `T` (excluding unsafe sinks like `innerHTML`, inline `on*`, and `aria*`).
  - Applies regular `props` (excluding `value`/`checked`) -> appends children (`null | undefined | false` skipped; `0` preserved; arrays, `View`, and `Readable` rejected) -> applies deferred `value` and `checked` so `<select value>`, `<select multiple>`, `{ checked: true, type: "checkbox" }`, and `<input type="range" value max>` work regardless of key order.
- **`svg(tag, attrs?, ...children)`**: creates a native `SVGElement` in the SVG namespace. Every key in `attrs` goes straight to `setAttribute` / `removeAttribute` (`class` for classes, CSS string for static `style`; use `bindStyle` for typed styles).

```ts
import { scope, scopeOne } from "@embra/disposable";
import { writable } from "@embra/reactivity";
import { bindText, el, svg } from "@embra/dom";

// Web Component: build static Shadow DOM once in constructor, bind/flush on connect/disconnect
const count$ = writable(0);

class MyCounter extends HTMLElement {
  readonly #conn = scopeOne();
  readonly #label: HTMLSpanElement;

  constructor() {
    super();
    const icon = svg("svg", { viewBox: "0 0 24 24", class: "icon" }, svg("path", { d: "M4 12h16" }));
    this.#label = el("span");
    this.attachShadow({ mode: "open" }).append(el("div", icon, this.#label));
  }

  connectedCallback() {
    this.#conn.use(scope([bindText(this.#label, count$)]));
  }

  disconnectedCallback() {
    this.#conn.flush();
  }
}
```

## 6. Testing & Dev-Only Guards

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after writes, wrap runs in `trackLeaks()`, and inspect hierarchy with `formatTree(rootScope)` from `@embra/disposable/debug`.
- **Dev-only guards (pruned to 0 B in production)**:
  - `s.h()` rejects `"class"`, `"ref"`, reactive handlers in `on`, async/thenable `setup` callbacks, uninvoked component functions, raw `View` children, and unowned dynamic fragments.
  - `ViewScope` throws when registering on an outer `s` inside a nested `view`/`when`/`match`/`each`, when mutating `s` after setup returns (create `scopeOne()`/`scopeSet()`/`scopeMap()` during setup for dynamic post-mount resources), or when inserting an unowned dynamic fragment.
  - `each()` rejects duplicate keys, non-`Readable` collections (reminding to pass `collection.$`), and top-level control-flow `View`s as row roots.
  - `mount()` and branch renderers reject detached `Comment` anchors, raw control-flow `DocumentFragment`s without their `View`, and manually mixed `DocumentFragment`s containing control-flow anchors; `mount()` and `ViewScope` also throw if a custom `View<DocumentFragment>` leaves mounted DOM nodes behind after `dispose()`.
  - `bindText()` (and single-text `s.h` after `setup`) rejects non-text signal values and `Element`s with multiple or non-text children; `el()` attrs, `svg()`, and `bindAttr()` reject booleans on `aria-*`; `bindClassToggle()` rejects empty tokens.
  - `el()` / `svg()` reject arrays, raw `View`s, `Readable`s (in props or any child slot), and `on`/`ref`/`setup`. Use `className` for `el()` and `class` for `svg()`.
