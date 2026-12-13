import type { Disposer } from "@embra/disposable";
import type { Readable, Writable } from "@embra/reactivity";
import { setStyle } from "./shared";
import type { AttrValue, StyleProp, StyleValue, WritableDomProp } from "./types";

const EMPTY_TOKENS: readonly string[] = [];

/**
 * Binds `node.textContent` to a reactive `Readable` (`null` and `undefined` render as `""`;
 * numbers convert via `String()`).
 *
 * Reads `node.textContent` once at setup so SSR/existing DOM matching the initial signal value
 * skips redundant writes and subsequent updates compare in JS without DOM getter crossings.
 * Disposing only unsubscribes and leaves the current text intact.
 *
 * In development builds, throws if `node` is an `Element` containing multiple children or any
 * non-text child (such as an icon element or a control-flow `Comment` anchor) — bind a dedicated
 * `document.createTextNode("")` inside mixed containers instead.
 *
 * @param node - Target `Element` (text-only) or `Text` node.
 * @param value$ - Reactive text source.
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindText(node: Element | Text, value$: Readable<string | number | null | undefined>): Disposer {
  if (
    __DEV__ &&
    node.nodeType === 1 /* ELEMENT_NODE */ &&
    (node.childNodes.length > 1 || (node.firstChild !== null && node.firstChild.nodeType !== 3)) /* TEXT_NODE */
  ) {
    throw new Error(
      "bindText() target Element has non-text or multiple child nodes; setting textContent would destroy them. Bind a dedicated Text node (document.createTextNode('')) instead.",
    );
  }
  let prev = node.textContent;
  return value$.subscribe((v) => {
    const next = v == null ? "" : String(v);
    if (next !== prev) {
      prev = next;
      node.textContent = next;
    }
  });
}

