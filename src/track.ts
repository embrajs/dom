import type { Disposer } from "@embra/disposable";
import { listen } from "./listen";
import type { DragOverHandlers, PointerDragHandlers, ResizeCallback } from "./types";

interface ResizeRecord {
  cbs_: ResizeCallback[];
  last_: ResizeObserverEntry | undefined;
}

interface ResizeBucket {
  obs_: ResizeObserver;
  map_: WeakMap<Element, ResizeRecord>;
  count_: number;
}

let resizeBuckets: Record<string, ResizeBucket> | undefined;

function containsNode(root: Element, node: Node | null | undefined): boolean {
  let cur: Node | null | undefined = node;
  while (cur) {
    if (cur === root) {
      return true;
    }
    cur =
      cur.parentNode ?? (cur.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */ ? ((cur as ShadowRoot).host ?? null) : null);
  }
  return false;
}

function getDeepActiveElement(el: Element): Element | null | undefined {
  let active = (el.getRootNode() as Document | ShadowRoot).activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

/**
 * Tracks whether keyboard/DOM focus resides anywhere inside `el` (including Shadow DOM descendants)
 * without emitting spurious blur/focus flickers when focus moves between child elements or recovers
 * within the same microtask turn.
 *
 * Returns a `Disposer` composable directly with `s.use(trackFocus(el, ...))`.
 *
 * @param el - Root element whose subtree focus state is tracked.
 * @param onChange - Invoked whenever subtree focus transitions between `false` and `true`.
 * @returns A `Disposer` function that removes the registered focus listeners.
 *
 * @example
 * ```ts
 * import { writable } from "@embra/reactivity";
 * import { bindClassToggle, el, trackFocus, view } from "@embra/dom";
 *
 * const FieldGroup = () =>
 *   view((s) => {
 *     const focused$ = writable(false);
 *     const root = el("div", el("input"), el("button", "Clear"));
 *     s.useAll([
 *       bindClassToggle(root, "focused", focused$),
 *       trackFocus(root, (f) => focused$.set(f)),
 *     ]);
 *     return root;
 *   });
 * ```
 *
 * @category Events & Observers
 */
export function trackFocus(el: Element, onChange: (focused: boolean) => void): Disposer {
  let focused = containsNode(el, getDeepActiveElement(el));
  let pendingBlur = false;

  const stopIn = listen(el, "focusin", () => {
    pendingBlur = false;
    if (!focused) {
      focused = true;
      onChange(true);
    }
  });

  const stopOut = listen(el, "focusout", (e) => {
    if (!focused) {
      return;
    }
    const next = (e as FocusEvent).relatedTarget as Node | null;
    if (next) {
      if (!containsNode(el, next)) {
        focused = false;
        onChange(false);
      }
      return;
    }
    if (!pendingBlur) {
      pendingBlur = true;
      queueMicrotask(() => {
        if (!pendingBlur) {
          return;
        }
        pendingBlur = false;
        if (!containsNode(el, getDeepActiveElement(el))) {
          focused = false;
          onChange(false);
        }
      });
    }
  });

  return () => {
    pendingBlur = false;
    stopIn();
    stopOut();
  };
}

/**
 * Observes size changes on `el` via a shared `ResizeObserver` bucketed per `box` option,
 * forwarding native `ResizeObserverEntry` objects with zero wrapper allocations.
 *
 * Automatically disconnects and releases the shared observer once the last element in a bucket
 * is unobserved, and delivers the latest cached entry asynchronously when multiple callbacks
 * observe the same `(el, box)` pair. Disposing a subscription also cancels pending callbacks
 * in the current delivery.
 *
 * @param el - Target element to observe.
 * @param onResize - Callback receiving the native `ResizeObserverEntry`.
 * @param options - Optional standard `ResizeObserverOptions` (e.g. `{ box: "border-box" }`).
 * @returns An idempotent `Disposer` function that stops observing `el`.
 *
 * @example
 * ```ts
 * import { writable } from "@embra/reactivity";
 * import { el, trackSize, view } from "@embra/dom";
 *
 * const Panel = () =>
 *   view((s) => {
 *     const width$ = writable(0);
 *     const root = el("div");
 *     s.use(trackSize(root, (entry) => width$.set(entry.contentRect.width)));
 *     return root;
 *   });
 * ```
 *
 * @category Events & Observers
 */
export function trackSize(el: Element, onResize: ResizeCallback, options?: ResizeObserverOptions): Disposer {
  const box = options?.box ?? "content-box";
  const buckets = (resizeBuckets ??= Object.create(null) as Record<string, ResizeBucket>);
  let bucket = buckets[box];
  if (!bucket) {
    const map_ = new WeakMap<Element, ResizeRecord>();
    const obs_ = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const rec = map_.get(entry.target);
        if (!rec) {
          continue;
        }
        rec.last_ = entry;
        const cbs = rec.cbs_;
        if (cbs.length === 1) {
          cbs[0](entry);
        } else {
          for (const cb of [...cbs]) {
            cb(entry);
          }
        }
      }
    });
    bucket = { obs_, map_, count_: 0 };
    buckets[box] = bucket;
  }

  let callback: ResizeCallback | undefined = onResize;
  let rec = bucket.map_.get(el);
  if (!rec) {
    rec = { cbs_: [onResize], last_: undefined };
    bucket.map_.set(el, rec);
    bucket.count_++;
    bucket.obs_.observe(el, options);
  } else {
    // Earlier callbacks can dispose later subscriptions during snapshot delivery.
    callback = (entry) => {
      if (callback) {
        onResize(entry);
      }
    };
    rec.cbs_.push(callback);
    const cached = rec.last_;
    if (cached) {
      queueMicrotask(() => callback?.(cached));
    }
  }

  return () => {
    if (!callback) {
      return;
    }
    const cbs = rec.cbs_;
    cbs.splice(cbs.indexOf(callback), 1);
    callback = undefined;
    if (cbs.length === 0) {
      bucket.map_.delete(el);
      bucket.obs_.unobserve(el);
      if (--bucket.count_ === 0) {
        bucket.obs_.disconnect();
        delete buckets[box];
      }
    }
  };
}

