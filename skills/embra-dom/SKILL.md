---

name: embra-dom
description: Build reactive browser DOM interfaces on @embra/reactivity and @embra/disposable using view, createH, h, svg, when, match, each, listen, trackFocus, trackSize, trackPointerDrag, trackDragOver, and mount.
---

# @embra/dom

For exact TypeScript signatures and JSDoc, read `node_modules/@embra/dom/dist/index.d.mts`.

**Not provided** (do not invent or assume): no virtual DOM, no JSX or custom compiler, no `LiveNode` wrapper (every `h(...)` returns a native `HTMLElement`), no `() => T` reactive prop thunks (derive explicitly with `derived()` / `computed()`), no implicit `number -> px` CSS conversion (pass CSS strings), no implicit global `currentScope` stack, no top-down `scope` drilling across components.

## 1. Mental Model, Components & Mounting (`view` / `createH` / `mount`)

- **`view((h) => el, options?)` (default)**: builds a self-owning `View` (`{ el, dispose }`) backed by an internal `@embra/disposable` `Scope` (`h.scope`; optional `ScopeOptions` like `{ name: "Counter" }` for leak reports). Keep **all** component setup inside `view((h) => { ... })` (`const Comp = (props) => view((h) => { ... })`)—do not put setup logic before `view(...)`, so every signal, child `View`, and resource stays inside one scope and `try/catch` cleanup boundary.
- **`Writable<T>` + `withSetter()` (decoupled state contracts)**: controlled components declare only the `Readable<T>` / `Writable<T>` they care about (prefer a single `Writable<T>` over `value` + `onChange` pairs). Callers adapt their own state—converting units, projecting object fields, or clamping/validating writes—at the boundary via `withSetter(derived(...), ...)` with no duplicate state or sync effects.
- **`createH(this.#s)` (imperative `class` widgets)**: use when a widget must expose instance methods/getters alongside `View` (e.g. uncontrolled inputs exposing `.value` / `.reset()`, editors, split panes, canvas stages). The `class` owns `readonly #s = scope()`, exposes `readonly dispose = this.#s.dispose`, and creates a local `const h = createH(this.#s)` to build its DOM. Never pass a parent component's `Scope` into a child component—compose child `View`s instead.
- **Automatic child `View` adoption**: `h(...)`, `view`/`when`/`match`/`each`, and `mount(host, view)` adopt and dispose child `View`s automatically (do not double-register a child `View` with both `h.scope.use(child)` and `h("div", [child])`).
- **`mount(host, target)` (decoupled mounting)**: inserts a `View`, raw `Node`, or falsy target into an `Element` / `DocumentFragment` / `Comment` anchor and returns the single idempotent `unmount` (`ManagedDisposer`, supports `using`, React `useEffect(() => mount(ref.current!, App()), [])`, and auto-detaches from parent scopes on early unmount). Never register `mount(host, root)` back onto the same scope that created `root`; only register `mount(host, childView)` on a parent scope when mounting an independent child `View` (e.g. a portal `h.scope.use(mount(document.body, Dialog()))`).

```ts
import { scope } from "@embra/disposable";
import { derived, type Writable, withSetter, writable } from "@embra/reactivity";
import { createH, mount, type View, view } from "@embra/dom";

// ✅ Default: controlled component declares only the Writable<number> (0..100) it cares about
const PercentSlider = (percent$: Writable<number>) =>
  view((h) => {
    const input$ = withSetter(derived(percent$, String), (v: string) => percent$.set(Number(v)));

    return h("label", { class: "percent-slider" }, [
      h("input", { type: "range", min: "0", max: "100", value: input$ }),
      h("span", [derived(percent$, (p) => `${p}%`)]),
    ]);
  });

// ✅ Imperative / uncontrolled widget class with createH(this.#s)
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

// ✅ Caller keeps opacity$ (0..1) and bridges unit + clamp via withSetter
const App = () =>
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

const unmount = mount(document.body, App());
unmount();
```

## 2. Elements, SVG, Bindings & Events (`h` / `svg` / `listen`)

