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

- **Real native DOM, zero framework lock-in**: Build static HTML/SVG skeletons with zero `innerHTML` or bind directly to existing SSR, `<template>`, and Shadow DOM nodes—no virtual DOM, JSX compiler, or node wrappers.
- **Non-destructive fine-grained bindings**: Synchronize text, properties, attributes, styles, incremental class lists, and two-way controlled form inputs (with IME protection and setter snap-back) without clobbering static SSR or Tailwind classes.
- **Deterministic lifecycle and live state preservation**: Compose self-owning views, conditional branches, and keyed lists with automatic error rollback, native `moveBefore` state preservation, and zero-leak disposal trees.
- **Built for AI agents and deterministic tests**: Uniform explicit naming, compile-time guards against misuse, fast-failing development checks, synchronous tests via `flush()` and `trackLeaks()`, and a bundled `llms.txt` reference.

![export size](https://embrajs.github.io/dom/assets/export-size.svg)

## Install

```sh
npm add @embra/dom @embra/reactivity @embra/disposable
```

| Module                   | Exports                                                                                                     | Peer Runtime Deps                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Elements**             | `el`, `svg`                                                                                                 | None                                                                                  |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClass`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                                  |
| **Views & Control Flow** | `view`, `when`, `match`, `each`, `mount`, `isView`                                                          | `@embra/disposable` (`view`, `mount`) + `@embra/reactivity` (`when`, `match`, `each`) |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                                    | None                                                                                  |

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
import { bindProp, bindText, el, listen, mount, view } from "@embra/dom";

const Counter = () =>
  view((s) => {
    const count$ = writable(0);
    const disabled$ = derived(count$, (n) => n >= 10);

    const countText = document.createTextNode("");
    const btn = el("button", "+1");

    s.useAll([
      bindText(countText, count$),
      bindProp(btn, "disabled", disabled$),
      listen(btn, "click", () => count$.update((n) => n + 1)),
    ]);

    return el("div", { className: "counter" }, el("span", "Count: ", countText), btn);
  });

const unmount = mount(document.body, Counter());

// Removes <div> from document.body and disposes Counter's scope (subscriptions + listeners)
unmount();
```

### Static Elements (`el` / `svg`)

`el(tag, props?, ...children)` and `svg(tag, attrs?, ...children)` create plain native `HTMLElement` and `SVGElement` trees with zero reactivity, zero `Scope`, and zero `innerHTML`. Falsy children (`null`, `undefined`, `false`) are skipped while `0` is preserved. In `el()`, `value` and `checked` are applied after regular props and children so `<select value>`, `{ checked: true, type: "checkbox" }`, and `<input type="range" value max>` initialize cleanly in any key order.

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

### Fine-Grained Bindings (`bind*`)

Every binding takes a real native DOM target and returns a `Disposer`. Disposing unsubscribes and removes DOM listeners without reverting the current DOM value.

- `bindText(node, value$)`: updates `node.textContent` on `Element` or `Text` with setup caching to skip matching SSR writes.
- `bindProp(el, key, value$)`: writes writable DOM properties with equality skipping (`disabled`, `open`, `hidden`, read-only `<input>` / `<option>`, `<input type="radio">`).
- `bindAttr(el, name, value$)`: sets/removes HTML or SVG attributes (`false`/`null`/`undefined` removes; `true` sets `""`). Use `bindAttr(progress, "value", percent$)` to distinguish 0% (`0`) from indeterminate progress (`null`).
- `bindStyle(el, prop, value$)`: binds a single camelCase CSS property or `--custom-property` (explicit CSS strings only).
- `bindClass(el, tokens$)` & `bindClassToggle(el, token, active$)`: incrementally toggle tokens on `el.classList` (HTML & SVG, supporting multi-token Tailwind groups) without clobbering unrelated classes. Keep managed tokens disjoint from static classes and other bindings.
- `bindValue(el, value$)` & `bindChecked(el, checked$)`: strictly `Writable`-backed synchronous two-way bindings on `<input>`, `<textarea>`, and `<select>` with IME protection and `withSetter` snap-back.

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { bindClassToggle, bindStyle, bindValue, el, listen, mount, view } from "@embra/dom";

const DigitsField = () =>
  view((s) => {
    const raw$ = writable("10");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

    const input = el("input", { className: "digits", type: "text", placeholder: "Digits only" });
    s.useAll([
      bindValue(input, digits$),
      bindClassToggle(
        input,
        "empty",
        derived(raw$, (v) => v.length === 0),
      ),
      bindStyle(
        input,
        "--chars",
        derived(raw$, (v) => String(v.length)),
      ),
      listen(window, "keydown", (e) => {
        if (e.key === "Escape") {
          raw$.set("");
          input.focus();
        }
      }),
    ]);

    return el("div", { className: "field" }, input);
  });

const unmount = mount(document.body, DigitsField());
```

### Views & Control Flow (`view` / `when` / `match` / `each` / `mount`)

`view((s) => root, options?)` creates a self-owning `View` (`{ el, dispose }`) with a `ViewScope` (`s`). Use `s.view(child)` to adopt any child `View` (`Child()`, `when`, `match`, `each`) and inline its native DOM node, and `s.use(...)` / `s.useAll([...])` for `Disposer`s and stateful `class` widgets.

- `when(source$, (s, value$) => ..., fallback?)`: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` stay mounted), updating `value$` in place without rebuilding DOM.
- `match(key$, cases)` / `match(source$, key, cases)`: switches on primitive keys or tagged union discriminants (both clear the branch on `null`/`undefined`) and narrows `value$` per case.
- `each(source$, keyFn, (s, item$, index$) => ...)`: renders any `Readable<Iterable<T>>` (arrays, `ReactiveList.$`, `ReactiveSet.$`, `ReactiveMap.$`), reusing per-key DOM nodes and using native `moveBefore` when available. Each row needs a stable root. Wrap nested control flow in an element such as `el("li", s.view(when(...)))`.

