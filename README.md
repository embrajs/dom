<div align="center">

<img width="128" src="https://raw.githubusercontent.com/embrajs/dom/main/assets/logo.svg" alt="@embra/dom">

# @embra/dom

Native-first reactive DOM primitives built on `@embra/reactivity` and `@embra/disposable`, designed for web apps, SSR progressive enhancement, Web Components, and AI agents.

[![Docs](https://img.shields.io/badge/Docs-read-%23fdf9f5)](https://embrajs.github.io/dom)
[![Build Status](https://github.com/embrajs/dom/actions/workflows/build.yml/badge.svg)](https://github.com/embrajs/dom/actions/workflows/build.yml)
[![npm-version](https://img.shields.io/npm/v/@embra/dom.svg)](https://www.npmjs.com/package/@embra/dom)
[![Coverage Status](https://embrajs.github.io/dom/coverage-badges/@embra/dom.svg)](https://embrajs.github.io/dom/coverage/)

</div>

## Features

- **Scoped HTML builders on real native DOM**: `view` and `s.h` keep markup, reactive text/properties/attributes/styles, event handlers, and child `View` adoption together with deterministic disposal—no virtual DOM, JSX compiler, or node wrappers.
- **Stable branches and keyed lists**: `when`, `match`, and `each` preserve DOM and local state across updates, using native `moveBefore` on connected rows where supported.
- **Zero-dependency primitives for existing DOM & static trees**: Enhance SSR, Astro, `<template>`, Shadow DOM, or third-party nodes directly with `bind*`, `listen`, and `track*`, or build static HTML/SVG skeletons with `el` and `svg`—zero peer runtime dependencies in production.
- **Built for AI agents and deterministic tests**: Uniform explicit naming, compile-time guards against misuse, fast-failing development checks, synchronous tests via `flush()` and `trackLeaks()`, and a bundled `llms.txt` reference.

![export size](https://embrajs.github.io/dom/assets/export-size.svg)

## Install

```sh
npm add @embra/dom @embra/reactivity @embra/disposable
```

| Module                   | Exports                                                                                        | Peer Runtime Deps (Prod)                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Views & Control Flow** | `view`, `viewScope`, `cls`, `when`, `match`, `each`, `mount`, `isView`                         | None for `isView`, disposable for `mount`, reactivity for `cls`, both for the rest |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                               |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                       | None                                                                               |
| **Static Elements**      | `el`, `svg`                                                                                    | None                                                                               |

### For AI Agents

- Install the Agent Skill:

  ```sh
  npx skills add embrajs/dom
  ```

- Or read the plain-text reference [llms.txt](https://embrajs.github.io/dom/llms.txt) (also bundled at `node_modules/@embra/dom/llms.txt`).

## Usage

### Quick Start

```ts
import { derived, writable } from "@embra/reactivity";
import { cls, mount, view } from "@embra/dom";

function Counter() {
  return view((s) => {
    const count$ = s.use(writable(0));
    const full$ = derived(count$, (n) => n >= 10);

    return s.h(
      "div",
      { className: cls("counter", { full: full$ }) },
      s.h("span", "Count: ", count$),
      s.h(
        "button",
        {
          disabled: full$,
          on: { click: () => count$.update((n) => n + 1) },
        },
        "+1",
      ),
    );
  });
}

const unmount = mount(document.body, Counter());
// Call unmount() on teardown.
```

`view((s) => root)` creates a self-owning `View` (`{ el, dispose }`) backed by a `ViewScope` (`s`). Inside `view`, `s.h` builds real native HTML elements with scoped bindings and adopts child `View`s; `mount()` inserts the root and returns an idempotent teardown disposer.

### Scoped HTML, `cls`, and `setup`

Inside a `ViewScope`, `s.h` is the primary way to build elements and adopt child views:

| Position in `s.h`                    | Behavior                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `s.h("span", text$)`                 | Text node (`bindText`); single text signal updates `textContent` directly, mixed children use `Text`  |
| `{ disabled: busy$ }`                | Writable DOM property (`bindProp`); constants write directly, signals bind one-way                    |
| `{ className: cls("btn", { ... }) }` | Whole-element HTML `className` (`bindProp`); `cls()` returns a static string or lazy `computed`       |
| `{ attrs: { "aria-label": hint$ } }` | Individual HTML attributes (`bindAttr`); `false`/`null`/`undefined` removes, `true` sets `""`         |
| `{ style: { color: color$ } }`       | Individual camelCase or `--custom` CSS properties (`bindStyle`); explicit CSS strings only            |
| `{ on: { click } }`                  | Fixed standard `HTMLElementEventMap` listeners (`listen`), auto-removed on scope disposal             |
| `{ setup: (node, s) => ... }`        | Runs synchronously after children, `value`, and `checked`; register two-way forms or observers on `s` |
| `s.h(Child())` / `s.h(when(...))`    | Adopts a child `View` immediately onto the scope and returns its native `el` (falsy returns `null`)   |

Key rules:

- Call `s.h` directly. TypeScript rejects calls to a destructured `h` because it requires a scope as its receiver.
- Pass pure `derived()` and `computed()` signals directly to bindings and control flow. They disconnect from upstream dependencies when their last observer leaves. Use `s.use` for owned state (`writable`) and subscriptions you create yourself.
- Nested child arrays flatten recursively at creation time (subsequent array mutations do not update the DOM); `null`, `undefined`, and `false` are skipped while `0` and `""` are preserved.
- `value` and `checked` props are always one-way, even for `Writable` signals. For two-way editing, wire `bindValue` or `bindChecked` inside `setup(node, s)` instead of setting the same property.
- `setup(node, s)` ignores its return value—register every resource with `s.use(...)` as you create it.
- Call child components directly and wrap each immediately with `s.h(Child())`. Left-to-right evaluation ensures earlier siblings are already owned if a later sibling throws.

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { bindClassToggle, bindValue, listen, mount, view } from "@embra/dom";

function DigitsField() {
  return view((s) => {
    const raw$ = s.use(writable("10"));
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));
    const empty$ = derived(raw$, (v) => v.length === 0);
    const chars$ = derived(raw$, (v) => String(v.length));

    const input = s.h("input", {
      className: "digits",
      type: "text",
      placeholder: "Digits only",
      style: { "--chars": chars$ },
      setup: (node, owner) => {
        owner.use(bindValue(node, digits$));
        owner.use(bindClassToggle(node, "empty", empty$));
      },
    });

    s.use(
      listen(window, "keydown", (e) => {
        if (e.key === "Escape") {
          raw$.set("");
          input.focus();
        }
      }),
    );

    return s.h("div", { className: "field" }, input);
  });
}

const unmount = mount(document.body, DigitsField());
```

### Control Flow & Mounting (`when` / `match` / `each` / `mount`)

Control-flow primitives return a `View<DynamicFragment>`. Adopt them inline with `s.h(...)` so their lifetime is owned by the enclosing scope, and always build inside each callback using that callback's own scope (`branch` / `row`):

- `when(source$, (branch, value$) => ..., fallback?)`: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` stay mounted), updating `value$` in place without rebuilding DOM.
- `match(source$, (branch, value) => ...)`: receives each value snapshot (including `null` and `undefined`) and rebuilds the branch on `SameValueZero` changes. Ideal for `switch` statements or dynamic component functions (`Page && branch.h(Page())`).
- `match(source$, key, cases)`: preserves the branch and updates its narrowed `data$` signal in place while `source$[key]` stays the same (`SameValueZero`). Nullish sources or missing cases clear the branch.
- `each(source$, keyFn, (row, item$, index$) => ...)`: renders any `Readable<Iterable<T>>` (arrays, `ReactiveList.$`, `ReactiveSet.$`, `ReactiveMap.$`), reusing per-key DOM and row scopes and using native `moveBefore` on connected reorders when supported. A row can return a static `Node`, a `View` with a static root, or `null`, `undefined`, or `false` to render nothing. Wrap nested control flow in a stable element such as `row.h("li", row.h(when(...)))`.
- `mount(host, target)`: mounts a `View` or native `Node` into an `Element`, `ShadowRoot`, `DocumentFragment`, or a `Comment` anchor with a parent node and returns an idempotent `ManagedDisposer` (works standalone, with `using`, for portals `s.use(mount(document.body, Dialog()))`, or directly in React `useEffect`).

```ts
import { derived, writable } from "@embra/reactivity";
import { bindValue, each, match, view, when } from "@embra/dom";

type State = { status: "loading" } | { status: "ready"; title: string };

const Header = (title: string) => view((s) => s.h("h1", title));

export function App() {
  return view((s) => {
    const query$ = s.use(writable(""));
    const tab$ = s.use(writable<"list" | "search">("list"));
    const items$ = s.use(writable([{ id: 1, title: "Write tests" }]));
    const state$ = s.use(writable<State>({ status: "loading" }));

    return s.h(
      "main",
      s.h(Header("Tasks")),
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
```

### Enhancing Existing DOM (`bind*` / `listen` / `track*`)

When you already have real DOM nodes—from SSR, Astro, `<template>`, Shadow DOM, third-party widgets, or `setup(node, s)` inside `s.h`—attach fine-grained bindings, listeners, and observers directly. Every primitive follows `fn(nativeTarget, ...) => Disposer` with **zero peer runtime dependencies** in production. Disposing unsubscribes and removes DOM listeners without reverting the current DOM value.

**Bindings (`bind*`)**

- `bindText(node, value$)`: updates `node.textContent` on `Element` or `Text` with setup caching to skip matching SSR writes.
- `bindProp(el, key, value$)`: writes writable DOM properties with equality skipping (`disabled`, `open`, `hidden`, read-only `<input>` / `<option>`, `<input type="radio">`).
- `bindAttr(el, name, value$)`: sets/removes HTML or SVG attributes (`false`/`null`/`undefined` removes; `true` sets `""`). Use `bindAttr(progress, "value", percent$)` to distinguish 0% (`0`) from indeterminate progress (`null`).
- `bindStyle(el, prop, value$)`: binds a single camelCase CSS property or `--custom-property` (explicit CSS strings only).
- `bindClassToggle(el, token, active$)`: incrementally toggles tokens on `el.classList` (HTML & SVG, supporting multi-token Tailwind groups) without clobbering unrelated classes. Keep managed tokens disjoint from static classes and other bindings.
- `bindValue(el, value$)` & `bindChecked(el, checked$)`: strictly `Writable`-backed synchronous two-way bindings on `<input>`, `<textarea>`, and `<select>` with IME protection and `withSetter` snap-back.

**Events & Observers (`listen` / `track*`)**

- `listen(target, type, fn, opts?)`: typed event listener cleanup.
- `trackFocus(el, onChange)`: flicker-free subtree focus tracking (including Shadow DOM).
- `trackSize(el, onResize, opts?)`: shared per-`box` `ResizeObserver` delivering native `ResizeObserverEntry`. Disposing cancels pending callbacks in the current delivery.
- `trackPointerDrag(el, { onStart?, onMove, onEnd? })`: element-scoped pointer-capture drag tracking.
- `trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`: nested-safe HTML5 drag-and-drop boundary tracking.

Example enhancing server-rendered HTML directly without rebuilding DOM or disturbing static classes:

```ts
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen, trackFocus } from "@embra/dom";

const btn = document.querySelector<HTMLButtonElement>("[data-counter]")!;
const count$ = writable(Number(btn.textContent));

const s = scope([
  bindText(btn, count$),
  bindClassToggle(
    btn,
    "bg-blue-600 text-white",
    derived(count$, (n) => n > 10),
  ),
  listen(btn, "click", () => count$.update((n) => n + 1)),
  trackFocus(btn, (focused) => btn.toggleAttribute("data-focused", focused)),
]);
// Call s.dispose() on teardown.
```

### Static Elements (`el` / `svg`)

Use `el(tag, props?, ...children)` and `svg(tag, attrs?, ...children)` for static HTML and SVG trees, such as a Web Component's initial Shadow DOM. They require no scope, reactivity, or `innerHTML` and have zero peer runtime dependencies in production. Inside a `ViewScope`, you can pass static nodes directly to `s.h`, for example `s.h("button", svg("svg", { viewBox: "0 0 24 24" }), "Save")`.

Falsy children (`null`, `undefined`, `false`) are skipped while `0` is preserved. In `el()`, `value` and `checked` are applied after regular props and children so `<select value>`, `{ checked: true, type: "checkbox" }`, and `<input type="range" value max>` initialize cleanly in any key order.

```ts
import { el, svg } from "@embra/dom";

const icon = svg(
  "svg",
  { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" },
  svg("path", { d: "M4 12h16", stroke: "currentColor", "stroke-width": 2 }),
);

const select = el(
  "select",
  { className: "select", value: "b" },
  el("option", { value: "a" }, "Alpha"),
  el("option", { value: "b" }, "Beta"),
);
```

## Environments

### Class Widgets (`viewScope`)

Use `viewScope()` when a `class` widget owns its lifetime, uses `s.h`, and exposes instance methods. If a class widget exposes a `DocumentFragment` as `el` (other than one adopted from `when`/`match`/`each`), register removal of its inserted nodes on `#s` so `dispose()` cleans up the DOM:

```ts
import { writable, type Writable } from "@embra/reactivity";
import { bindValue, mount, type View, view, viewScope } from "@embra/dom";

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
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  reset() {
    this.#query$.set("");
    this.#input.focus();
  }
}

const Toolbar = () =>
  view((s) => {
    const search = s.use(new SearchBox());
    const clear = s.h("button", { on: { click: () => search.reset() } }, "Clear");
    return s.h("header", search.el, clear);
  });

const unmount = mount(document.body, Toolbar());
```

### Web Components

Build static Shadow DOM once in `constructor()` with `el()` and tie reactive bindings to `connectedCallback()` / `disconnectedCallback()` via `scopeOne()`:

```ts
import { scope, scopeOne } from "@embra/disposable";
import { writable } from "@embra/reactivity";
import { bindText, el, listen } from "@embra/dom";

class CounterElement extends HTMLElement {
  readonly #conn = scopeOne();
  readonly #count$ = writable(0);
  readonly #btn: HTMLButtonElement;

  constructor() {
    super();
    this.#btn = el("button");
    this.attachShadow({ mode: "open" }).append(this.#btn);
  }

  connectedCallback() {
    this.#conn.use(
      scope([bindText(this.#btn, this.#count$), listen(this.#btn, "click", () => this.#count$.update((n) => n + 1))]),
    );
  }

  disconnectedCallback() {
    this.#conn.flush();
  }
}
```

### React

`mount()` returns a `ManagedDisposer` compatible directly with `useEffect`:

```tsx
import { useEffect, useRef } from "react";
import { mount } from "@embra/dom";

export function WidgetHost() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (ref.current ? mount(ref.current, App()) : undefined), []);
  return <div ref={ref} />;
}
```

## Design Contracts

- **Explicit `Readable` / `Writable` only**: Never accepts `() => T` thunks or wraps values in `Proxy`; derive explicitly with `derived()` / `computed()`.
- **Bottom-up ownership**: Every component returns a `View` (`{ el, dispose }`) and every standalone primitive returns a `Disposer`; parents adopt children immediately via `s.h(Child())` or `s.use(resource)`.
- **Strict one-way vs two-way form contracts**: `s.h` `value` / `checked` props are always one-way; `bindValue` and `bindChecked` require `Writable` so read-only `Readable` boundaries cannot be silently mutated. Use `bindProp` for read-only form controls, `<option>`, and radio groups.
- **Explicit CSS strings**: Numeric style values are rejected by TypeScript to prevent accidental `px` suffixes on unitless CSS properties.
- **Deterministic tests & fail-fast dev guards**: Duplicate keys, outer-scope leaks, post-setup scope mutations, `aria-*` boolean attributes, raw control-flow fragments, async `setup`, and invalid `el()` / `svg()` inputs throw immediately in development builds (pruned to 0 B in production). Pair `flush()` from `@embra/reactivity` with `trackLeaks()` / `formatTree()` from `@embra/disposable/debug`.

## Documentation

Full API documentation is available at [embrajs.github.io/dom](https://embrajs.github.io/dom).

## License

MIT @ [embrajs](https://github.com/embrajs)
