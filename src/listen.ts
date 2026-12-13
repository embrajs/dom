import type { Disposer } from "@embra/disposable";

type TypedListener<T extends EventTarget, Events> = <K extends keyof Events>(
  target: T,
  type: K,
  listener: (event: Events[K]) => void,
  options?: boolean | AddEventListenerOptions,
) => Disposer;

type GenericListener = (
  target: EventTarget,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
) => Disposer;

type Listen = TypedListener<Window, WindowEventMap> &
  TypedListener<Document, DocumentEventMap> &
  TypedListener<HTMLElement, HTMLElementEventMap> &
  TypedListener<SVGElement, SVGElementEventMap> &
  TypedListener<MediaQueryList, MediaQueryListEventMap> &
  TypedListener<AbortSignal, AbortSignalEventMap> &
  TypedListener<VisualViewport, VisualViewportEventMap> &
  TypedListener<ShadowRoot, ShadowRootEventMap> &
  TypedListener<WebSocket, WebSocketEventMap> &
  TypedListener<EventSource, EventSourceEventMap> &
  GenericListener;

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
 * @function
 * @category Events & Observers
 */
export const listen: Listen = (
  target: EventTarget,
  type: string,
  listener: ((event: any) => void) | EventListenerObject,
  options?: boolean | AddEventListenerOptions,
) => {
  target.addEventListener(type, listener, options);
  return () => target.removeEventListener(type, listener, options);
};
