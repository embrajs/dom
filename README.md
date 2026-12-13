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
- **Scoped HTML builders**: Keep markup, reactive values, and event handlers together while the owning view deterministically releases subscriptions and listeners on disposal.
- **Stable branches and keyed lists**: Preserve DOM and local state as records change, using native `moveBefore` on connected rows where supported.
- **Built for AI agents and deterministic tests**: Uniform explicit naming, compile-time guards against misuse, fast-failing development checks, synchronous tests via `flush()` and `trackLeaks()`, and a bundled `llms.txt` reference.

![export size](https://embrajs.github.io/dom/assets/export-size.svg)

## Install

```sh
npm add @embra/dom @embra/reactivity @embra/disposable
```

| Module                   | Exports                                                                                        | Peer Runtime Deps                                                                  |
| ------------------------ | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Elements**             | `el`, `svg`                                                                                    | None                                                                               |
| **Bindings**             | `bindText`, `bindProp`, `bindAttr`, `bindStyle`, `bindClassToggle`, `bindValue`, `bindChecked` | None                                                                               |
| **Views & Control Flow** | `isView`, `mount`, `cls`, `view`, `viewScope`, `when`, `match`, `each`                         | None for `isView`, disposable for `mount`, reactivity for `cls`, both for the rest |
| **Events & Observers**   | `listen`, `trackFocus`, `trackSize`, `trackPointerDrag`, `trackDragOver`                       | None                                                                               |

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
    const h = s.getH();
    const count$ = s.use(writable(0));
    const full$ = s.use(derived(count$, (n) => n >= 10));
    return h(
      "div",
      { className: cls("counter", { full: full$ }) },
      h("span", "Count: ", count$),
      h(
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

- `s.h(tag, props?, ...children)` creates a native HTML element. Use `const h = s.getH()` for a local alias. Destructuring `s.h` loses its receiver.
- Pass constants or signals to writable properties, `className`, individual `attrs` and `style` entries, and text children. Nested arrays flatten recursively at creation time (later mutations do not update the DOM). Use `when`, `match` or `each` for changing structure.
- `on` takes fixed event handlers. Use `setup(node, s)` for listener options and custom behavior. It runs synchronously after children, `value` and `checked`. Its return value is ignored. Register every resource with `s.use` as soon as you create it.
- `value` and `checked` only update on signal delivery. For two-way editing, use `setup: (node, s) => s.use(bindValue(node, query$))` or `bindChecked` instead of setting the same property.
- `cls("btn", variant$, { active: active$ })` combines strings, nested arrays and class switches. Static inputs produce a string and signals produce a lazy computed. Whole-class writes replace every token. Use `bindClassToggle` for disjoint state classes on an existing element.
- Call components directly and adopt each result immediately with `h(Child())`. This protects earlier siblings if a later child throws. Inside a branch or row use its own scope. A class widget can own `viewScope()` and must dispose it on construction failure and teardown.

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
- `bindClassToggle(el, token, active$)`: incrementally toggle tokens on `el.classList` (HTML & SVG, supporting multi-token Tailwind groups) without clobbering unrelated classes. Keep managed tokens disjoint from static classes and other bindings.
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

`view((s) => root, options?)` creates a self-owning `View` (`{ el, dispose }`) with a `ViewScope` (`s`). Use `s.h(child)` to adopt any child `View` (`Child()`, `when`, `match`, `each`) and inline its native DOM node, and `s.use(...)` / `s.useAll([...])` for `Disposer`s and stateful `class` widgets.

- `when(source$, (s, value$) => ..., fallback?)`: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` stay mounted), updating `value$` in place without rebuilding DOM.
- `match(source$, (s, value) => ...)` receives each distinct value, including `null` and `undefined`. It rebuilds on SameValueZero changes, including new object references.
- `match(source$, "status", cases)` keeps the current branch and updates its narrowed signal while the status stays the same. A missing case or nullish source clears the branch.
- `each(source$, keyFn, (s, item$, index$) => ...)`: renders any `Readable<Iterable<T>>` (arrays, `ReactiveList.$`, `ReactiveSet.$`, `ReactiveMap.$`), reusing per-key DOM nodes and using native `moveBefore` when available. Each row needs a stable root. Wrap nested control flow in an element such as `row.h("li", row.h(when(...)))`.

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
        match(tab$, (s, tab) => {
          if (tab === "search") {
            return s.h("input", {
              type: "search",
              setup: (node, owner) => owner.use(bindValue(node, query$)),
            });
          }
          return s.h(
            "ul",
            s.h(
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
          loading: (s) => s.h("p", "Loading…"),
          ready: (s, data$) => s.h("h2", s.use(derived(data$, (data) => data.title))),
        }),
      ),
      h(when(s.use(derived(query$, (q) => q || null)), (s, q$) => s.h("p", "Query: ", q$))),
    );
  });
}
```

### Events & Observers (`listen` / `track*`)

- `listen(target, type, fn, opts?)`: typed event listener cleanup.
- `trackFocus(el, onChange)`: flicker-free subtree focus tracking (including Shadow DOM).
- `trackSize(el, onResize, opts?)`: shared per-`box` `ResizeObserver` delivering native `ResizeObserverEntry`. Disposing a subscription cancels pending callbacks in the current delivery.
- `trackPointerDrag(el, { onStart?, onMove, onEnd? })`: element-scoped pointer-capture drag tracking.
- `trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`: nested-safe HTML5 drag-and-drop boundary tracking.

## Environments

### Vanilla & Class Widgets

Use `viewScope()` when a widget owns its lifetime and exposes methods.

```ts
import { bindValue, mount, type View, view, viewScope } from "@embra/dom";
import { writable } from "@embra/reactivity";

class SearchBox implements View<HTMLDivElement> {
  readonly #s = viewScope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$ = writable("")) {
    try {
      this.#input = this.#s.h("input", {
        type: "search",
        setup: (node, s) => s.use(bindValue(node, query$)),
      });
      this.el = this.#s.h("div", { className: "search-box" }, this.#input);
    } catch (error) {
      this.dispose();
      throw error;
    }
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
    const clear = s.h("button", { on: { click: () => search.reset() } }, "Clear");
    return s.h("header", search.el, clear);
  });

const unmount = mount(document.body, Toolbar());
```

### SSR / Astro / `<template>`

Enhance server-rendered HTML directly without rebuilding DOM or disturbing static classes:

```ts
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { bindClassToggle, bindText, listen } from "@embra/dom";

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