/**
 * Binds a writable DOM property on `el` to a reactive `Readable`, skipping writes when
 * `el[key] === v`.
 *
 * Use `bindProp` for one-way reactive properties such as `disabled`, `hidden`, `open`, `tabIndex`,
 * `indeterminate`, as well as read-only form controls (`bindProp(input, "value", readonly$)`,
 * `bindProp(checkbox, "checked", readonly$)`), `<progress>` (`value`), `<option>` (`value` / `selected`),
 * and `<input type="radio">` groups (`checked`). Equality skipping preserves caret position on
 * read-only inputs and avoids redundant SSR hydration writes.
 *
 * Notes:
 * - For relative URL properties (`a.href`, `img.src`, `iframe.src`), DOM property getters return
 *   resolved absolute URLs; prefer {@link bindAttr} to compare raw attribute strings.
 * - Reading layout-dependent properties (e.g. `scrollTop`) may force a style/layout flush.
 * - Disposing only unsubscribes and does not revert the current DOM property value.
 *
 * @param el - Target DOM element.
 * @param key - Writable DOM property key of `el`.
 * @param value$ - Reactive property value.
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindProp<T extends Element, K extends WritableDomProp<T>>(
  el: T,
  key: K,
  value$: Readable<T[K]>,
): Disposer {
  return value$.subscribe((v) => {
    if ((el as any)[key] !== v) {
      (el as any)[key] = v;
    }
  });
}

/**
 * Binds a DOM attribute on any HTML or SVG `Element` via `setAttribute` / `removeAttribute`.
 *
 * `null`, `undefined`, and `false` remove the attribute; `true` sets `""`; strings and numbers
 * are written as strings. Reads `el.getAttribute(name)` once at setup so matching SSR attributes
 * skip writes and subsequent updates diff in JS. Disposing only unsubscribes without reverting DOM.
 *
 * In development builds, throws if a boolean is passed for an `aria-*` attribute (ARIA attributes
 * require `"true"` / `"false"` strings rather than attribute removal).
 *
 * @param el - Target HTML or SVG element.
 * @param name - Attribute name (e.g. `"data-state"`, `"aria-expanded"`, `"viewBox"`).
 * @param value$ - Reactive attribute value.
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindAttr(el: Element, name: string, value$: Readable<AttrValue>): Disposer {
  let prev = el.getAttribute(name);
  return value$.subscribe((v) => {
    if (__DEV__ && typeof v === "boolean" && name.startsWith("aria-")) {
      throw new TypeError(
        `bindAttr() received boolean ${String(v)} for "${name}". ARIA attributes require string values ("true" / "false"), not booleans.`,
      );
    }
    const next = v == null || v === false ? null : v === true ? "" : String(v);
    if (next !== prev) {
      prev = next;
      if (next === null) {
        el.removeAttribute(name);
      } else {
        el.setAttribute(name, next);
      }
    }
  });
}

/**
 * Binds a single inline CSS property or `--custom-property` on `el.style` to a reactive `Readable`.
 *
 * Only explicit CSS strings are accepted (no implicit `number -> px`); `null`, `undefined`, or `""`
 * clears the property (calling `removeProperty` for `--custom-properties`). Reads the existing inline
 * value once at setup to skip matching SSR writes. Disposing only unsubscribes without reverting DOM.
 *
 * @param el - Target `HTMLElement` or `SVGElement`.
 * @param prop - CamelCase CSS property name or `--custom-property`.
 * @param value$ - Reactive CSS value.
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindStyle(el: HTMLElement | SVGElement, prop: StyleProp, value$: Readable<StyleValue>): Disposer {
  const style = el.style;
  let prev = prop[0] === "-" ? style.getPropertyValue(prop).trim() : ((style as any)[prop] as string);
  return value$.subscribe((v) => {
    const next = v ?? "";
    if (next !== prev) {
      prev = next;
      setStyle(style, prop, next);
    }
  });
}

/**
 * Incrementally synchronizes a whitespace-separated list of dynamic class tokens onto `el.classList`
 * without disturbing static classes (e.g. SSR/Tailwind base classes) or tokens owned by other
 * `bindClass` / `bindClassToggle` bindings.
 *
 * Works on both HTML and SVG elements. Managed tokens must not overlap with static classes or other
 * class bindings on the same element. Disposing only unsubscribes and leaves current classes intact.
 *
 * @param el - Target HTML or SVG element.
 * @param tokens$ - Reactive whitespace-separated class string (or falsy to remove managed tokens).
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindClass(el: Element, tokens$: Readable<string | null | undefined | false>): Disposer {
  const list = el.classList;
  let prev: readonly string[] = EMPTY_TOKENS;
  return tokens$.subscribe((raw) => {
    const trimmed = raw ? raw.trim() : "";
    const next = trimmed ? trimmed.split(/\s+/) : EMPTY_TOKENS;
    for (let i = 0; i < prev.length; i++) {
      const t = prev[i];
      if (!next.includes(t)) {
        list.toggle(t, false);
      }
    }
    for (let i = 0; i < next.length; i++) {
      const t = next[i];
      if (!prev.includes(t)) {
        list.toggle(t, true);
      }
    }
    prev = next;
  });
}

/**
 * Toggles one or more whitespace-separated class tokens on `el.classList` from a reactive boolean
 * signal without affecting other static or dynamic classes.
 *
 * Single-token calls take a zero-allocation fast path; multi-token strings (e.g. Tailwind utility
 * groups like `"bg-blue-500 text-white"`) split once at setup with zero per-update allocations.
 * Managed tokens must not overlap with static classes or other class bindings on the same element.
 * Disposing only unsubscribes and leaves current classes intact.
 *
 * @param el - Target HTML or SVG element.
 * @param token - Non-empty class token or whitespace-separated class tokens.
 * @param active$ - Reactive boolean controlling whether the token(s) are present.
 * @returns A `Disposer` that stops the subscription.
 *
 * @category Bindings
 */
export function bindClassToggle(el: Element, token: string, active$: Readable<boolean | null | undefined>): Disposer {
  const trimmed = token.trim();
  if (__DEV__ && !trimmed) {
    throw new Error("bindClassToggle() requires a non-empty class token.");
  }
  const list = el.classList;
  const tokens = /\s/.test(trimmed) ? trimmed.split(/\s+/) : null;
  return active$.subscribe((v) => {
    const on = Boolean(v);
    if (tokens) {
      for (let i = 0; i < tokens.length; i++) {
        list.toggle(tokens[i], on);
      }
    } else {
      list.toggle(trimmed, on);
    }
  });
}

