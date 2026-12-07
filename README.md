<div align="center">

<img width="128" src="https://raw.githubusercontent.com/embrajs/dom/main/assets/logo.svg" alt="@embra/dom">

# @embra/dom

Fine-grained reactive DOM primitives built on `@embra/reactivity` and `@embra/disposable`, designed for lightweight tools, complex interactive widgets, and AI agents.

[![Docs](https://img.shields.io/badge/Docs-read-%23fdf9f5)](https://embrajs.github.io/dom)
[![Build Status](https://github.com/embrajs/dom/actions/workflows/build.yml/badge.svg)](https://github.com/embrajs/dom/actions/workflows/build.yml)
[![npm-version](https://img.shields.io/npm/v/@embra/dom.svg)](https://www.npmjs.com/package/@embra/dom)
[![Coverage Status](https://embrajs.github.io/dom/coverage-badges/@embra/dom.svg)](https://embrajs.github.io/dom/coverage/)

</div>

## Features

- **Native real DOM, zero wrappers**: Every `h(...)` call returns a standard `HTMLElement`, and `view` / `when` / `match` / `each` return self-owning `View`s (`{ el, dispose }`)—no virtual DOM, JSX compiler, or node wrapper layer.
- **Fine-grained updates on real elements**: Bind attributes, classes, styles, properties, text, events, and two-way form controls straight from `@embra/reactivity`, and wire global or optioned DOM events via `listen`.
- **Self-owning, leak-free lifecycle**: Each view owns an `@embra/disposable` `Scope` internally and composes upward automatically into parent `h(...)`, control flow, and `mount()`—with zero scope drilling across components.
- **Zero-build and AI-agent ready**: Tree-shakeable pure ESM with full HTML tag TypeScript autocomplete and inference, dev-only leak and duplicate-key guards pruned in production, synchronous tests via `flush()` and `trackLeaks()`, and a bundled `llms.txt` reference.

![export size](https://embrajs.github.io/dom/assets/export-size.svg)

## Install

```sh
npm add @embra/dom @embra/reactivity @embra/disposable
```

### For AI Agents

- Install the Agent Skill:

  ```sh
  npx skills add embrajs/dom
  ```

- Or read the plain-text reference [llms.txt](https://embrajs.github.io/dom/llms.txt) (also bundled at `node_modules/@embra/dom/llms.txt`).

## Quick Start

```ts
import { derived, writable } from "@embra/reactivity";
import { mount, view } from "@embra/dom";

const Counter = () =>
  view((h) => {
    const count$ = writable(0);
    const disabled$ = derived(count$, (n) => n >= 10);

    return h("div", { class: "counter" }, [
      h("span", ["Count: ", count$]),
      h("button", { disabled: disabled$, on: { click: () => count$.update((n) => n + 1) } }, "+1"),
    ]);
  });

const unmount = mount(document.body, Counter());

// Removes <div> from document.body and disposes Counter's scope (signals + listeners)
unmount();
```

## Core Concepts

### Elements, SVG, Bindings & Events (`view` / `svg` / `listen`)

`view((h) => el, options?)` creates a self-owning `View` (`{ el, dispose }`) backed by an internal `@embra/disposable` `Scope` (accessible via `h.scope`; pass optional `ScopeOptions` like `{ name: "Field" }` for leak reports). If the callback throws during construction, already-registered resources are disposed automatically.

`h(tag, spec?, children?)` accepts any standard HTML tag (with full `HTMLElementTagNameMap` autocomplete and return type inference) or hyphenated custom element tag, and returns the native element directly. For SVG elements, call the stateless `svg(h, tag, spec?, children?)` helper—it creates native `SVGElement`s in the SVG namespace bound to `h.scope` with zero extra closures, handles `class` via `setAttribute("class", ...)`, and binds top-level SVG attributes (`viewBox`, `d`, `cx`, `cy`, `r`, `fill`, `"stroke-width"`, etc.) directly via `setAttribute` / `removeAttribute`. Every binding accepts a static value or a reactive `Readable`:

- `class`: sets `el.className` from strings, falsy values (`false`/`null`/`undefined`), boolean token maps, and arbitrarily nested arrays, with single-level `Readable`s allowed anywhere in static structures (no nested `Readable` inside a `Readable`).
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map, passed as explicit CSS strings.
- `attrs`: DOM attributes (`data-*`, `aria-*`, `role`, etc.; `false`/`null`/`undefined` removes; `true` sets `""`; also accepts a `Readable` attribute map).
- **DOM properties (top-level)**: any writable property on the inferred element type (`id`, `disabled`, `type`, `placeholder`, `href`, `tabIndex`, `hidden`, `value`, `checked`, etc.) binds directly on `spec`. On form controls (`<input>`, `<textarea>`, `<select>`), static `value`/`checked` sets an uncontrolled initial value; passing a `Readable` binds one-way, and passing a `Writable` (including `withSetter()`) enables synchronous two-way sync with IME handling and custom-setter snap-back (applied after children and other props so `<select>` and `type="checkbox"` work in any key order).
- `on`: standard DOM event listeners cleaned up automatically on disposal.
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback run after bindings and children are attached; any returned cleanup(s) register on `h.scope` automatically.
- `listen(target, type, fn, opts?)`: standalone event helper returning a `Disposer` for `window`, `document`, or listeners needing `AddEventListenerOptions` (`passive`, `capture`, `once`). Return it from `ref` to co-locate element-scoped listeners inside the DOM tree (automatically bound to the active branch scope inside `when` / `match` / `each`), or pass it to `h.scope.use(...)` for cross-element or non-DOM listeners.
- **Native DOM tracking helpers (`trackFocus` / `trackSize` / `trackPointerDrag` / `trackDragOver`)**: zero-CSS, tree-shakeable companions to `listen` that compose straight into `ref` and `h.scope.use(...)`—handling subtree focus (Shadow DOM & flicker-free), shared per-`box` `ResizeObserver`, element-scoped pointer-capture drag tracking (`onStart`/`onMove`/`onEnd`), and nested-child HTML5 drag-and-drop depth counting.

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { listen, mount, view } from "@embra/dom";

const DigitsField = () =>
  view((h) => {
    const raw$ = writable("10");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

    return h("div", { class: "field" }, [
      h("input", {
        type: "text",
        placeholder: "Digits only",
        value: digits$, // Writable -> two-way sync + IME + snap-back on rejected input
        class: ["digits", { empty: derived(raw$, (v) => v.length === 0) }],
        style: { "--chars": derived(raw$, (v) => String(v.length)) },
        ref: (el) =>
          listen(window, "keydown", (e) => {
            if (e.key === "Escape") {
              raw$.set("");
              el.focus();
            }
          }),
      }),
    ]);
  });

const unmount = mount(document.body, DigitsField());
```

### Conditional Views & Keyed Lists (`when` / `match` / `each`)

Dynamic regions are standalone functions returning self-owning `View<DocumentFragment>`s (`{ el, dispose }`). They manage child scopes automatically (`scopeOne` / `scopeMap`) and preserve live DOM whenever the active branch or key stays unchanged. Name each callback's first parameter `h` to shadow any outer `h`, or return a standalone `View` component directly:

- **`when(source$, (h, value$) => ..., fallback?)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` stay mounted). Updates while present push into the narrowed `value$` without rebuilding DOM.
- **`match(source$, cases | key | keyFn, ...)`**: matches primitive values directly (`match(tab$, { files: (h) => ..., search: (h) => ... })`), or switches by discriminant property name (`"status"`, auto-narrowing `value$`) / selector function while updating same-key changes in place.
- **`each(source$, keyFn, (h, item$, index$) => ...)`**: accepts `Readable<readonly T[]>` or `@embra/reactivity`'s `ReactiveList`. Each key mounts once; untouched rows stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { derived, reactiveList, writable } from "@embra/reactivity";
import { each, match, mount, view, when } from "@embra/dom";

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

const App = () =>
  view((h) => {
    const tab$ = writable<"files" | "search">("files");
    const state$ = writable<LoadState>({ status: "loading" });
    const todos = reactiveList([{ id: "a", title: "Write tests" }]);
    const selected$ = writable<{ id: string; title: string } | null>(null);

    return h("section", { class: "app" }, [
      match(tab$, {
        files: (h) => h("div", { class: "tab" }, "Files"),
        search: (h) => h("div", { class: "tab" }, "Search"),
      }),
      match(state$, "status", {
        loading: (h) => h("p", "Loading..."),
        error: (h, err$) =>
          h(
            "p",
            { class: "error" },
            derived(err$, (e) => e.message),
          ),
        ready: (h, r$) => h("p", [derived(r$, (r) => `${r.count} items`)]),
      }),
      h("ul", { class: "list" }, [
        each(
          todos,
          (t) => t.id,
          (h, todo$, index$) => h("li", [derived([todo$, index$], (t, i) => `${i + 1}. ${t.title}`)]),
        ),
      ]),
      when(
        selected$,
        (h, item$) => h("aside", [derived(item$, (item) => item.title)]),
        (h) => h("aside", "Select an item"),
      ),
    ]);
  });

const unmount = mount(document.body, App());
```

### Components, Imperative Widgets & Mounting (`view` / `createH` / `mount`)

- **Default — function components (`view`)**: write `const Comp = (props) => view((h) => { ... })` with all component setup inside the `view` callback so state, child views, and cleanups share a single scope and error-cleanup boundary.
- **Decoupled state contracts (`Writable` + `withSetter`)**: controlled components declare only the `Readable<T>` or `Writable<T>` they care about (no `value` + `onChange` prop pairs). Callers keep their own source of truth and adapt units, object fields, or write constraints at the boundary with `withSetter(derived(...), ...)`—zero duplicate state or sync effects.
- **Imperative widgets (`createH`)**: when a widget needs to expose instance methods/getters alongside its `View` (e.g. an uncontrolled input exposing `.value` / `.reset()`, an editor, a split pane, or a canvas stage), implement `View` as a `class` owning `readonly #s = scope()` and build its DOM with `const h = createH(this.#s)`.
- **Decoupled mounting (`mount`)**: `mount(host, target)` inserts any `View` or raw `Node` into a container or `Comment` anchor and returns the single idempotent `unmount` (`ManagedDisposer`). Works standalone, with `using`, as parent-owned portals (`h.scope.use(mount(document.body, Dialog()))`), or directly in React `useEffect(() => mount(ref.current!, App()), [])`.

```ts
import { scope } from "@embra/disposable";
import { derived, type Writable, withSetter, writable } from "@embra/reactivity";
import { createH, mount, type View, view } from "@embra/dom";

// Default: function component declaring only the Writable<number> (0..100) it cares about
const PercentSlider = (percent$: Writable<number>) =>
  view((h) => {
    const input$ = withSetter(derived(percent$, String), (v: string) => percent$.set(Number(v)));

    return h("label", { class: "percent-slider" }, [
      h("input", { type: "range", min: "0", max: "100", value: input$ }),
      h("span", [derived(percent$, (p) => `${p}%`)]),
    ]);
  });

// Imperative / uncontrolled widget class with createH(this.#s)
class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(defaultValue = "") {
    const h = createH(this.#s);
    this.#input = h("input", { type: "search", value: defaultValue });
    this.el = h("div", { class: "search-box" }, [this.#input]);
  }

  get value() {
    return this.#input.value;
  }

  reset() {
    this.#input.value = "";
    this.#input.focus();
  }
}

// Caller keeps its own opacity$ (0..1) and adapts unit + clamp at the boundary via withSetter
const Workspace = () =>
  view((h) => {
    const opacity$ = writable(0.8);
    const percent$ = withSetter(
      derived(opacity$, (o) => Math.round(o * 100)),
      (p: number) => opacity$.set(Math.min(1, Math.max(0, p / 100))),
    );
    const search = new SearchBox();

    return h("main", [
      search,
      h("button", { on: { click: () => search.reset() } }, "Clear"),
      PercentSlider(percent$),
      h("div", { class: "preview", style: { opacity: derived(opacity$, String) } }, "Preview"),
    ]);
  });

const unmount = mount(document.body, Workspace());
```

## Design Contracts

- **Explicit `Readable` values only**: Reactive props and children accept `T | Readable<T>`, never arbitrary `() => T` thunks. Use `derived()` or `computed()` for derived values.
- **Explicit CSS strings for `style`**: Numeric values are rejected by TypeScript so unitless properties like `opacity` or `z-index` never receive an accidental `px` suffix.
- **No scope drilling or outer-`h` leaks**: Never pass a parent component's `Scope` into a child component—compose child `View`s instead. Name every `view` / `when` / `match` / `each` callback parameter `h` to shadow any outer `h`; binding via an outer `h` throws immediately in development builds (pruned in production).
- **Deterministic tests & fail-fast dev checks**: Duplicate keys in `each`, outer-`h` reactive leaks across branches, and post-setup calls to `h(...)`, `svg(h, ...)`, or `h.scope.use()` / `useAll()` / `adopt()` after a `view` / `when` / `match` / `each` callback has returned all throw immediately in development (pruned in production). Combine `@embra/reactivity`'s `flush()` with `@embra/disposable/debug`'s `trackLeaks()` for synchronous DOM and zero-leak assertions.

## Documentation

Full API documentation is available at [embrajs.github.io/dom](https://embrajs.github.io/dom).

## License

MIT @ [embrajs](https://github.com/embrajs)
