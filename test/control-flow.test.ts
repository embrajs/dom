import { scope } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { derived, flush, reactiveList, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { dom, mount, type View } from "../src";
import { setDevMode } from "./setup";

describe("h.when", () => {
  it("keeps DOM stable across present updates and treats 0 and empty string as present", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const val$ = writable<number | string | null | undefined | false>(0);
      let renderCount = 0;

      const root = h("div", [
        h.when(val$, (v$, bh) => {
          renderCount++;
          return bh("span", [derived(v$, (v) => `v=${String(v)}`)]);
        }),
      ]);

      expect(renderCount).toBe(1);
      expect(root.textContent).toBe("v=0");
      const spanEl = root.querySelector("span");
      expect(spanEl).not.toBe(null);

      // Empty string is present -> updates in place without rebuilding DOM
      val$.set("");
      flush();
      expect(renderCount).toBe(1);
      expect(root.querySelector("span")).toBe(spanEl);
      expect(root.textContent).toBe("v=");

      // Absent -> disposes branch and removes DOM
      val$.set(false);
      flush();
      expect(root.querySelector("span")).toBe(null);

      // Present again -> remounts cleanly
      val$.set(42);
      flush();
      expect(renderCount).toBe(2);
      expect(root.textContent).toBe("v=42");

      s.dispose();
      expect(root.childNodes.length).toBe(0);
    });

    expect(report.leaks).toEqual([]);
  });

  it("supports fallback without redundant remounts and handles View / Fragment / null results", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const user$ = writable<{ name: string } | null | undefined>(null);
      let fallbackMounts = 0;
      let fallbackCleanups = 0;
      let viewDisposes = 0;

      function UserBadge(u$: ReturnType<typeof writable<{ name: string }>>): View<DocumentFragment> {
        const sub = scope();
        const vh = dom(sub);
        sub.use(() => {
          viewDisposes++;
        });
        const frag = document.createDocumentFragment();
        frag.append(
          vh(
            "b",
            derived(u$, (u) => u.name),
          ),
          document.createTextNode("!"),
        );
        return { el: frag, dispose: sub.dispose };
      }

      const root = h("div", [
        h.when(
          user$,
          (u$) => UserBadge(u$ as ReturnType<typeof writable<{ name: string }>>),
          (fh) => {
            fallbackMounts++;
            fh.scope.use(() => {
              fallbackCleanups++;
            });
            return fh("p", "empty");
          },
        ),
      ]);

      expect(fallbackMounts).toBe(1);
      expect(root.textContent).toBe("empty");

      // Staying absent (null -> undefined) does not remount fallback
      user$.set(undefined);
      flush();
      expect(fallbackMounts).toBe(1);
      expect(fallbackCleanups).toBe(0);

      // Absent -> present disposes fallback and mounts View<DocumentFragment>
      user$.set({ name: "Ada" });
      flush();
      expect(fallbackCleanups).toBe(1);
      expect(root.textContent).toBe("Ada!");

      // Present -> absent disposes View and remounts fallback
      user$.set(null);
      flush();
      expect(viewDisposes).toBe(1);
      expect(fallbackMounts).toBe(2);
      expect(root.textContent).toBe("empty");

      // Null/false branch result is a safe no-op
      const empty$ = writable(true);
      const emptyBox = h("div", [h.when(empty$, () => null)]);
      expect(emptyBox.textContent).toBe("");

      s.dispose();
      expect(fallbackCleanups).toBe(2);
    });

    expect(report.leaks).toEqual([]);
  });
});