```ts
import { derived, reactiveList, writable } from "@embra/reactivity";
import { bindText, each, el, match, mount, view, when } from "@embra/dom";

type LoadState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

const App = () =>
  view((s) => {
    const tab$ = writable<"files" | "search" | null>("files");
    const state$ = writable<LoadState>({ status: "loading" });
    const todos = s.use(reactiveList([{ id: "a", title: "Write tests" }]));
    const selected$ = writable<{ id: string; title: string } | null>(null);

    return el(
      "section",
      { className: "app" },
      s.view(
        match(tab$, {
          files: () => el("div", { className: "tab" }, "Files"),
          search: () => el("div", { className: "tab" }, "Search"),
        }),
      ),
      s.view(
        match(state$, "status", {
          loading: () => el("p", "Loading..."),
          error: (ms, err$) => {
            const p = el("p", { className: "error" });
            ms.use(
              bindText(
                p,
                derived(err$, (e) => e.message),
              ),
            );
            return p;
          },
          ready: (ms, r$) => {
            const p = el("p");
            ms.use(
              bindText(
                p,
                derived(r$, (r) => `${r.count} items`),
              ),
            );
            return p;
          },
        }),
      ),
      el(
        "ul",
        { className: "list" },
        s.view(
          each(
            todos.$,
            (t) => t.id,
            (rs, todo$, index$) => {
              const li = el("li");
              rs.use(
                bindText(
                  li,
                  derived([todo$, index$], (t, i) => `${i + 1}. ${t.title}`),
                ),
              );
              return li;
            },
          ),
        ),
      ),
      s.view(
        when(
          selected$,
          (ws, item$) => {
            const aside = el("aside");
            ws.use(
              bindText(
                aside,
                derived(item$, (item) => item.title),
              ),
            );
            return aside;
          },
          () => el("aside", "Select an item"),
        ),
      ),
    );
  });

const unmount = mount(document.body, App());
```

#### Keeping the DOM tree together

When you need a reference to a nested element, assign it where it appears in the tree. The assignment gives `el()` the same node you can later bind or focus.

