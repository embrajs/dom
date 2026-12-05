---

name: embra-dom
description: Build reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using dom(s), h, h.when, h.match, h.each, bind, listen, and mount.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no `LiveNode` wrapper (every `h(...)` returns a native `HTMLElement`), no `() => T` reactive prop thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components.

## 1. Mental Model: Self-Owning `Scope` + Native Real DOM

1. Each component creates its own `const s = scope()` (array-backed LIFO `Scope` from `@embra/disposable`, or `scopeSet()` when dynamic per-item removal is needed) and `const h = dom(s)`.
2. `h(selector, spec?, children?)` creates and returns a **real native `HTMLElement`** directly; `h.when`, `h.match`, and `h.each` return **native `DocumentFragment`s**.
3. Components return `{ el: root, dispose: s.dispose }` (`View`). Parent `h(...)`, `h.when`/`h.match`/`h.each`, and `mount(host, view)` automatically adopt child `View`s (do not double-register a child `View` with both `s.use(child)` and `h("div", [child])`).
4. `mount(host, target)` returns an idempotent `Disposer` (removes mounted nodes and disposes `target` if it is a `View`). Works standalone or directly in React `useEffect(() => mount(ref.current!, App()), [])`.

```ts
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { dom, mount, type View } from "@embra/dom";

function Counter(): View<HTMLDivElement> {
  const s = scope();
  const h = dom(s);
  const count$ = writable(0);

  const root = h("div.counter", [
    h("span", ["Count: ", count$]),
    h(
      "button",
      {
        props: { disabled: derived(count$, (n) => n >= 10) },
        on: { click: () => count$.update((n) => n + 1) },
      },
      "+1",
    ),
  ]);

  return { el: root, dispose: s.dispose };
}

const unmount = mount(document.body, Counter());
unmount();
```

## 2. Selectors, Bindings, Events, and Form Inputs

`h(selector, spec?, children?)` parses `[tag][#id][.class...]` (empty tag defaults to `div`) and infers the exact `HTMLElementTagNameMap` type. Use standalone `bind(existingEl, spec)` and `listen(target, type, fn, opts?)` (both returning `Disposer`) for pre-existing DOM nodes like `document.body` or `window`.

Every binding option accepts a static value or a `Readable<T>` (never a `() => T` thunk):