describe("h.match", () => {
  type AsyncState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

  it("matches primitive values directly with 2 arguments", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const tab$ = writable<"files" | "search" | "other">("files");
      const disposed: string[] = [];

      const root = h("div", [
        h.match(tab$, {
          files: (bh) => {
            bh.scope.use(() => disposed.push("files"));
            return bh("p", "Files pane");
          },
          search: (bh) => {
            bh.scope.use(() => disposed.push("search"));
            return bh("p", "Search pane");
          },
        }),
      ]);

      expect(root.textContent).toBe("Files pane");

      tab$.set("search");
      flush();
      expect(disposed).toEqual(["files"]);
      expect(root.textContent).toBe("Search pane");

      // Unhandled value (including Object.prototype keys) unmounts active branch cleanly
      tab$.set("other");
      flush();
      expect(disposed).toEqual(["files", "search"]);
      expect(root.textContent).toBe("");

      tab$.set("toString" as "other");
      flush();
      expect(root.textContent).toBe("");

      s.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("switches branches by discriminant property and updates same-key branch in place", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const state$ = writable<AsyncState>({ status: "loading" });
      let readyMounts = 0;

      const root = h("div", [
        h.match(state$, "status", {
          loading: (_s$, bh) => bh("span", "loading"),
          error: (err$, bh) => bh("span", [derived(err$, (e) => `err:${e.message}`)]),
          ready: (r$, bh) => {
            readyMounts++;
            return bh("span", [derived(r$, (r) => `count:${r.count}`)]);
          },
        }),
      ]);

      expect(root.textContent).toBe("loading");

      state$.set({ status: "ready", count: 1 });
      flush();
      expect(readyMounts).toBe(1);
      const readySpan = root.querySelector("span");
      expect(readySpan).not.toBe(null);
      expect(root.textContent).toBe("count:1");

      // Same key update keeps DOM intact
      state$.set({ status: "ready", count: 2 });
      flush();
      expect(readyMounts).toBe(1);
      expect(root.querySelector("span")).toBe(readySpan);
      expect(root.textContent).toBe("count:2");

      state$.set({ status: "error", message: "boom" });
      flush();
      expect(root.textContent).toBe("err:boom");

      s.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("supports keyFn selector and partial cases with unhandled keys", () => {
    const s = scope();
    const h = dom(s);
    const num$ = writable(0);

    const root = h("div", [
      h.match(num$, (n) => (n > 0 ? "pos" : "other"), {
        pos: (v$, bh) => bh("span", [derived(v$, (v) => `+${v}`)]),
      }),
    ]);

    expect(root.textContent).toBe("");

    // Staying on unhandled key is a no-op
    num$.set(-1);
    flush();
    expect(root.textContent).toBe("");

    num$.set(5);
    flush();
    expect(root.textContent).toBe("+5");

    num$.set(0);
    flush();
    expect(root.textContent).toBe("");

    s.dispose();
  });
});

describe("h.each", () => {
  it("reconciles keyed Readable arrays incrementally without moving untouched DOM nodes", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const items$ = writable([
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ]);
      const disposedKeys: string[] = [];

      const container = h("ul", [
        h.each(
          items$,
          (item) => item.id,
          (item$, rh, index$) => {
            const id = item$.peek().id;
            rh.scope.use(() => disposedKeys.push(id));
            return rh("li", { attrs: { "data-id": id } }, [
              derived([item$, index$], (it, idx) => `${idx}:${it.label}`),
            ]);
          },
        ),
      ]);

      const liA = container.querySelector('[data-id="a"]');
      const liB = container.querySelector('[data-id="b"]');
      const liC = container.querySelector('[data-id="c"]');
      expect(Array.from(container.children).map((c) => c.textContent)).toEqual(["0:A", "1:B", "2:C"]);

      const beforeSpy = vi.spyOn(Comment.prototype, "before");
      const elemBeforeSpy = vi.spyOn(Element.prototype, "before");

      // Same order, item content update -> zero DOM moves, exact same DOM nodes
      items$.set([
        { id: "a", label: "A" },
        { id: "b", label: "B2" },
        { id: "c", label: "C" },
      ]);
      flush();
      expect(beforeSpy).toHaveBeenCalledTimes(0);
      expect(elemBeforeSpy).toHaveBeenCalledTimes(0);
      expect(container.querySelector('[data-id="b"]')).toBe(liB);
      expect(Array.from(container.children).map((c) => c.textContent)).toEqual(["0:A", "1:B2", "2:C"]);

      // Append -> only 1 DOM insert for new node D
      items$.set([
        { id: "a", label: "A" },
        { id: "b", label: "B2" },
        { id: "c", label: "C" },
        { id: "d", label: "D" },
      ]);
      flush();
      expect(beforeSpy).toHaveBeenCalledTimes(1);
      expect(elemBeforeSpy).toHaveBeenCalledTimes(0);
      expect(container.children[0]).toBe(liA);
      expect(container.children[1]).toBe(liB);
      expect(container.children[2]).toBe(liC);

      // Delete B -> disposes B's scope, zero DOM moves
      beforeSpy.mockClear();
      elemBeforeSpy.mockClear();
      items$.set([
        { id: "a", label: "A" },
        { id: "c", label: "C" },
        { id: "d", label: "D" },
      ]);
      flush();
      expect(disposedKeys).toEqual(["b"]);
      expect(beforeSpy).toHaveBeenCalledTimes(0);
      expect(elemBeforeSpy).toHaveBeenCalledTimes(0);
      expect(Array.from(container.children).map((c) => c.textContent)).toEqual(["0:A", "1:C", "2:D"]);

      // Reorder [d, a, c] -> moves cleanly, reuses all nodes
      items$.set([
        { id: "d", label: "D" },
        { id: "a", label: "A" },
        { id: "c", label: "C" },
      ]);
      flush();
      expect(Array.from(container.children).map((c) => c.textContent)).toEqual(["0:D", "1:A", "2:C"]);
      expect(container.children[1]).toBe(liA);
      expect(container.children[2]).toBe(liC);

      beforeSpy.mockRestore();
      elemBeforeSpy.mockRestore();
      s.dispose();
      expect(container.childNodes.length).toBe(0);
      expect(disposedKeys).toEqual(["b", "a", "c", "d"]);
    });

    expect(report.leaks).toEqual([]);
  });

  it("works with ReactiveList, DocumentFragment multi-node items, and empty item results", () => {
    const s = scope();
    const h = dom(s);
    const list = reactiveList([{ id: 1, v: "one" }]);

    const container = document.createElement("div");
    // Works directly with native mount() / append()
    const unmount = mount(
      container,
      h.each(
        list,
        (it) => it.id,
        (item$, rh) => {
          if (item$.peek().id === 0) {
            return null;
          }
          const frag = document.createDocumentFragment();
          frag.append(
            rh(
              "span",
              derived(item$, (it) => it.v),
            ),
            document.createTextNode(";"),
          );
          return frag;
        },
      ),
    );

    expect(container.textContent).toBe("one;");

    list.push({ id: 0, v: "skip" }, { id: 2, v: "two" });
    flush();
    expect(container.textContent).toBe("one;two;");

    list.splice(0, 1);
    flush();
    expect(container.textContent).toBe("two;");

    s.dispose();
    unmount();
    expect(container.childNodes.length).toBe(0);
  });

  it("throws on duplicate key in dev mode and skips check in prod mode", () => {
    const s = scope();
    const h = dom(s);
    const items$ = writable([{ id: "x" }, { id: "x" }]);

    expect(() =>
      h.each(
        items$,
        (i) => i.id,
        (_item$, rh) => rh("li", "row"),
      ),
    ).toThrow("Duplicate key in each: x");

    s.dispose();

    setDevMode(false);
    const s2 = scope();
    const h2 = dom(s2);
    const dup$ = writable([{ id: "x" }, { id: "x" }]);
    expect(() =>
      h2.each(
        dup$,
        (i) => i.id,
        (_item$, rh) => rh("li", "row"),
      ),
    ).not.toThrow();
    s2.dispose();
  });
});