/**
 * Creates a synchronous two-way controlled `value` binding on `<input>`, `<textarea>`, or `<select>`
 * backed by a `Writable<string, string>`.
 *
 * Features:
 * - Synchronous DOM updates (`{ sync: true }`) that skip equal writes to preserve caret position.
 * - IME composition protection (`compositionstart` / `compositionend`) on `<input>` and `<textarea>`.
 * - Uses `"change"` on `<select>` and `"input"` on text controls.
 * - Immediate DOM snap-back when a custom setter (e.g. `withSetter`) rejects or normalizes input.
 * - Subscribes before attaching DOM listeners so an initial signal error never leaks listeners.
 *
 * For one-way / read-only `Readable` form values, `<progress>`, or `<option>`, use
 * {@link bindProp} (`bindProp(input, "value", readonly$)`). On a `<select>` whose `<option>`s are
 * populated dynamically (e.g. via {@link each}), bind after the options are mounted or re-sync when
 * options change. Disposing unsubscribes and removes DOM listeners without reverting `el.value`.
 *
 * @param el - Target `<input>`, `<textarea>`, or `<select>` element.
 * @param value$ - Two-way `Writable<string, string>` signal.
 * @returns A `Disposer` that stops syncing and removes DOM event listeners.
 *
 * @category Bindings
 */
export function bindValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value$: Writable<string, string>,
): Disposer {
  let active = true;
  let composing = false;
  const sync = (next: string) => {
    if (!composing && el.value !== next) {
      el.value = next;
    }
  };

  const stopSub = value$.subscribe(sync, { sync: true });

  const useIme = el.localName !== "select";
  const event = useIme ? "input" : "change";
  const commit = () => {
    if (!composing) {
      value$.set(el.value);
      if (active) {
        sync(value$.peek());
      }
    }
  };

  let onStart: (() => void) | undefined;
  let onEnd: (() => void) | undefined;
  if (useIme) {
    onStart = () => {
      composing = true;
    };
    onEnd = () => {
      composing = false;
      commit();
    };
    el.addEventListener("compositionstart", onStart);
    el.addEventListener("compositionend", onEnd);
  }
  el.addEventListener(event, commit);

  return () => {
    active = false;
    stopSub();
    el.removeEventListener(event, commit);
    if (onStart) {
      el.removeEventListener("compositionstart", onStart);
      el.removeEventListener("compositionend", onEnd as () => void);
    }
  };
}

/**
 * Creates a synchronous two-way controlled `checked` binding on a checkbox `<input>` backed by a
 * `Writable<boolean, boolean>`.
 *
 * Subscribes with `{ sync: true }` before attaching the `"change"` listener and immediately snaps
 * `el.checked` back when a custom setter (e.g. `withSetter`) rejects a toggle.
 *
 * For one-way / read-only `Readable<boolean>` state or `<input type="radio">` groups (where
 * deselecting a sibling radio does not fire `"change"` on it), use {@link bindProp}
 * (`bindProp(input, "checked", isSelected$)`) paired with {@link listen}. Disposing unsubscribes
 * and removes the `"change"` listener without reverting `el.checked`.
 *
 * @param el - Target checkbox `<input>` element.
 * @param checked$ - Two-way `Writable<boolean, boolean>` signal.
 * @returns A `Disposer` that stops syncing and removes the `"change"` listener.
 *
 * @category Bindings
 */
export function bindChecked(el: HTMLInputElement, checked$: Writable<boolean, boolean>): Disposer {
  let active = true;
  const sync = (next: boolean) => {
    if (el.checked !== next) {
      el.checked = next;
    }
  };

  const stopSub = checked$.subscribe(sync, { sync: true });

  const commit = () => {
    checked$.set(el.checked);
    if (active) {
      sync(checked$.peek());
    }
  };
  el.addEventListener("change", commit);

  return () => {
    active = false;
    stopSub();
    el.removeEventListener("change", commit);
  };
}
