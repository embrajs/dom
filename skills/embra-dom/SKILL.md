---

name: embra-dom
description: Build native-first reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using el, svg, bindText, bindProp, bindAttr, bindStyle, bindClass, bindClassToggle, bindValue, bindChecked, view, when, match, each, mount, isView, listen, trackFocus, trackSize, trackPointerDrag, and trackDragOver.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no `createH` / `h(...)` / `ref` / `MaybeReadable` DSL, no `() => T` reactive binding thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components, no `innerHTML` / `outerHTML`.

## 1. Export Overview (4 Modules, 21 Value Exports)

| Module                   | Exports                                                                                                     | Runtime Peer Deps (Prod)                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Elements**             | `el`, `svg`                                                                                                 | None                                                                                     |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClass`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                                     |
| **Views & Control Flow** | `isView` / `view`, `mount` / `when`, `match`, `each`                                                        | None (`isView`) / `@embra/disposable` (`view`, `mount`) / both (`when`, `match`, `each`) |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                                    | None                                                                                     |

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
- **`bindClass(el, tokens$)`**: incrementally diffs whitespace-separated class tokens on `el.classList` without disturbing static SSR/Tailwind classes (HTML & SVG). Managed tokens must not overlap static classes or other class bindings.
- **`bindClassToggle(el, token, active$)`**: toggles one token (zero-alloc fast path) or whitespace-separated Tailwind utility group (pre-split once at setup) on `el.classList` (HTML & SVG). Non-overlapping token contract applies.
- **`bindValue(el, value$)`**: **strictly `Writable<string, string>`** two-way controlled binding on `<input>`, `<textarea>`, or `<select>` (`{ sync: true }`, caret preservation, IME `compositionstart`/`compositionend` on text controls, `"change"` on `<select>`, immediate `withSetter` snap-back). For read-only `Readable<string>` form inputs, use `bindProp(el, "value", ro$)`.
- **`bindChecked(el, checked$)`**: **strictly `Writable<boolean, boolean>`** two-way controlled binding on checkbox `<input>` (`{ sync: true }` + `withSetter` snap-back). For read-only `Readable<boolean>` or `<input type="radio">` groups, use `bindProp(el, "checked", ro$)`.

## 4. Views, Control Flow & Mounting (`view` / `when` / `match` / `each` / `mount` / `isView`)

- **`view((s) => root, options?)`**: builds a self-owning `View<T>` (`{ el, dispose }`) backed by a `ViewScope` (`s`, which extends `@embra/disposable` `Scope` and hides `dispose()`/`flush()` at compile time). If `fn` throws, already-registered resources on `s` are disposed automatically.
  - **`s.view(child)`**: adopts a child `View` (`Child()`, `when(...)`, `match(...)`, `each(...)`) onto `s` and returns its native `child.el` directly for inline insertion into `el(...)`. Accepts `null | undefined | false` (returns `null`, skipped by `el()`).
  - **`s.use(resource)` / `s.useAll([...])`**: registers `Disposer`s (`bind*`, `listen`, `track*`) or stateful `class` widgets (`const box = s.use(new SearchBox())` to keep method access and insert `box.el`).
  - To reference a nested node later, declare a typed local and assign it inline in the child list, e.g. `(digitsInput = el("input"))`. Only rely on that reference if the assignment runs on every path before use.
  - For a group of nodes or behaviors that share the current lifetime, call a local function during setup. Register resources on the current `s` and return a native node. Inside a branch or row, use that callback's scope.
- **`when(source$, (s, value$) => ..., fallback?)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present); pushes updates into narrowed `value$` without rebuilding DOM. Always tears down the old branch before constructing the new branch.
- **`match`** (2 overloads, both nullable—`null`/`undefined` clears the branch):
  - `match(key$, cases)`: matches primitive `string | number | null | undefined` keys (`(s) => BranchResult`).
  - `match(source$, key, cases)`: switches on discriminant property `key` on `NonNullable<T>`, auto-narrowing `value$` per case and updating same-key values in place (`(s, value$) => BranchResult`). For nested discriminants, project into a flat tagged object via `derived()` and use overload 2.