- `text`: `el.textContent` (`null` / `undefined` -> `""`).
- `classList`: token-level `el.classList` toggle map (`{ tokens: boolean | Readable<boolean> }` or `Readable<Record<string, boolean>>`). Supports whitespace-separated token keys and never removes selector or unrelated classes.
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map. Explicit CSS strings (`"12px"`, `"50%"`, `"0.5"`), or `null`/`undefined`/`""` to remove.
- `attrs`: per-attribute map or `Readable` attribute map (`false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify).
- `props`: typed DOM properties (`disabled`, `hidden`, `tabIndex`, `indeterminate`, `className`).
- `value` / `checked`: synchronous (`{ sync: true }`). Passing a `Writable` (including `withSetter()`) enables two-way sync, handles IME composition, uses `change` on `<select>`, and snaps DOM back when a custom setter clamps or rejects input.
- `on`: event listeners cleaned up on disposal.
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback (runs after bindings and children in `h()`); any returned cleanup or array of cleanups is registered on the active scope. Use `ref` for inline imperative setup (`ResizeObserver`, canvas, third-party widgets), and use direct `(input = h(...))` assignment for capturing variables without `!`.

```ts
import { scope } from "@embra/disposable";
import { derived, withSetter, writable } from "@embra/reactivity";
import { bind, dom, listen } from "@embra/dom";

const s = scope();
const h = dom(s);
const raw$ = writable("10");
const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

let input: HTMLInputElement;
// ✅ Good: explicit Readable values, CSS strings, and direct native HTMLElement assignment
const root = h("div.field", [
  (input = h("input.digits", {
    value: digits$,
    classList: { empty: derived(raw$, (v) => v.length === 0) },
    style: { width: derived(raw$, (v) => `${Math.max(4, v.length)}ch`), opacity: "1" },
  })),
]);

// Standalone bind() and listen() return Disposer for pre-existing DOM / window
s.useAll([
  bind(document.body, { attrs: { "data-ready": true } }),
  listen(window, "keydown", (e) => {
    if (e.key === "Escape") {
      raw$.set("");
      input.focus();
    }
  }),
]);

// ❌ Bad: () => T thunk instead of Readable<T>
// h("span", { text: () => raw$.value });

// ❌ Bad: numeric style value (no implicit px conversion)
// h("div", { style: { width: 100 } });
```

## 3. Conditional Views and Keyed Lists (`h.when` / `h.match` / `h.each`)

All three return native `DocumentFragment`s and manage child scopes automatically (`scopeOne` / `scopeMap`). Always use the callback's own `h` parameter `(value$, h, ...)` for inline reactive elements—or return a self-owning `View` component. Access `h.scope` inside an inline branch when attaching imperative resources (e.g. `ResizeObserver` or `listen(window, ...)`).

- **`h.when(source$, (value$, h) => ..., (h) => ...)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present). Subsequent present updates mutate `value$` in place without rebuilding DOM.
- **`h.match(source$, cases)`** (2 args): matches primitive `string | number` values directly (`(h) => ...`).
- **`h.match(source$, keyOrFn, cases)`** (3 args): switches branches only when the key changes; same-key updates mutate `value$` in place. Passing a discriminant property name (such as `"status"`) auto-narrows `value$` in every case.
- **`h.each(source$, keyFn, (item$, h, index$) => ...)`**: accepts `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`. Each key mounts once; untouched DOM nodes stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { scope } from "@embra/disposable";
import { derived, reactiveList, writable } from "@embra/reactivity";
import { dom, mount } from "@embra/dom";

const s = scope();
const h = dom(s);
const tab$ = writable<"files" | "search">("files");
const todos = reactiveList([{ id: "1", title: "Alpha" }]);
const selected$ = writable<{ id: string; title: string } | null>(null);
const state$ = writable<{ status: "loading" } | { status: "ready"; count: number }>({ status: "loading" });

const root = h("div.app", [
  h.match(tab$, {
    files: (bh) => bh("p", "Files"),
    search: (bh) => bh("p", "Search"),
  }),
  h.match(state$, "status", {
    loading: (_s$, bh) => bh("p", "Loading..."),
    ready: (r$, bh) => bh("p", [derived(r$, (r) => `Ready (${r.count})`)]),
  }),
  h("ul.list", [
    h.each(
      todos,
      (t) => t.id,
      (todo$, rh, index$) => rh("li", [derived([todo$, index$], (t, i) => `${i}: ${t.title}`)]),
    ),
  ]),
  h.when(
    selected$,
    (sel$, bh) => bh("aside", [derived(sel$, (it) => it.title)]),
    (fh) => fh("aside", "None selected"),
  ),
]);

// ❌ Bad: calling outer `h` with reactive bindings inside h.when / h.match / h.each
// Throws immediately in development builds to prevent leaking bindings into the outer scope.
// h.each(todos, (t) => t.id, (todo$) => h("li", { text: derived(todo$, (t) => t.title) }));

s.use(mount(document.body, root));
```

## 4. Testing and Runtime Contracts

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after state writes to drain microtask bindings synchronously, and wrap test runs in `trackLeaks()` from `@embra/disposable/debug` to verify zero leaked scopes after disposal.
- **Dev-only guards (pruned in production)**:
  - Invalid selector strings in `h(...)` throw immediately.
  - Duplicate keys in `h.each(...)` throw immediately.
  - Calling an outer `h` to register reactive bindings or dynamic regions inside a `h.when` / `h.match` / `h.each` callback throws immediately.
- **Short-lived overlays inside long-lived components**: use a dedicated `const overlays = s.use(scopeSet())` (or `scopeMap()`) rather than pushing repeatedly created/closed resources directly into a long-lived array `scope()`.
