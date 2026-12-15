import { trackLeaks } from "@embra/disposable/debug";
import { afterEach, describe, expect, it, vi } from "vitest";
import { el, trackDragOver, trackFocus, trackPointerDrag, trackSize, view } from "../src";

class MockResizeObserver {
  static instances: MockResizeObserver[] = [];
  readonly observed = new Map<Element, ResizeObserverOptions | undefined>();
  disconnected = false;
  readonly #cb: ResizeObserverCallback;

  constructor(cb: ResizeObserverCallback) {
    this.#cb = cb;
    MockResizeObserver.instances.push(this);
  }

  observe(target: Element, options?: ResizeObserverOptions): void {
    this.observed.set(target, options);
  }

  unobserve(target: Element): void {
    this.observed.delete(target);
  }

  disconnect(): void {
    this.disconnected = true;
    this.observed.clear();
  }

  trigger(entries: ResizeObserverEntry[]): void {
    this.#cb(entries, this as unknown as ResizeObserver);
  }
}

function makeResizeEntry(target: Element, width: number, height: number): ResizeObserverEntry {
  return {
    target,
    contentRect: { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) },
    borderBoxSize: [{ inlineSize: width, blockSize: height }],
    contentBoxSize: [{ inlineSize: width, blockSize: height }],
    devicePixelContentBoxSize: [{ inlineSize: width, blockSize: height }],
  };
}

function makePointerEvent(
  type: string,
  init: { pointerId?: number; button?: number; buttons?: number; clientX?: number } = {},
): PointerEvent {
  const e = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperties(e, {
    pointerId: { value: init.pointerId ?? 1 },
    button: { value: init.button ?? 0 },
    buttons: { value: init.buttons ?? 1 },
    clientX: { value: init.clientX ?? 0 },
  });
  return e;
}

describe("trackFocus", () => {
  it("tracks subtree focus transitions without child-to-child or same-turn flickers, including Shadow DOM", async () => {
    const report = trackLeaks(() => {
      const container = document.createElement("div");
      const childA = document.createElement("input");
      const childB = document.createElement("button");
      const outside = document.createElement("button");
      const shadowHost = document.createElement("div");
      const shadowRoot = shadowHost.attachShadow({ mode: "open" });
      const shadowInput = document.createElement("input");
      shadowRoot.append(shadowInput);
      container.append(childA, childB, shadowHost);
      document.body.append(container, outside);

      const events: boolean[] = [];
      const stop = trackFocus(container, (focused) => events.push(focused));

      // Stray focusout before focused is ignored
      childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
      expect(events).toEqual([]);

      // Enter focus
      childA.focus();
      childA.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(events).toEqual([true]);

      // Child -> child (non-null relatedTarget inside subtree) does not flicker
      childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: childB }));
      childB.focus();
      childB.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(events).toEqual([true]);

      // Child -> Shadow DOM descendant does not flicker
      childB.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: shadowInput }));
      shadowInput.focus();
      shadowHost.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(events).toEqual([true]);

      // Leave to detached DocumentFragment node (no shadow host) -> treated as outside
      const detachedFrag = document.createDocumentFragment();
      const detachedChild = document.createElement("span");
      detachedFrag.append(detachedChild);
      childB.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: detachedChild }));
      expect(events).toEqual([true, false]);

      // Re-enter then leave to outside element synchronously
      childA.focus();
      childA.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
      expect(events).toEqual([true, false, true, false]);

      stop();
      // Initial focus already inside Shadow DOM is respected
      shadowInput.focus();
      const events2: boolean[] = [];
      const stop2 = trackFocus(container, (focused) => events2.push(focused));
      shadowHost.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(events2).toEqual([]); // already focused
      shadowHost.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
      expect(events2).toEqual([false]);

      stop2();
      container.remove();
      outside.remove();
    });

    expect(report.leaks).toEqual([]);
  });

  it("defers null-relatedTarget focusout to a microtask, prevents flicker, and respects disposal", async () => {
    const container = document.createElement("div");
    const childA = document.createElement("input");
    const childB = document.createElement("input");
    document.body.append(container);
    container.append(childA, childB);

    const events: boolean[] = [];
    const stop = trackFocus(container, (focused) => events.push(focused));

    // Focus enters
    childA.focus();
    childA.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(events).toEqual([true]);

    // Null relatedTarget followed synchronously by focusin cancels pending blur
    childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null })); // duplicate coalesced
    childB.focus();
    childB.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await Promise.resolve();
    expect(events).toEqual([true]);

    // Null relatedTarget when activeElement actually remains inside container stays focused
    childB.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    await Promise.resolve();
    expect(events).toEqual([true]);

    // Null relatedTarget when focus actually leaves (blur to body) emits false in microtask
    childB.blur();
    childB.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    expect(events).toEqual([true]);
    await Promise.resolve();
    expect(events).toEqual([true, false]);

    // Disposing while a pending blur microtask is queued suppresses onChange(false)
    childA.focus();
    childA.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    childA.blur();
    childA.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    stop();
    await Promise.resolve();
    expect(events).toEqual([true, false, true]);

    container.remove();
  });

  it("tracks focus inside closed ShadowRoot and handles detached elements safely", async () => {
    const host = document.createElement("div");
    const closedShadow = host.attachShadow({ mode: "closed" });
    const container = document.createElement("div");
    const input = document.createElement("input");
    const outside = document.createElement("button");
    container.append(input);
    closedShadow.append(container);
    document.body.append(host, outside);

    // Initial focus already inside closed ShadowRoot
    input.focus();
    const events: boolean[] = [];
    const stop = trackFocus(container, (focused) => events.push(focused));
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(events).toEqual([]);

    // Null relatedTarget while focus stays inside closed ShadowRoot keeps focused = true
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    await Promise.resolve();
    expect(events).toEqual([]);

    // Null relatedTarget when focus leaves closed ShadowRoot emits false in microtask
    input.blur();
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    await Promise.resolve();
    expect(events).toEqual([false]);

    // Detached element whose getRootNode() has no activeElement property stays unfocused
    const detached = document.createElement("div");
    const detachedEvents: boolean[] = [];
    const stopDetached = trackFocus(detached, (focused) => detachedEvents.push(focused));
    detached.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    detached.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    await Promise.resolve();
    expect(detachedEvents).toEqual([true, false]);

    stopDetached();
    stop();
    host.remove();
    outside.remove();
  });
});