`h(tag, spec?, children?)` accepts any standard HTML tag (with full `HTMLElementTagNameMap` autocomplete and return type inference) or hyphenated custom element tag (e.g. `"my-widget"`), and returns a native `HTMLElement` directly. For SVG elements, use the stateless top-level **`svg(h, tag, spec?, children?)`** helper: it creates native `SVGElement`s in the SVG namespace bound to `h.scope` with zero extra builder closures, accepts `SVGElementTagNameMap` tags, binds `class` via `setAttribute("class", ...)`, and writes any other top-level key directly via `setAttribute` / `removeAttribute` preserving exact SVG casing (`viewBox`, `d`, `cx`, `cy`, `r`, `fill`, `"stroke-width"`, etc.). `children` accepts a single child or arbitrarily nested static arrays (ignoring `null`/`undefined`/`false`, never nested `Readable`). Use `source$.subscribe(...)` directly when syncing reactive state onto pre-existing DOM nodes like `document.body`.

Every binding option accepts a static value or a `Readable<T>` (never a `() => T` thunk, and never a `Readable` nested inside another `Readable`):

- `class`: sets `el.className` from strings, falsy values (`false`/`null`/`undefined`), boolean token maps (`{ active: active$ }`), and arbitrarily nested arrays (`["btn px-3", variant$, { active: active$ }]`). Static structures may mix single-level `Readable`s anywhere; `Readable<ClassValue>` must return plain values.
- `style`: camelCase CSS properties (`backgroundColor`) or `--custom-properties`, as a per-property map or a `Readable` style map. Explicit CSS strings (`"12px"`, `"50%"`, `"0.5"`), or `null`/`undefined`/`""` to remove.
- `attrs`: per-attribute map or `Readable` attribute map for HTML attributes (`data-*`, `aria-*`, `role`, etc.; `false`/`null`/`undefined` removes; `true` sets `""`; strings/numbers stringify).
- **DOM properties (top-level)**: any writable DOM property of the inferred tag (`id`, `disabled`, `type`, `placeholder`, `href`, `tabIndex`, `hidden`, `indeterminate`, `value`, `checked`, etc.) binds directly on `spec`. On `<input>`, `<textarea>`, and `<select>`, static `value`/`checked` initializes an uncontrolled control; `Readable` binds one-way (`{ sync: true }`); `Writable` (including `withSetter()`) enables synchronous two-way sync with IME handling and custom-setter snap-back (applied after children and other props so `<select>` and `type="checkbox"` work regardless of key order).
- `on`: standard DOM event listeners cleaned up on disposal.
- `ref`: synchronous `(el) => DisposableLike | DisposableLike[] | void` callback run after bindings and children are attached; any returned cleanup(s) register on `h.scope` automatically. Prefer `ref` for element-scoped setup (`listen(...)`, `ResizeObserver`, canvas, third-party widgets) so the DOM tree stays intact and branch cleanups stay bound to `h.scope`.
- `listen(target, type, fn, opts?)`: standalone helper returning a `Disposer` for `window`, `document`, or optioned element listeners (`passive`, `capture`, `once`). Return directly from `ref` for element-scoped listeners, or register via `h.scope.use(listen(...))` (or a standalone `scope()`) for cross-element or non-DOM listeners.
- **Native DOM tracking helpers (tree-shakeable `listen` siblings)**:
  - `trackFocus(el, onChange)`: tracks subtree focus (including Shadow DOM) without child-to-child or same-turn blur/focus flickers; returns `Disposer`.
  - `trackSize(el, onResize, opts?)`: observes element size via a shared `ResizeObserver` bucketed per `box` option, forwarding native `ResizeObserverEntry` with zero wrapper allocations; returns idempotent `Disposer`.
  - `trackPointerDrag(el, { onStart?, onMove, onEnd? })`: element-scoped pointer drag tracking from `pointerdown` (`onStart` returns `false` to reject; `setPointerCapture` with `window` fallback, `pointerId` & `buttons` checks, auto-ends on `pointerup`/`pointercancel`/`lostpointercapture`); returns a single `Disposer` for `ref` without mutating outer scopes.
  - `trackDragOver(target, { onEnter?, onOver?, onLeave?, onDrop? })`: tracks nested-safe HTML5 DnD boundaries (`0 -> 1` enter, `1 -> 0` leave, resets on `drop`/`dragend`; auto-calls `preventDefault` on `dragover` when `onDrop` is set without `onOver`); returns `Disposer`.

