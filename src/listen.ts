import type { Disposer } from "@embra/disposable";

/**
 * Registers a DOM event listener on `target` and returns an idempotent cleanup function
 * that removes it. Composes directly into `@embra/disposable` (`scope.use(listen(...))`).
 *
 * @param target - The DOM `Window`, `Document`, `Element`, or generic `EventTarget`.
 * @param type - The DOM event name.
 * @param listener - Event listener callback or listener object.
 * @param options - Optional capture boolean or `AddEventListenerOptions` (forwarded to both add and remove).
 * @returns A `Disposer` function that removes the registered listener.
 *
 * @example
 * ```ts
 * import { scope } from "@embra/disposable";
 * import { listen } from "@embra/dom";
 *
 * const s = scope();
 * s.use(listen(window, "keydown", (e) => {
 *   if (e.key === "Escape") {
 *     s.dispose();
 *   }
 * }));
 * ```
 *
 * @category Events & Observers
 */
export function listen<K extends keyof WindowEventMap>(
  target: Window,
  type: K,
  listener: (event: WindowEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): Disposer;
/** Registers a typed `Document` event listener and returns a removal disposer. @category Events & Observers */
export function listen<K extends keyof DocumentEventMap>(
  target: Document,
  type: K,
  listener: (event: DocumentEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): Disposer;
/** Registers a typed `HTMLElement` event listener and returns a removal disposer. @category Events & Observers */
export function listen<K extends keyof HTMLElementEventMap>(
  target: HTMLElement,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): Disposer;
/** Registers a typed `SVGElement` event listener and returns a removal disposer. @category Events & Observers */
export function listen<K extends keyof SVGElementEventMap>(
  target: SVGElement,
  type: K,
  listener: (event: SVGElementEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): Disposer;
/** Registers a typed `MediaQueryList` event listener and returns a removal disposer. @category Events & Observers */
export function listen<K extends keyof MediaQueryListEventMap>(
  target: MediaQueryList,
  type: K,
  listener: (event: MediaQueryListEventMap[K]) => void,
  options?: boolean | AddEventListenerOptions,
): Disposer;
/** Registers an event listener on a generic `EventTarget` and returns a removal disposer. @category Events & Observers */
export function listen(
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
): Disposer;
export function listen(
  target: EventTarget,
  type: string,
  listener: ((event: any) => void) | EventListenerObject,
  options?: boolean | AddEventListenerOptions,
): Disposer {
  target.addEventListener(type, listener as EventListenerOrEventListenerObject, options);
  return () => target.removeEventListener(type, listener as EventListenerOrEventListenerObject, options);
}