/**
 * Tracks pointer drag interactions on `target` starting from `pointerdown`, returning a single
 * element-scoped `Disposer` composable directly with `s.use(trackPointerDrag(el, ...))`.
 *
 * On each `pointerdown`, `handlers.onStart` (if provided) runs first; returning `false` ignores
 * the pointer without disturbing any active drag. Otherwise, it captures the pointer via
 * `target.setPointerCapture(pointerId)` (falling back to `window` if capture throws), forwards
 * matching `pointermove` events to `handlers.onMove`, and automatically ends the drag on
 * `pointerup`, `pointercancel`, `lostpointercapture`, or `event.buttons` mismatch (firing
 * `handlers.onEnd`). Disposing the returned cleanup stops both `pointerdown` and any active drag
 * cleanly without invoking `onEnd` and without mutating outer component scopes.
 *
 * @param target - Element acting as the drag handle or surface.
 * @param handlers - `onMove` plus optional `onStart` (return `false` to reject) and `onEnd` callbacks.
 * @returns A `Disposer` function that removes the drag listeners and cancels any in-flight capture.
 *
 * @example
 * ```ts
 * import { el, trackPointerDrag, view } from "@embra/dom";
 *
 * const Sash = () =>
 *   view((s) => {
 *     const root = el("div", { className: "sash" });
 *     s.use(
 *       trackPointerDrag(root, {
 *         onStart: (e) => {
 *           if (e.button !== 0) return false;
 *           e.preventDefault();
 *         },
 *         onMove: (e) => console.log(e.clientX),
 *       }),
 *     );
 *     return root;
 *   });
 * ```
 *
 * @category Events & Observers
 */