```ts
import { bindValue, el, listen, view } from "@embra/dom";
import { writable } from "@embra/reactivity";

export const SearchField = () =>
  view((s) => {
    const query$ = writable("");
    let input: HTMLInputElement;

    const root = el(
      "div",
      { className: "search-field" },
      el("label", "Search ", (input = el("input", { type: "search" }))),
      clearButton(),
    );

    s.use(bindValue(input, query$));
    return root;

    function clearButton() {
      const button = el("button", { type: "button" }, "Clear");
      s.use(
        listen(button, "click", () => {
          query$.set("");
          input.focus();
        }),
      );
      return button;
    }
  });
```

`clearButton()` keeps the button and its listener together. It runs during setup and returns a native button, so the listener and input binding share the same scope. Use a child `view()` with `s.view()` when the child needs its own lifetime.

### Events & Observers (`listen` / `track*`)

- `listen(target, type, fn, opts?)`: typed event listener cleanup.
- `trackFocus(el, onChange)`: flicker-free subtree focus tracking (including Shadow DOM).
- `trackSize(el, onResize, opts?)`: shared per-`box` `ResizeObserver` delivering native `ResizeObserverEntry`. Disposing a subscription cancels pending callbacks in the current delivery.
- `trackPointerDrag(el, { onStart?, onMove, onEnd? })`: element-scoped pointer-capture drag tracking.
- `trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`: nested-safe HTML5 drag-and-drop boundary tracking.

## Environments

### Vanilla & Class Widgets

Stateful widgets that expose methods alongside their `View` own an `@embra/disposable` `scope()` directly and compose into parent views via `s.use(...)`:

```ts
import { scope } from "@embra/disposable";
import { bindValue, el, listen, mount, type View, view } from "@embra/dom";
import { writable } from "@embra/reactivity";

class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$ = writable("")) {
    this.#input = el("input", { type: "search" });
    this.el = el("div", { className: "search-box" }, this.#input);
    this.#s.use(bindValue(this.#input, query$));
  }

  reset() {
    this.#input.value = "";
    this.#input.dispatchEvent(new Event("input"));
    this.#input.focus();
  }
}

const Toolbar = () =>
  view((s) => {
    const search = s.use(new SearchBox());
    const clear = el("button", "Clear");
    s.use(listen(clear, "click", () => search.reset()));
    return el("header", search.el, clear);
  });

const unmount = mount(document.body, Toolbar());
```

### SSR / Astro / `<template>`

Enhance server-rendered HTML directly without rebuilding DOM or disturbing static classes:

```ts
import { scope } from "@embra/disposable";
import { writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen } from "@embra/dom";

const btn = document.querySelector<HTMLButtonElement>("[data-counter]")!;
const count$ = writable(Number(btn.textContent));

const s = scope([
  bindText(btn, count$),
  bindClassToggle(btn, "bg-blue-600 text-white", count$),
  listen(btn, "click", () => count$.update((n) => n + 1)),
]);
```

### Web Components

Build static Shadow DOM once in `constructor()` and tie reactive bindings to `connectedCallback()` / `disconnectedCallback()` via `scopeOne()`:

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

- **Explicit `Readable` / `Writable` only**: Bindings never accept `() => T` thunks or wrap values in `Proxy`; derive with `derived()` / `computed()`.
- **Strict one-way vs two-way form contracts**: `bindValue` and `bindChecked` require `Writable` so read-only `Readable` boundaries cannot be silently mutated; use `bindProp` for read-only form controls, `<option>`, and radio groups.
- **Explicit CSS strings**: Numeric style values are rejected by TypeScript to prevent accidental `px` suffixes on unitless CSS properties.
- **Deterministic tests & fail-fast dev guards**: Duplicate keys, outer-scope leaks, post-setup scope mutations, `aria-*` boolean attributes, raw control-flow fragments, and invalid `el()` / `svg()` inputs throw immediately in development builds. Pair `flush()` from `@embra/reactivity` with `trackLeaks()` / `formatTree()` from `@embra/disposable/debug`.

## Documentation

Full API documentation is available at [embrajs.github.io/dom](https://embrajs.github.io/dom).

## License

MIT @ [embrajs](https://github.com/embrajs)