describe("trackSize", () => {
  const origResizeObserver = globalThis.ResizeObserver;

  afterEach(() => {
    MockResizeObserver.instances = [];
    globalThis.ResizeObserver = origResizeObserver;
  });

  it("skips subscriptions disposed by an earlier resize callback in the same delivery", () => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    const target = el("div");
    const resize = vi.fn();
    const stopFirst = trackSize(target, () => stopSecond());
    const stopSecond = trackSize(target, resize);
    const stopThird = trackSize(target, resize);
    MockResizeObserver.instances[0].trigger([makeResizeEntry(target, 100, 50)]);
    expect(resize).toHaveBeenCalledTimes(1);
    stopFirst();
    stopThird();
  });

  it("shares ResizeObserver per box bucket, forwards entries, caches for duplicate observers, and cleans up", async () => {
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const report = trackLeaks(() => {
      const el1 = document.createElement("div");
      const el2 = document.createElement("div");
      const cb1 = vi.fn();
      const cb2 = vi.fn();
      const cb3 = vi.fn();
      const cbBorder = vi.fn();

      const stop1 = trackSize(el1, cb1);
      const stop2 = trackSize(el2, cb2);
      const stopBorder = trackSize(el1, cbBorder, { box: "border-box" });

      // Two content-box elements share 1 observer; border-box gets its own bucket
      expect(MockResizeObserver.instances).toHaveLength(2);
      const contentObs = MockResizeObserver.instances[0];
      const borderObs = MockResizeObserver.instances[1];
      expect(contentObs.observed.size).toBe(2);
      expect(borderObs.observed.size).toBe(1);

      // Second callback on same (el1, content-box) before first entry receives it naturally
      const stop3 = trackSize(el1, cb3);
      expect(MockResizeObserver.instances).toHaveLength(2);

      // Delivery ignores entries for unknown/unobserved targets
      const entry1 = makeResizeEntry(el1, 120, 40);
      const entry2 = makeResizeEntry(el2, 300, 80);
      const strayEntry = makeResizeEntry(document.createElement("span"), 1, 1);
      contentObs.trigger([strayEntry, entry1, entry2]);

      expect(cb1).toHaveBeenCalledWith(entry1);
      expect(cb3).toHaveBeenCalledWith(entry1);
      expect(cb2).toHaveBeenCalledWith(entry2);

      // Dispose el2 (idempotent), content bucket still has el1
      stop2();
      stop2();
      expect(contentObs.observed.has(el2)).toBe(false);
      expect(contentObs.disconnected).toBe(false);

      // Dispose border bucket (last element -> disconnects observer)
      stopBorder();
      expect(borderObs.disconnected).toBe(true);

      // Remaining callbacks on el1
      stop1();
      expect(contentObs.observed.has(el1)).toBe(true);
      stop3();
      expect(contentObs.disconnected).toBe(true);
    });

    expect(report.leaks).toEqual([]);

    // Second observer attached AFTER cached entry gets async microtask replay, and respects early disposal
    const el = document.createElement("div");
    const first = vi.fn();
    const late = vi.fn();
    const lateDisposed = vi.fn();

    const stopFirst = trackSize(el, first);
    const obs = MockResizeObserver.instances[MockResizeObserver.instances.length - 1];
    const cachedEntry = makeResizeEntry(el, 200, 50);
    obs.trigger([cachedEntry]);
    expect(first).toHaveBeenCalledTimes(1);

    const stopLate = trackSize(el, late);
    const stopLateDisposed = trackSize(el, lateDisposed);
    stopLateDisposed();
    expect(late).not.toHaveBeenCalled();

    await Promise.resolve();
    expect(late).toHaveBeenCalledWith(cachedEntry);
    expect(lateDisposed).not.toHaveBeenCalled();

    stopFirst();
    stopLate();
    expect(obs.disconnected).toBe(true);
  });
});