export function trackPointerDrag(target: Element, handlers: PointerDragHandlers): Disposer {
  let stopDrag: Disposer | null = null;
  let disposed = false;

  const stopDown = listen(target, "pointerdown", (rawDown) => {
    const down = rawDown as PointerEvent;
    if (handlers.onStart?.(down) === false || disposed) {
      return;
    }

    stopDrag?.();

    const { pointerId, buttons: initialButtons } = down;
    let source: EventTarget = target;

    try {
      target.setPointerCapture(pointerId);
    } catch {
      source = target.ownerDocument.defaultView ?? window;
    }

    const fallback = source !== target;

    const cleanup = () => {
      stopDrag = null;
      stopMove();
      stopUp();
      stopCancel();
      stopLost?.();
      if (!fallback) {
        try {
          target.releasePointerCapture(pointerId);
        } catch {
          // Ignore if pointer capture was already released by the browser.
        }
      }
    };

    const onPointer = (raw: Event) => {
      const e = raw as PointerEvent;
      if (e.pointerId !== pointerId) {
        return;
      }
      if (e.type === "pointermove" && e.buttons === initialButtons) {
        handlers.onMove(e);
      } else {
        cleanup();
        handlers.onEnd?.(e);
      }
    };

    const stopMove = listen(source, "pointermove", onPointer, fallback);
    const stopUp = listen(source, "pointerup", onPointer, fallback);
    const stopCancel = listen(source, "pointercancel", onPointer, fallback);
    const stopLost = fallback ? null : listen(target, "lostpointercapture", onPointer);

    stopDrag = cleanup;
  });

  return () => {
    disposed = true;
    stopDown();
    stopDrag?.();
  };
}

/**
 * Tracks HTML5 drag-and-drop boundary transitions on `target` with nested-child enter/leave depth
 * counting, firing `onEnter` only on `0 -> 1` entry and `onLeave` only on `1 -> 0` exit.
 *
 * If `onDrop` is provided without `onOver`, `dragover` calls `e.preventDefault()` automatically
 * so drops are accepted; pass `onOver` to conditionally accept or reject drops yourself.
 *
 * @param target - Drop zone element or `EventTarget`.
 * @param handlers - Optional `onEnter`, `onOver`, `onLeave`, and `onDrop` callbacks.
 * @returns A `Disposer` function that removes all registered drag listeners.
 *
 * @example
 * ```ts
 * import { writable } from "@embra/reactivity";
 * import { bindClassToggle, el, trackDragOver, view } from "@embra/dom";
 *
 * const DropZone = () =>
 *   view((s) => {
 *     const over$ = writable(false);
 *     const root = el("div");
 *     s.useAll([
 *       bindClassToggle(root, "drag-over", over$),
 *       trackDragOver(root, {
 *         onEnter: () => over$.set(true),
 *         onLeave: () => over$.set(false),
 *         onDrop: (e) => {
 *           e.preventDefault();
 *           over$.set(false);
 *         },
 *       }),
 *     ]);
 *     return root;
 *   });
 * ```
 *
 * @category Events & Observers
 */
export function trackDragOver(target: EventTarget, handlers: DragOverHandlers): Disposer {
  let depth = 0;

  const stopEnter = listen(target, "dragenter", (e) => {
    if (++depth === 1) {
      handlers.onEnter?.(e as DragEvent);
    }
  });

  const stopOver =
    handlers.onOver || handlers.onDrop
      ? listen(target, "dragover", (e) => {
          if (handlers.onOver) {
            handlers.onOver(e as DragEvent);
          } else {
            e.preventDefault();
          }
        })
      : null;

  const stopLeave = listen(target, "dragleave", (e) => {
    if (depth > 0 && --depth === 0) {
      handlers.onLeave?.(e as DragEvent);
    }
  });

  const stopDrop = listen(target, "drop", (e) => {
    depth = 0;
    handlers.onDrop?.(e as DragEvent);
  });

  const stopEnd = listen((target as Node).ownerDocument ?? target, "dragend", (e) => {
    if (depth > 0) {
      depth = 0;
      handlers.onLeave?.(e as DragEvent);
    }
  });

  return () => {
    stopEnter();
    stopOver?.();
    stopLeave();
    stopDrop();
    stopEnd();
  };
}