```ts
import { derived, withSetter, writable } from "@embra/reactivity";
import { listen, mount, view } from "@embra/dom";

// ✅ Good: explicit Readable values, CSS strings, element-scoped listen() in ref, and decoupled mount()
const DigitsField = () =>
  view((h) => {
    const raw$ = writable("10");
    const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));

    return h("div", { class: "field" }, [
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
    ]);
  });

const unmount = mount(document.body, DigitsField());

// ❌ Bad: () => T thunk instead of Readable<T>
// h("span", () => raw$.value);

// ❌ Bad: numeric style value (no implicit px conversion)
// h("div", { style: { width: 100 } });
```

## 3. Conditional Views & Keyed Lists (`when` / `match` / `each`)

All three return self-owning `View<DocumentFragment>`s (`{ el, dispose }`) and manage child scopes automatically (`scopeOne` / `scopeMap`). Name every branch callback's first parameter `h` to shadow any outer `h`, or return a standalone `View` component directly. Prefer `ref: (el) => ...` on a branch element for element-scoped resources (`listen(...)`, `ResizeObserver`), and use `h.scope` directly for non-element branch resources.

- **`when(source$, (h, value$) => ..., (h) => ...)`**: mounts while `source$` is not `null`, `undefined`, or `false` (`0` and `""` count as present). Subsequent present updates mutate `value$` in place without rebuilding DOM.
- **`match(source$, cases)`** (2 args): matches primitive `string | number` values directly (`(h) => ...`).
- **`match(source$, keyOrFn, cases)`** (3 args): switches branches only when the key changes; same-key updates mutate `value$` in place (`(h, value$) => ...`). Passing a discriminant property name (such as `"status"`) auto-narrows `value$` in every case.
- **`each(source$, keyFn, (h, item$, index$) => ...)`**: accepts `Readable<readonly T[]>` or `ReadonlyReactiveList<T>`. Each key mounts once; untouched DOM nodes stay in place to preserve focus, scroll position, and CSS transitions.

```ts
import { derived, reactiveList, writable } from "@embra/reactivity";
import { each, match, mount, view, when } from "@embra/dom";

const App = () =>
  view((h) => {
    const tab$ = writable<"files" | "search">("files");
    const todos = reactiveList([{ id: "1", title: "Alpha" }]);
    const selected$ = writable<{ id: string; title: string } | null>(null);
    const state$ = writable<{ status: "loading" } | { status: "ready"; count: number }>({ status: "loading" });

    return h("div", { class: "app" }, [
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
  });

// ❌ Bad: skipping the callback's `h` parameter and binding via outer `h`
// Throws immediately in development builds to prevent leaking bindings into the outer scope.
// each(todos, (t) => t.id, (_, todo$) => h("li", derived(todo$, (t) => t.title)));

const unmount = mount(document.body, App());
```

## 4. Testing & Runtime Contracts

- **Deterministic tests**: call `flush()` from `@embra/reactivity` after state writes to drain microtask bindings synchronously, and wrap test runs in `trackLeaks()` from `@embra/disposable/debug` to verify zero leaked scopes after disposal.
- **Dev-only guards (pruned in production)**:
  - Duplicate keys in `each(...)` throw immediately.
  - Calling an outer `h` (including via `svg(outerH, ...)`) to register reactive bindings or child views inside a `view` / `when` / `match` / `each` callback throws immediately.
  - Calling `h(...)`, `svg(h, ...)`, or `h.scope.use()` / `useAll()` / `adopt()` **after** its `view` / `when` / `match` / `each` setup callback has returned (e.g. inside event handlers, timers, `.then()`, or later reactive updates) throws immediately; create a dedicated `scopeOne()` / `scopeSet()` / `scopeMap()` during setup for dynamic post-mount resources (reads like `h.scope.signal` / `h.scope.disposed` remain valid).