describe("trackPointerDrag", () => {
  it("tracks element-scoped drags via ref, filters via onStart, handles pointerup/cancel/lostcapture/buttons, and replaces stale drags", () => {
    const report = trackLeaks(() => {
      const setCapture = vi.fn();
      const releaseCapture = vi.fn();
      const onMove = vi.fn();
      const onEnd = vi.fn();
      let handle!: HTMLDivElement;

      const v = view((s) => {
        handle = el("div", { className: "sash" });
        handle.setPointerCapture = setCapture;
        handle.releasePointerCapture = releaseCapture;
        s.use(
          trackPointerDrag(handle, {
            onStart: (e) => {
              if (e.button !== 0) {
                return false;
              }
            },
            onMove,
            onEnd,
          }),
        );
        return handle;
      });

      // Rejected by onStart (non-primary button)
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 1, button: 2, buttons: 2 }));
      expect(setCapture).not.toHaveBeenCalled();

      // 1. Happy path: pointerdown -> move -> pointerup
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 7, button: 0, buttons: 1, clientX: 10 }));
      expect(setCapture).toHaveBeenCalledWith(7);

      // Rejected pointerdown during active drag does not disturb active drag
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 8, button: 2, buttons: 3 }));
      expect(releaseCapture).not.toHaveBeenCalled();

      // Unrelated pointerId events are ignored
      handle.dispatchEvent(makePointerEvent("pointermove", { pointerId: 99, buttons: 1, clientX: 50 }));
      handle.dispatchEvent(makePointerEvent("pointerup", { pointerId: 99, buttons: 0 }));
      expect(onMove).not.toHaveBeenCalled();
      expect(onEnd).not.toHaveBeenCalled();

      // Matching move
      handle.dispatchEvent(makePointerEvent("pointermove", { pointerId: 7, buttons: 1, clientX: 40 }));
      expect(onMove).toHaveBeenCalledTimes(1);

      // Matching pointerup completes cleanly
      handle.dispatchEvent(makePointerEvent("pointerup", { pointerId: 7, buttons: 0 }));
      expect(onEnd).toHaveBeenCalledTimes(1);
      expect(releaseCapture).toHaveBeenCalledWith(7);

      // Further events after completion are ignored
      handle.dispatchEvent(makePointerEvent("pointermove", { pointerId: 7, buttons: 1 }));
      expect(onMove).toHaveBeenCalledTimes(1);

      // 2. Button state change on pointermove ends drag
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 2, button: 0, buttons: 1 }));
      handle.dispatchEvent(makePointerEvent("pointermove", { pointerId: 2, buttons: 0 }));
      expect(onMove).toHaveBeenCalledTimes(1);
      expect(onEnd).toHaveBeenCalledTimes(2);

      // 3. lostpointercapture ends drag and swallows releasePointerCapture errors
      releaseCapture.mockImplementationOnce(() => {
        throw new Error("no active pointer");
      });
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 3, button: 0, buttons: 1 }));
      handle.dispatchEvent(makePointerEvent("lostpointercapture", { pointerId: 3, buttons: 1 }));
      expect(onEnd).toHaveBeenCalledTimes(3);

      // 4. Starting a new accepted drag cancels any stale in-flight capture cleanly
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 4, button: 0, buttons: 1 }));
      handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 5, button: 0, buttons: 1 }));
      expect(releaseCapture).toHaveBeenCalledWith(4);
      expect(setCapture).toHaveBeenCalledWith(5);

      // 5. Disposing view mid-drag cancels cleanly without invoking onEnd
      v.dispose();
      expect(releaseCapture).toHaveBeenCalledWith(5);
      handle.dispatchEvent(makePointerEvent("pointercancel", { pointerId: 5, buttons: 0 }));
      expect(onEnd).toHaveBeenCalledTimes(3);

      // Self-disposing synchronously inside onStart does not start capture
      const selfEl = document.createElement("div");
      const selfCapture = vi.fn();
      selfEl.setPointerCapture = selfCapture;
      let stopSelf!: () => void;
      stopSelf = trackPointerDrag(selfEl, {
        onStart: () => {
          stopSelf();
        },
        onMove: vi.fn(),
      });
      selfEl.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 10, buttons: 1 }));
      expect(selfCapture).not.toHaveBeenCalled();
    });

    expect(report.leaks).toEqual([]);
  });

  it("falls back to window when setPointerCapture throws (including documents without defaultView and omitted onStart/onEnd)", () => {
    const handle = document.createElement("div");
    handle.setPointerCapture = () => {
      throw new Error("capture failed");
    };

    const onMove = vi.fn();
    const onEnd = vi.fn();
    const stop = trackPointerDrag(handle, { onMove, onEnd });

    handle.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 5, buttons: 1 }));
    window.dispatchEvent(makePointerEvent("pointermove", { pointerId: 5, buttons: 1, clientX: 25 }));
    expect(onMove).toHaveBeenCalledTimes(1);

    window.dispatchEvent(makePointerEvent("pointercancel", { pointerId: 5, buttons: 0 }));
    expect(onEnd).toHaveBeenCalledTimes(1);
    stop();

    // Document with defaultView === null falls back to global window, with onEnd omitted
    const headlessDoc = document.implementation.createHTMLDocument("headless");
    const detached = headlessDoc.createElement("div");
    detached.setPointerCapture = () => {
      throw new Error("no capture");
    };
    const onMoveHeadless = vi.fn();
    const stopHeadless = trackPointerDrag(detached, { onMove: onMoveHeadless });
    detached.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 6, buttons: 1 }));
    window.dispatchEvent(makePointerEvent("pointermove", { pointerId: 6, buttons: 1 }));
    expect(onMoveHeadless).toHaveBeenCalledTimes(1);
    window.dispatchEvent(makePointerEvent("pointerup", { pointerId: 6, buttons: 0 }));
    stopHeadless();

    // Window fallback uses capture phase so child stopPropagation() cannot swallow pointermove/pointerup
    const parent = document.createElement("div");
    const blocker = document.createElement("div");
    parent.append(blocker);
    document.body.append(parent);
    parent.setPointerCapture = () => {
      throw new Error("no capture");
    };
    blocker.addEventListener("pointermove", (e) => e.stopPropagation());
    blocker.addEventListener("pointerup", (e) => e.stopPropagation());

    const onCaptureMove = vi.fn();
    const onCaptureEnd = vi.fn();
    const stopCapture = trackPointerDrag(parent, { onMove: onCaptureMove, onEnd: onCaptureEnd });
    parent.dispatchEvent(makePointerEvent("pointerdown", { pointerId: 7, buttons: 1 }));
    blocker.dispatchEvent(makePointerEvent("pointermove", { pointerId: 7, buttons: 1, clientX: 40 }));
    expect(onCaptureMove).toHaveBeenCalledTimes(1);
    blocker.dispatchEvent(makePointerEvent("pointerup", { pointerId: 7, buttons: 0 }));
    expect(onCaptureEnd).toHaveBeenCalledTimes(1);
    stopCapture();
    parent.remove();
  });
});

