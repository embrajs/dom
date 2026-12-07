---

name: embra-dom
description: Build reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using view, createH, h, when, match, each, listen, and mount.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no `LiveNode` wrapper (every `h(...)` returns a native `HTMLElement`), no `() => T` reactive prop thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components.

## 1. Mental Model: Self-Owning `Scope` + Native Real DOM

1. **Prefer function components with `view((h) => el, options?)`** (optional `ScopeOptions` like `{ name: "Counter" }` for leak debugging): `view` creates its own internal `@embra/disposable` `Scope` (accessible as `h.scope`), automatically pairs the returned `Node` (or adopted child `View`) with `dispose`, and disposes cleanly if construction throws.
2. **Use `createH(this.#s)` for stateful `class` widgets** that own their own `readonly #s = scope()` and expose imperative methods/fields (`implements View`). Never pass a parent component's `Scope` down into a child component—compose child components as `View`s instead.
3. `h(tag, spec?, children?)` creates and returns a **real native `HTMLElement`** directly; `view`, `when`, `match`, and `each` return self-owning **`View`**s (`{ el, dispose }`). Parent `h(...)`, `view`/`when`/`match`/`each`, and `mount(host, view)` automatically adopt child `View`s (do not double-register a child `View` with both `h.scope.use(child)` and `h("div", [child])`).
4. `mount(host, target)` is strictly decoupled from DOM construction: it mounts a `View`, raw `Node`, or falsy target and returns an idempotent `ManagedDisposer` (removes mounted nodes, disposes `target` if it is a `View`, supports `using`, and auto-detaches from parent scopes on early unmount). It is the single disposal handle for mounted `View`s—never register `mount(host, root)` back onto the same scope that created `root` (only register `mount(host, childView)` on a parent scope when mounting an independent child `View` such as a portal). Works standalone or directly in React `useEffect(() => mount(ref.current!, App()), [])`.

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
unmount();
```

For complex imperative widgets with methods and private DOM references, implement `View` with `createH(this.#s)`:

```ts
import { scope } from "@embra/disposable";
import { type Writable } from "@embra/reactivity";
import { createH, type View } from "@embra/dom";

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
```

## 2. Elements, Bindings, Events, and Form Inputs

`h(tag, spec?, children?)` takes any standard HTML tag (with full `HTMLElementTagNameMap` autocomplete and return type inference) or custom element tag (e.g. `"my-widget"`). `children` accepts a single child or arbitrarily nested static arrays (ignoring `null`/`undefined`/`false`, never nested `Readable`). Use `listen(target, type, fn, opts?)` (returning `Disposer`) for global/external `EventTarget`s (`window`, `document`) or listeners needing `AddEventListenerOptions` (`passive`, `capture`, `once`)—return it directly from `ref` for element-scoped listeners, or pass it to `h.scope.use(listen(...))` (or a standalone `scope()`) for cross-element or non-DOM listeners. Use `source$.subscribe(...)` directly when syncing reactive state onto pre-existing DOM nodes like `document.body`.

Every binding option accepts a static value or a `Readable<T>` (never a `() => T` thunk, and never a `Readable` nested inside another `Readable`):

- `class`: sets `el.className` from strings, falsy values (`false`/`null`/`undefined`), boolean token maps (`{ active: active$ }`), and arbitrarily nested arrays (`["btn px-3", variant$, { active: active$ }]`). Static structures may mix single-level `Readable`s anywhere; `Readable<ClassValue>` values must return plain values (no nested `Readable`).
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map. Explicit CSS strings (`"12px"`, `"50%"`, `"0.5"`), or `null`/`undefined`/`""` to remove.
- `attrs`: per-attribute map or `Readable` attribute map for HTML attributes (`data-*`, `aria-*`, `role`, etc.; `false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify).
- **DOM properties (top-level)**: any writable DOM property of the inferred tag (`id`, `disabled`, `type`, `placeholder`, `href`, `tabIndex`, `hidden`, `indeterminate`, `value`, `checked`, etc.) is written directly on `spec`. On `<input>`, `<textarea>`, and `<select>`, `value` and `checked` automatically bind synchronously (`{ sync: true }`), applied after children and other props (so `<select>` initial values and `type="checkbox"` work regardless of key order); passing a `Writable` (including `withSetter()`) enables two-way sync with IME composition handling and custom-setter snap-back.
- `on`: event listeners cleaned up on disposal (use `ref: (el) => listen(el, ..., opts)` when `AddEventListenerOptions` like `passive` or `capture` are needed).
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback (runs after bindings and children in `h()`); any returned cleanup or array of cleanups is registered on the active scope. Prefer `ref` for element-scoped imperative setup (`listen(...)`, `ResizeObserver`, canvas, third-party widgets) so the DOM tree stays intact and branch cleanups stay bound to `h.scope`.

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { listen, mount, view } from "@embra/dom";

const raw$ = writable("10");
const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

// ✅ Good: explicit Readable values, CSS strings, element-scoped listen() in ref, and decoupled mount(host, view(...))
const unmount = mount(
  document.body,
  view((h) =>
    h("div", { class: "field" }, [
      h("input", {
        value: digits$,
        class: ["digits", { empty: derived(raw$, (v) => v.length === 0) }],
        style: { width: derived(raw$, (v) => `${Math.max(4, v.length)}ch`), opacity: "1" },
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

// ❌ Bad: () => T thunk instead of Readable<T>
// h("span", () => raw$.value);

// ❌ Bad: numeric style value (no implicit px conversion)
// h("div", { style: { width: 100 } });
```

## 3. Conditional Views and Keyed Lists (`when` / `match` / `each`)

All three are standalone functions returning self-owning `View<DocumentFragment>`s (`{ el, dispose }`) and manage child scopes automatically (`scopeOne` / `scopeMap`). Composing them into `h(...)`, another branch callback, or `mount(host, ...)` adopts and disposes them automatically. Every branch callback receives its own scoped `h` as its **first parameter**—name it `h` to shadow any outer `h` and avoid leaks, or return a self-owning `View` component. Prefer `ref: (el) => ...` on a branch element for element-scoped resources (`listen(...)`, `ResizeObserver`) so cleanups register automatically on the branch scope, and access `h.scope` directly for non-element branch resources.

- **`when(source$, (h, value$) => ..., (h) => ...)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present). Subsequent present updates mutate `value$` in place without rebuilding DOM.
- **`match(source$, cases)`** (2 args): matches primitive `string | number` values directly (`(h) => ...`).
- **`match(source$, keyOrFn, cases)`** (3 args): switches branches only when the key changes; same-key updates mutate `value$` in place (`(h, value$) => ...`). Passing a discriminant property name (such as `"status"`) auto-narrows `value$` in every case.
- **`each(source$, keyFn, (h, item$, index$) => ...)`**: accepts `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`. Each key mounts once; untouched DOM nodes stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { derived, reactiveList, writable } from "@embra/reactivity";
import { each, match, mount, view, when } from "@embra/dom";

const tab$ = writable<"files" | "search">("files");
const todos = reactiveList([{ id: "1", title: "Alpha" }]);
const selected$ = writable<{ id: string; title: string } | null>(null);
const state$ = writable<{ status: "loading" } | { status: "ready"; count: number }>({ status: "loading" });

const unmount = mount(
  document.body,
  view((h) =>
    h("div", { class: "app" }, [
      match(tab$, {
        files: (h) => h("p", "Files"),
        search: (h) => h("p", "Search"),
      }),
      match(state$, "status", {
        loading: (h) => h("p", "Loading..."),
        ready: (h, r$) => h("p", [derived(r$, (r) => `Ready (${r.count})`)]),
      }),
      h("ul", { class: "list" }, [
        each(
          todos,
          (t) => t.id,
          (h, todo$, index$) => h("li", [derived([todo$, index$], (t, i) => `${i}: ${t.title}`)]),
        ),
      ]),
      when(
        selected$,
        (h, sel$) => h("aside", [derived(sel$, (it) => it.title)]),
        (h) => h("aside", "None selected"),
      ),
    ]),
  ),
);

// ❌ Bad: skipping the callback's `h` parameter and binding via outer `h`
// Throws immediately in development builds to prevent leaking bindings into the outer scope.
// each(todos, (t) => t.id, (_, todo$) => h("li", derived(todo$, (t) => t.title)));
```

## 4. Testing and Runtime Contracts

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after state writes to drain microtask bindings synchronously, and wrap test runs in `trackLeaks()` from `@embra/disposable/debug` to verify zero leaked scopes after disposal.
- **Dev-only guards (pruned in production)**:
  - Duplicate keys in `each(...)` throw immediately.
  - Calling an outer `h` to register reactive bindings or child views inside a `view` / `when` / `match` / `each` callback throws immediately.
- **Short-lived overlays inside long-lived components**: use a dedicated `const overlays = h.scope.use(scopeSet())` (or `scopeMap()`) rather than pushing repeatedly created/closed resources directly into a long-lived array `scope()`.