- **`each(source$, keyFn, (s, item$, index$) => ...)`**: accepts any `Readable<Iterable<T>>`—pass arrays directly, and pass **`collection.$`** for `ReactiveList`, `ReactiveSet`, and `ReactiveMap`. Reuses per-key DOM and row scopes; uses native `parent.moveBefore` on connected same-parent reorders when supported. Wrap a control-flow `View` or its `DynamicFragment` in a stable row root such as `el("li", s.view(...))`. If rendering fails, new rows are disposed. Existing rows retain updates already delivered.
- **`mount(host, target)`**: mounts a `View`, `Node`, or falsy target into `Element | ShadowRoot | DocumentFragment | Comment` and returns an idempotent `ManagedDisposer` (supports `using`, portals `s.use(mount(document.body, Dialog()))`, and React `useEffect(() => mount(ref.current!, App()), [])`). Control-flow `View`s clean up dynamically without pinning initial nodes.
- **`isView(value)`**: runtime type guard for `View<Node>`.

```ts
import { scope } from "@embra/disposable";
import {
  bindClassToggle,
  bindText,
  bindValue,
  each,
  el,
  listen,
  match,
  mount,
  type View,
  view,
  when,
} from "@embra/dom";
import { derived, reactiveList, withSetter, writable } from "@embra/reactivity";

class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$: ReturnType<typeof writable<string>>) {
    this.#input = el("input", { type: "search" });
    this.el = el("div", { className: "search-box" }, this.#input);
    this.#s.use(bindValue(this.#input, query$));
  }

  reset() {
    this.#input.value = "";
    this.#input.dispatchEvent(new Event("input"));
  }
}

const App = () =>
  view((s) => {
    const query$ = writable("");
    const tab$ = writable<"list" | "empty" | null>("list");
    const todos = s.use(reactiveList([{ id: "1", title: "Alpha" }]));
    const digitsRaw$ = writable("10");
    const digits$ = withSetter(digitsRaw$, (v: string) => digitsRaw$.set(v.replace(/\D/g, "")));

    const box = s.use(new SearchBox(query$));
    const countText = document.createTextNode("");
    let digitsInput: HTMLInputElement;

    const root = el(
      "main",
      box.el,
      clearButton(),
      (digitsInput = el("input", { type: "text" })),
      el("p", "Total: ", countText),
      s.view(
        match(tab$, {
          list: (ms) =>
            el(
              "ul",
              ms.view(
                each(
                  todos.$,
                  (t) => t.id,
                  (rs, todo$, idx$) => {
                    const li = el("li");
                    rs.useAll([
                      bindText(
                        li,
                        derived([todo$, idx$], (t, i) => `${i + 1}. ${t.title}`),
                      ),
                      bindClassToggle(
                        li,
                        "bg-blue-500 text-white",
                        derived(idx$, (i) => i === 0),
                      ),
                    ]);
                    return li;
                  },
                ),
              ),
            ),
          empty: () => el("p", "Empty"),
        }),
      ),
      s.view(
        when(query$, (_, q$) => {
          return view((ws) => {
            const p = el("p");
            ws.use(bindText(p, q$));
            return p;
          });
        }),
      ),
    );

    s.use(bindValue(digitsInput, digits$));
    s.use(
      bindText(
        countText,
        derived(todos.$, (l) => `${l.length} items`),
      ),
    );
    return root;

    function clearButton() {
      const button = el("button", { type: "button" }, "Clear");
      s.use(listen(button, "click", () => box.reset()));
      return button;
    }
  });

const unmount = mount(document.body, App());
unmount();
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
import { writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen } from "@embra/dom";

const btn = document.querySelector<HTMLButtonElement>("#counter")!;
const count$ = writable(Number(btn.textContent));
const stop = scope([
  bindText(btn, count$),
  bindClassToggle(btn, "is-high", count$),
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
  - `el()` / `svg()` reject arrays, raw `View`s, `Readable`s (in props or any child slot), and legacy v2 keys (`class`/`on`/`ref`).
  - `bindText()` rejects `Element`s with multiple or non-text children; `el()` attrs, `svg()`, and `bindAttr()` reject booleans on `aria-*`; `bindClassToggle()` rejects empty tokens.
  - `ViewScope` throws when registering on an outer `s` inside a nested `view`/`when`/`match`/`each`, when mutating `s` after setup returns (create `scopeOne()`/`scopeSet()`/`scopeMap()` during setup for dynamic post-mount resources), or when passing a non-`View` to `s.view()`.
  - `each()` rejects duplicate keys, non-`Readable` collections (reminding to pass `collection.$`), and top-level control-flow `View`s as row roots.
  - `mount()` and branch renderers reject detached `Comment` anchors, raw control-flow `DocumentFragment`s without their `View`, and manually mixed `DocumentFragment`s containing control-flow anchors.