describe("trackDragOver", () => {
  it("counts nested dragenter/dragleave depth, resets on drop/dragend, and handles conditional vs automatic dragover preventDefault", () => {
    const report = trackLeaks(() => {
      const zone = document.createElement("div");
      const child = document.createElement("span");
      zone.append(child);
      document.body.append(zone);

      // 1. onDrop without onOver -> dragover auto-prevents default
      const onEnter = vi.fn();
      const onLeave = vi.fn();
      const onDrop = vi.fn();
      const v = view((s) => {
        s.use(trackDragOver(zone, { onEnter, onLeave, onDrop }));
        return el("div");
      });

      // Stray dragleave at depth 0 is ignored
      zone.dispatchEvent(new Event("dragleave", { bubbles: true }));
      expect(onLeave).not.toHaveBeenCalled();

      // Enter zone -> enter child -> leave child -> leave zone
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      child.dispatchEvent(new Event("dragenter", { bubbles: true }));
      expect(onEnter).toHaveBeenCalledTimes(1);

      const overEvent = new Event("dragover", { bubbles: true, cancelable: true });
      zone.dispatchEvent(overEvent);
      expect(overEvent.defaultPrevented).toBe(true);

      child.dispatchEvent(new Event("dragleave", { bubbles: true }));
      expect(onLeave).not.toHaveBeenCalled();

      zone.dispatchEvent(new Event("dragleave", { bubbles: true }));
      expect(onLeave).toHaveBeenCalledTimes(1);

      // Re-enter deeply, then drop -> resets depth to 0
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      child.dispatchEvent(new Event("dragenter", { bubbles: true }));
      zone.dispatchEvent(new Event("drop", { bubbles: true }));
      expect(onDrop).toHaveBeenCalledTimes(1);
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      expect(onEnter).toHaveBeenCalledTimes(3);

      // dragend on document (external drag source) resets depth to 0 and fires onLeave when depth > 0
      const dragSource = document.createElement("div");
      document.body.append(dragSource);
      dragSource.dispatchEvent(new Event("dragend", { bubbles: true }));
      expect(onLeave).toHaveBeenCalledTimes(2);
      // dragend when depth === 0 is a no-op
      dragSource.dispatchEvent(new Event("dragend", { bubbles: true }));
      expect(onLeave).toHaveBeenCalledTimes(2);
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      expect(onEnter).toHaveBeenCalledTimes(4);
      dragSource.remove();

      v.dispose();

      // Post-dispose events ignored
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      expect(onEnter).toHaveBeenCalledTimes(4);

      // 2. Explicit onOver controls preventDefault
      const onOver = vi.fn();
      const stopCustom = trackDragOver(zone, { onOver });
      const customOver = new Event("dragover", { bubbles: true, cancelable: true });
      zone.dispatchEvent(customOver);
      expect(onOver).toHaveBeenCalledWith(customOver);
      expect(customOver.defaultPrevented).toBe(false);
      // Optional callbacks (onEnter / onLeave / onDrop) safely omitted, including dragend while depth > 0
      zone.dispatchEvent(new Event("dragenter", { bubbles: true }));
      document.dispatchEvent(new Event("dragend", { bubbles: true }));
      zone.dispatchEvent(new Event("dragleave", { bubbles: true }));
      zone.dispatchEvent(new Event("drop", { bubbles: true }));
      stopCustom();

      // 3. Hover-only (no onOver / no onDrop) does not attach dragover listener
      const stopHoverOnly = trackDragOver(zone, { onEnter });
      const passiveOver = new Event("dragover", { bubbles: true, cancelable: true });
      zone.dispatchEvent(passiveOver);
      expect(passiveOver.defaultPrevented).toBe(false);
      stopHoverOnly();
      zone.remove();

      // 4. Non-Node EventTarget (ownerDocument == null) falls back to listening on target directly
      const et = new EventTarget();
      const onLeaveEt = vi.fn();
      const stopEt = trackDragOver(et, { onLeave: onLeaveEt });
      et.dispatchEvent(new Event("dragenter"));
      et.dispatchEvent(new Event("dragend"));
      expect(onLeaveEt).toHaveBeenCalledTimes(1);
      stopEt();
    });

    expect(report.leaks).toEqual([]);
  });
});
