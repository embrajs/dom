---

name: embra-dom
description: Build reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using dom(s), h, when, match, each, listen, and mount.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no `LiveNode` wrapper (every `h(...)` returns a native `HTMLElement`), no `() => T` reactive prop thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components.

## 1. Mental Model: Self-Owning `Scope` + Native Real DOM

1. Each component creates its own `const s = scope()` (array-backed LIFO `Scope` from `@embra/disposable`, or `scopeSet()` when dynamic per-item removal is needed) and `const h = dom(s)`.
2. `h(tag, spec?, children?)` creates and returns a **real native `HTMLElement`** directly; `when`, `match`, and `each` return self-owning **`View<DocumentFragment>`**s (`{ el, dispose }`).
3. Components return `{ el: root, dispose: s.dispose }` (`View`). Parent `h(...)`, `when`/`match`/`each`, and `mount(host, view)` automatically adopt child `View`s (do not double-register a child `View` with both `s.use(child)` and `h("div", [child])`).
4. `mount(host, target)` returns an idempotent `ManagedDisposer` (removes mounted nodes, disposes `target` if it is a `View`, supports `using`, and auto-detaches from parent scopes on early unmount). Works standalone or directly in React `useEffect(() => mount(ref.current!, App()), [])`.

```ts
import { scope } from "@embra/disposable";
import { derived, writable } from "@embra/reactivity";
import { dom, mount, type View } from "@embra/dom";

function Counter(): View<HTMLDivElement> {
  const s = scope();
  const h = dom(s);
  const count$ = writable(0);

  const root = h("div", { class: "counter" }, [
    h("span", ["Count: ", count$]),
    h(
      "button",
      {
        disabled: derived(count$, (n) => n >= 10),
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

## 2. Elements, Bindings, Events, and Form Inputs

`h(tag, spec?, children?)` takes any standard HTML tag (with full `HTMLElementTagNameMap` autocomplete and return type inference) or custom element tag (e.g. `"my-widget"`). `children` accepts a single child or arbitrarily nested static arrays (ignoring `null`/`undefined`/`false`, never nested `Readable`). Use `listen(target, type, fn, opts?)` (returning `Disposer`) for global or external `EventTarget`s like `window` or `document`, and `source$.subscribe(...)` directly when syncing reactive state onto pre-existing DOM nodes like `document.body`.

Every binding option accepts a static value or a `Readable<T>` (never a `() => T` thunk, and never a `Readable` nested inside another `Readable`):

- `class`: sets `el.className` from strings, falsy values (`false`/`null`/`undefined`), boolean token maps (`{ active: active$ }`), and arbitrarily nested arrays (`["btn px-3", variant$, { active: active$ }]`). Static structures may mix single-level `Readable`s anywhere; `Readable<ClassValue>` values must return plain values (no nested `Readable`).
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map. Explicit CSS strings (`"12px"`, `"50%"`, `"0.5"`), or `null`/`undefined`/`""` to remove.
- `attrs`: per-attribute map or `Readable` attribute map for HTML attributes (`data-*`, `aria-*`, `role`, etc.; `false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify).
- **DOM properties (top-level)**: any writable DOM property of the inferred tag (`id`, `disabled`, `type`, `placeholder`, `href`, `tabIndex`, `hidden`, `indeterminate`, `value`, `checked`, etc.) is written directly on `spec`. On `<input>`, `<textarea>`, and `<select>`, `value` and `checked` automatically bind synchronously (`{ sync: true }`), applied after children and other props (so `<select>` initial values and `type="checkbox"` work regardless of key order); passing a `Writable` (including `withSetter()`) enables two-way sync with IME composition handling and custom-setter snap-back.
- `on`: event listeners cleaned up on disposal.
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback (runs after bindings and children in `h()`); any returned cleanup or array of cleanups is registered on the active scope. Use `ref` for inline imperative setup (`ResizeObserver`, canvas, third-party widgets), and use direct `(input = h(...))` assignment for capturing variables without `!`.

