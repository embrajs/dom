import { type DisposableLike, type Disposer, type Scope, scope } from "@embra/disposable";
import { isReadable, isWritable, type Readable } from "@embra/reactivity";
import { listen } from "./listen";
import type { AttrValue, BindSpec, ClassListInput, MaybeReadable, StyleValue } from "./types";
import { assertNotOuterScope, NOOP } from "./utils";

function splitTokens(str: string): string[] {
  const trimmed = str.trim();
  return trimmed ? trimmed.split(/\s+/) : [];
}

function bindMaybe<T>(value: MaybeReadable<T>, apply: (val: T) => void, s: Scope): void {
  if (isReadable(value)) {
    __DEV__ && assertNotOuterScope(s);
    s.use(value.subscribe(apply));
  } else {
    apply(value);
  }
}

function bindRecord<V>(
  input: Readonly<Record<string, MaybeReadable<V>>> | Readable<Readonly<Record<string, V>>>,
  apply: (key: string, value: V | null) => void,
  s: Scope,
): void {
  if (isReadable(input)) {
    __DEV__ && assertNotOuterScope(s);
    let prev: Record<string, any> = {};
    s.use(
      input.subscribe((map) => {
        for (const key in prev) {
          if (!Object.hasOwn(map, key)) {
            apply(key, null);
          }
        }
        for (const key in map) {
          const val = map[key];
          if (!Object.hasOwn(prev, key) || prev[key] !== val) {
            apply(key, val);
          }
        }
        prev = { ...map };
      }),
    );
  } else {
    for (const key in input) {
      bindMaybe(input[key], (v) => apply(key, v), s);
    }
  }
}

function bindClassList(el: Element, input: ClassListInput, s: Scope): void {
  const list = el.classList;
  if (isReadable(input)) {
    __DEV__ && assertNotOuterScope(s);
    let prev = new Set<string>();
    s.use(
      input.subscribe((map) => {
        const next = new Set<string>();
        for (const key in map) {
          if (map[key]) {
            for (const token of splitTokens(key)) {
              next.add(token);
            }
          }
        }
        for (const token of prev) {
          if (!next.has(token)) {
            list.remove(token);
          }
        }
        for (const token of next) {
          if (!prev.has(token)) {
            list.add(token);
          }
        }
        prev = next;
      }),
    );
  } else {
    for (const key in input) {
      const tokens = splitTokens(key);
      if (tokens.length) {
        bindMaybe(
          input[key],
          (active) => {
            for (const token of tokens) {
              list.toggle(token, active);
            }
          },
          s,
        );
      }
    }
  }
}

function bindControl<V>(el: any, prop: "value" | "checked", val: MaybeReadable<V>, s: Scope, ime?: boolean): void {
  if (isReadable(val)) {
    __DEV__ && assertNotOuterScope(s);
    let composing = false;
    if (isWritable(val)) {
      const commit = () => {
        val.set(el[prop]);
        // Snap DOM back if a custom setter (e.g. withSetter) clamped/rejected back to the previous value.
        const current = val.peek();
        if (el[prop] !== current) {
          el[prop] = current;
        }
      };
      const useIme = ime && el.tagName !== "SELECT";
      if (useIme) {
        s.use(
          listen(el, "compositionstart", () => {
            composing = true;
          }),
        );
        s.use(
          listen(el, "compositionend", () => {
            composing = false;
            commit();
          }),
        );
      }
      s.use(
        listen(el, useIme ? "input" : "change", () => {
          if (!composing) {
            commit();
          }
        }),
      );
    }
    s.use(
      val.subscribe(
        (next) => {
          if (!composing && el[prop] !== next) {
            el[prop] = next;
          }
        },
        { sync: true },
      ),
    );
  } else {
    el[prop] = val;
  }
}