describe("dev outer-scope leak guard", () => {
  it("throws in dev mode when outer h registers bindings inside when/match/each callbacks, and skips check in prod", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const text$ = writable("hi");
      const show$ = writable(true);
      const items$ = writable([{ id: "1" }]);

      // Pure static outer h does not register on outer scope -> allowed
      expect(() => h.when(show$, () => h("span", "static"))).not.toThrow();

      // Reactive binding via outer h throws immediately in dev mode
      expect(() => h.when(show$, () => h("span", text$))).toThrow(
        "Outer `h` cannot register reactive bindings or dynamic regions inside a `when`/`match`/`each` callback",
      );

      // Reactive text child via outer h throws immediately
      expect(() => h.when(show$, () => h("span", [text$]))).toThrow("Outer `h` cannot register");

      // Nested outer h.when inside callback throws immediately
      expect(() => h.when(show$, () => h.when(show$, () => h("span", "x")))).toThrow("Outer `h` cannot register");

      // Outer h reactive class (both composite and direct Readable) throws immediately
      expect(() => h.when(show$, () => h("span", { class: ["a", { b: show$ }] }))).toThrow("Outer `h` cannot register");
      expect(() => h.when(show$, () => h("span", { class: text$ }))).toThrow("Outer `h` cannot register");

      // Outer h ref returning a cleanup inside callback throws immediately
      expect(() => h.when(show$, () => h("span", { ref: () => () => {} }))).toThrow("Outer `h` cannot register");

      // Throwing inside h.each render cleans up the row scope without leaking
      expect(() =>
        h.each(
          items$,
          (i) => i.id,
          () => h("li", text$),
        ),
      ).toThrow("Outer `h` cannot register");

      s.dispose();
    });

    expect(report.leaks).toEqual([]);

    // Production mode disables the dev guard completely across when / match / each
    setDevMode(false);
    const s2 = scope();
    const h2 = dom(s2);
    const text$ = writable("hi");
    const show$ = writable(true);
    const absent$ = writable<boolean>(false);
    const tab$ = writable<"a" | "b">("a");
    const keyed$ = writable<{ k: "a"; v: number } | { k: "b"; v: number }>({ k: "a", v: 1 });
    expect(() => h2.when(show$, () => h2("span", { class: { on: show$ } }, text$))).not.toThrow();
    expect(
      h2("div", [
        h2.when(
          absent$,
          (_v$, bh) => bh("span", "on"),
          (fh) => fh("span", "fb"),
        ),
        h2.match(tab$, { a: (bh) => bh("span", "A") }),
        h2.match(keyed$, "k", { a: (v$, bh) => bh("span", [v$.peek().v]) }),
      ]).textContent,
    ).toBe("fbA1");
    s2.dispose();
  });
});