```ts
import { scope } from "@embra/disposable";
import { derived, withSetter, writable } from "@embra/reactivity";
import { dom, listen } from "@embra/dom";

const s = scope();
const h = dom(s);
const raw$ = writable("10");
const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

let input: HTMLInputElement;
// ✅ Good: explicit Readable values, CSS strings, and direct native HTMLElement assignment
const root = h("div", { class: "field" }, [
  (input = h("input", {
    value: digits$,
    class: ["digits", { empty: derived(raw$, (v) => v.length === 0) }],
    style: { width: derived(raw$, (v) => `${Math.max(4, v.length)}ch`), opacity: "1" },
  })),
]);

// Standalone listen() returns a Disposer for window / document / external targets
s.use(
  listen(window, "keydown", (e) => {
    if (e.key === "Escape") {
      raw$.set("");
      input.focus();
    }
  }),
);

// ❌ Bad: () => T thunk instead of Readable<T>
// h("span", () => raw$.value);

// ❌ Bad: numeric style value (no implicit px conversion)
// h("div", { style: { width: 100 } });
```

## 3. Conditional Views and Keyed Lists (`when` / `match` / `each`)

All three are standalone functions returning self-owning `View<DocumentFragment>`s (`{ el, dispose }`) and manage child scopes automatically (`scopeOne` / `scopeMap`). Composing them into `h(...)`, another branch callback, or `mount(host, ...)` adopts and disposes them automatically. Every branch callback receives its own scoped `h` as its **first parameter**—name it `h` to shadow any outer `h` and avoid leaks, or return a self-owning `View` component. Access `h.scope` inside an inline branch when attaching imperative resources (e.g. `ResizeObserver` or `listen(window, ...)`).

- **`when(source$, (h, value$) => ..., (h) => ...)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present). Subsequent present updates mutate `value$` in place without rebuilding DOM.
- **`match(source$, cases)`** (2 args): matches primitive `string | number` values directly (`(h) => ...`).
- **`match(source$, keyOrFn, cases)`** (3 args): switches branches only when the key changes; same-key updates mutate `value$` in place (`(h, value$) => ...`). Passing a discriminant property name (such as `"status"`) auto-narrows `value$` in every case.
- **`each(source$, keyFn, (h, item$, index$) => ...)`**: accepts `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`. Each key mounts once; untouched DOM nodes stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { scope } from "@embra/disposable";
import { derived, reactiveList, writable } from "@embra/reactivity";
import { dom, each, match, mount, when } from "@embra/dom";

const s = scope();
const h = dom(s);
const tab$ = writable<"files" | "search">("files");
const todos = reactiveList([{ id: "1", title: "Alpha" }]);
const selected$ = writable<{ id: string; title: string } | null>(null);
const state$ = writable<{ status: "loading" } | { status: "ready"; count: number }>({ status: "loading" });

const root = h("div", { class: "app" }, [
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
]);

// ❌ Bad: skipping the callback's `h` parameter and binding via outer `h`
// Throws immediately in development builds to prevent leaking bindings into the outer scope.
// each(todos, (t) => t.id, (_, todo$) => h("li", derived(todo$, (t) => t.title)));

s.use(mount(document.body, root));
```

## 4. Testing and Runtime Contracts

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after state writes to drain microtask bindings synchronously, and wrap test runs in `trackLeaks()` from `@embra/disposable/debug` to verify zero leaked scopes after disposal.
- **Dev-only guards (pruned in production)**:
  - Duplicate keys in `each(...)` throw immediately.
  - Calling an outer `h` to register reactive bindings or child views inside a `when` / `match` / `each` callback throws immediately.
- **Short-lived overlays inside long-lived components**: use a dedicated `const overlays = s.use(scopeSet())` (or `scopeMap()`) rather than pushing repeatedly created/closed resources directly into a long-lived array `scope()`.