/** @internal */
export function bindInto<T extends Element>(el: T, spec: BindSpec<T>, s: Scope): void {
  if (spec.text !== undefined) {
    bindMaybe(
      spec.text,
      (v) => {
        el.textContent = `${v ?? ""}`;
      },
      s,
    );
  }

  if (spec.classList) {
    bindClassList(el, spec.classList, s);
  }

  if (spec.style) {
    const style = (el as unknown as HTMLElement).style;
    bindRecord<StyleValue>(
      spec.style as any,
      (key, value) => {
        const v = value ?? "";
        if (key[0] === "-") {
          style.setProperty(key, v);
        } else {
          (style as any)[key] = v;
        }
      },
      s,
    );
  }

  if (spec.attrs) {
    bindRecord<AttrValue>(
      spec.attrs,
      (key, value) => {
        if (value == null || value === false) {
          el.removeAttribute(key);
        } else {
          el.setAttribute(key, value === true ? "" : String(value));
        }
      },
      s,
    );
  }

  if (spec.props) {
    for (const key in spec.props) {
      bindMaybe(
        (spec.props as any)[key],
        (v) => {
          (el as any)[key] = v;
        },
        s,
      );
    }
  }

  if (spec.value !== undefined) {
    bindControl(el, "value", spec.value, s, true);
  }

  if (spec.checked !== undefined) {
    bindControl(el, "checked", spec.checked, s);
  }

  if (spec.on) {
    for (const eventName in spec.on) {
      const listener = spec.on[eventName];
      if (listener) {
        __DEV__ && assertNotOuterScope(s);
        s.use(listen(el, eventName, listener as EventListener));
      }
    }
  }
}

/** @internal */
export function runRef<T extends Element>(
  el: T,
  ref: ((el: T) => DisposableLike | null | undefined | readonly (DisposableLike | null | undefined)[]) | undefined,
  s: Scope,
): void {
  if (ref) {
    const cleanup = ref(el);
    if (cleanup != null) {
      __DEV__ && assertNotOuterScope(s);
      Array.isArray(cleanup) ? s.useAll(cleanup) : s.use(cleanup as DisposableLike);
    }
  }
}

/**
 * Applies static and fine-grained reactive bindings to an existing DOM element and returns
 * a `Disposer` that cleans up all subscriptions and event listeners created by this call.
 *
 * - Regular `Readable` bindings use `source.subscribe()` (immediate initial write + microtask batching).
 * - Controlled form `value` and `checked` bindings use `{ sync: true }` to keep DOM and state synchronized
 *   without cursor jumps. Passing a `Writable` enables two-way sync, handles IME composition events, and
 *   snaps the DOM back immediately when a custom setter (e.g. `withSetter()`) clamps or rejects input.
 * - `classList`, `style`, and `attrs` each accept either a static map with per-entry `Readable`s or a
 *   whole `Readable` map whose removed entries are cleaned up automatically.
 * - `style` properties accept explicit CSS strings only (no implicit `number -> px` conversion).
 *
 * @param el - Target DOM element to bind.
 * @param spec - Static and reactive bindings to apply.
 * @returns An idempotent `Disposer` function (composes directly into `scope.use(bind(...))`).
 *
 * @example
 * ```ts
 * import { scope } from "@embra/disposable";
 * import { derived, withSetter, writable } from "@embra/reactivity";
 * import { bind } from "@embra/dom";
 *
 * const s = scope();
 * const raw$ = writable("10");
 * const digits$ = withSetter(raw$, (v: string) => raw$.set(v.replace(/\D/g, "")));
 *
 * const input = document.createElement("input");
 * s.use(
 *   bind(input, {
 *     value: digits$,
 *     classList: { empty: derived(raw$, (v) => v.length === 0) },
 *     style: { "--len": derived(raw$, (v) => String(v.length)) },
 *   }),
 * );
 * ```
 *
 * @category Bindings & Events
 */
export function bind<T extends Element>(el: T, spec: BindSpec<T>): Disposer {
  const s = scope();
  bindInto(el, spec, s);
  runRef(el, spec.ref, s);
  if (!s.size) {
    s.dispose();
    return NOOP;
  }
  return s.dispose;
}
