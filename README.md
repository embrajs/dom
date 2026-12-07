# @embra/dom

[![Docs](https://img.shields.io/badge/Docs-read-%23fdf9f5)](https://embrajs.github.io/dom)
[![Build Status](https://github.com/embrajs/dom/actions/workflows/build.yml/badge.svg)](https://github.com/embrajs/dom/actions/workflows/build.yml)
[![npm-version](https://img.shields.io/npm/v/@embra/dom.svg)](https://www.npmjs.com/package/@embra/dom)
[![Coverage Status](https://embrajs.github.io/dom/coverage-badges/@embra/dom.svg)](https://embrajs.github.io/dom/coverage/)
[![minified-size](https://deno.bundlejs.com/badge?q=@embra/dom&treeshake=[*])](https://deno.bundlejs.com/?q=@embra/dom&treeshake=[*])

Fine-grained reactive DOM primitives built on `@embra/reactivity` and `@embra/disposable`, designed for lightweight tools, complex interactive widgets, and AI agents.

## Features

- **Native real DOM, zero wrappers**: Every `h(...)` call returns a standard `HTMLElement`, and `when` / `match` / `each` return self-owning `View<DocumentFragment>`s—no virtual DOM, JSX compiler, or node wrapper layer.
- **Fine-grained updates on real elements**: Bind attributes, classes, styles, properties, text, events, and two-way form controls straight from `@embra/reactivity`, and wire global or imperative DOM events via `listen`.
- **Self-owning, leak-free lifecycle**: Each component owns an `@embra/disposable` `Scope` internally and returns `{ el, dispose }` (`View`), composing upward automatically with zero scope drilling across components.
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

function Counter() {
  const count$ = writable(0);
  const disabled$ = derived(count$, (n) => n >= 10);

  return view((h) =>
    h("div", { class: "counter" }, [
      h("span", ["Count: ", count$]),
      h("button", { disabled: disabled$, on: { click: () => count$.update((n) => n + 1) } }, "+1"),
    ]),
  );
}

const unmount = mount(document.body, Counter());

// Removes <div> from document.body and disposes Counter's scope (signals + listeners)
unmount();
```

## Core Concepts

### Building & Binding Real Elements (`view` / `listen`)

`view((h) => el, options?)` builds a self-owning `View` (`{ el, dispose }`) backed by its own internal `@embra/disposable` `Scope` (accessible as `h.scope`; pass optional `ScopeOptions` like `{ name: "Field" }` for leak reports). `h(tag, spec?, children?)` accepts any standard HTML tag (with full `HTMLElementTagNameMap` autocomplete and return type inference) or custom element tag, and returns the native element directly. Every binding accepts either a static value or a reactive `Readable`:

- `class`: sets `el.className` from strings, falsy values (`false`/`null`/`undefined`), boolean token maps, and arbitrarily nested arrays, with single-level `Readable`s allowed anywhere in static structures (no nested `Readable` inside a `Readable`).
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map, passed as explicit CSS strings.
- `attrs`: DOM attributes (`data-*`, `aria-*`, `role`, etc.; `false`/`null`/`undefined` removes; `true` sets `""`; also accepts a `Readable` attribute map).
- **DOM properties (top-level)**: any writable property on the inferred element type (`id`, `disabled`, `type`, `placeholder`, `href`, `tabIndex`, `hidden`, `value`, `checked`, etc.) binds directly at the top level of `spec`. On form controls (`<input>`, `<textarea>`, `<select>`), `value` and `checked` automatically use synchronous controlled binding (`Readable` one-way, `Writable` two-way with IME handling and custom-setter snap-back; applied after children and other props so `<select>` and `type="checkbox"` work regardless of key order).
- `on`: event listeners cleaned up automatically when `h.scope` disposes (for `AddEventListenerOptions` such as `passive` or `capture`, use `listen` inside `ref`).
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback run after bindings and children are attached; any returned disposer/disposable (or array of them) is registered on `h.scope` automatically (ideal for inline `listen(...)`, `ResizeObserver`, canvas, or third-party widget setup).

`listen(target, type, fn, opts?)` returns a standalone `Disposer` for `window`, `document`, or optioned element listeners—return it directly from `ref` to keep element-scoped listeners co-located inside the DOM tree (and bound automatically to the active branch scope inside `when` / `match` / `each`), or register it via `h.scope.use(listen(...))` for cross-element or non-DOM listeners:

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { listen, mount, view } from "@embra/dom";

const raw$ = writable("10");
const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

const unmount = mount(
  document.body,
  view((h) =>
    h("div", { class: "field" }, [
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
    ]),
  ),
);
```

### Conditional Views & Keyed Lists (`when` / `match` / `each`)

Dynamic regions are standalone functions returning self-owning `View<DocumentFragment>`s (`{ el, dispose }`), own their child `Scope`s automatically (via `scopeOne` / `scopeMap`), and keep DOM alive whenever the active branch or key stays the same. Composing them inside `h(...)`, another branch callback, or `mount()` adopts and disposes them automatically. Each callback receives its own scoped `h` as its first parameter (shadowing any outer `h` naturally)—or can return any self-owning `View` component directly:

- **`when(source$, render, fallback?)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` stay mounted). Updates while present push into the narrowed `value$` (`(h, value$) => ...`) without rebuilding DOM.
- **`match(source$, cases | key | keyFn, ...)`**: matches primitive values directly (`match(tab$, { files: (h) => ..., search: (h) => ... })`), or switches by discriminant property name (`"status"`, auto-narrowing `value$` in `(h, value$) => ...`) / selector function while updating same-key changes in place.
- **`each(source$, keyFn, render)`**: accepts `Readable<readonly T[]>` or `@embra/reactivity`'s `ReactiveList`. Each unique key renders once with `(h, item$, index$)`; untouched rows stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { derived, reactiveList, writable } from "@embra/reactivity";
import { each, match, mount, view, when } from "@embra/dom";

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

const tab$ = writable<"files" | "search">("files");
const state$ = writable<LoadState>({ status: "loading" });
const todos = reactiveList([{ id: "a", title: "Write tests" }]);
const selected$ = writable<{ id: string; title: string } | null>(null);

const unmount = mount(
  document.body,
  view((h) =>
    h("section", { class: "app" }, [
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
    ]),
  ),
);
```

### Composing Components & Imperative Widgets (`view` / `createH` / `mount`)

Prefer plain functions returning `view((h) => ...)` for most components—pure reactive state stays at the top of the function and `view(...)` owns the DOM scope automatically. For complex imperative widgets with methods and private DOM references (editors, split panes, canvas stages), use a `class` implementing `View` with `createH(this.#s)`. Both satisfy the exact same `View` contract and compose seamlessly into `h(...)`, `when` / `match` / `each`, and `mount()`:

```ts
import { scope } from "@embra/disposable";
import { derived, type Readable, type Writable } from "@embra/reactivity";
import { createH, mount, type View, view } from "@embra/dom";

// Recommended default: function component with view()
function DetailPanel(title$: Readable<string>) {
  return view((h) =>
    h(
      "aside",
      {
        class: "detail",
        ref: (el) => {
          const ro = new ResizeObserver(() => {});
          ro.observe(el);
          return () => ro.disconnect();
        },
      },
      [h("h3", title$)],
    ),
  );
}

// Advanced: stateful imperative widget class with createH(this.#s)
class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$: Writable<string>) {
    const h = createH(this.#s);
    this.#input = h("input", { type: "search", value: query$ });
    this.el = h("div", { class: "search-box" }, [this.#input]);
  }

  focus() {
    this.#input.focus();
  }
}

// Composes directly inside h(...), when(...), or a React useEffect(() => mount(ref.current!, ...), [])
const unmount = mount(
  document.body,
  view((h) => h("main", [new SearchBox(query$), DetailPanel(derived(title$, (t) => t.trim()))])),
);
```

## Design Contracts

- **Explicit `Readable` values only**: Reactive props and children accept `T | Readable<T>`, never arbitrary `() => T` thunks. Use `derived()` or `computed()` for derived values.
- **Explicit CSS strings for `style`**: Numeric values are rejected by TypeScript so unitless properties like `opacity` or `z-index` never receive an accidental `px` suffix.
- **No outer-`h` leaks in scoped callbacks**: Name the callback's first parameter `h` to shadow any outer `h` (or return a standalone `View`) inside `view` / `when` / `match` / `each`. Accidentally binding reactive state or child views via an outer `h` throws immediately in development builds (pruned in production).
- **Fail-fast dev checks & synchronous tests**: Duplicate keys in `each` and outer-`h` reactive leaks throw in development (pruned in production). Combine `@embra/reactivity`'s `flush()` with `@embra/disposable/debug`'s `trackLeaks()` for synchronous DOM and zero-leak assertions.

## Documentation

Full API documentation is available at [embrajs.github.io/dom](https://embrajs.github.io/dom).

## License

MIT @ [embrajs](https://github.com/embrajs)
