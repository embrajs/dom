import { scope, scopeOne, scopeSet } from "@embra/disposable";
import { inspect, trackLeaks } from "@embra/disposable/debug";
import { derived, flush, reactiveList, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { createH, each, type H, isView, match, mount, svg, type View, view, when } from "../src";
import { setDevMode } from "./setup";

describe("when", () => {
  it("keeps DOM stable across present updates and treats 0 and empty string as present", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const val$ = writable<number | string | null | undefined | false>(0);
      let renderCount = 0;

      const root = h("div", [
        when(val$, (h, v$) => {
          renderCount++;
          return h("span", [derived(v$, (v) => `v=${String(v)}`)]);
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

  it("supports fallback without redundant remounts, standalone mount(), and View / Fragment / null results", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const user$ = writable<{ name: string } | null | undefined>(null);
      let fallbackMounts = 0;
      let fallbackCleanups = 0;
      let viewDisposes = 0;

      function UserBadge(u$: ReturnType<typeof writable<{ name: string }>>): View<DocumentFragment> {
        return view((vh) => {
          vh.scope.use(() => {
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
          return frag;
        });
      }

      const region = when(
        user$,
        (_, u$) => UserBadge(u$ as ReturnType<typeof writable<{ name: string }>>),
        (h) => {
          fallbackMounts++;
          h.scope.use(() => {
            fallbackCleanups++;
          });
          return h("p", "empty");
        },
      );
      expect(isView(region)).toBe(true);

      const root = h("div", [region]);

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
      const emptyBox = h(
        "div",
        when(empty$, () => null),
      );
      expect(emptyBox.textContent).toBe("");

      // Standalone mount() of a when() View cleans up everything with a single unmount()
      const outer$ = writable(true);
      const inner$ = writable(true);
      const host = document.createElement("div");
      const unmount = mount(
        host,
        when(outer$, () => when(inner$, (h) => h("span", "nested"))),
      );
      expect(host.textContent).toBe("nested");
      inner$.set(false);
      flush();
      expect(host.textContent).toBe("");
      inner$.set(true);
      flush();
      expect(host.textContent).toBe("nested");
      unmount();
      expect(host.childNodes.length).toBe(0);

      s.dispose();
      expect(fallbackCleanups).toBe(2);
    });

    expect(report.leaks).toEqual([]);
  });
});

describe("match", () => {
  type AsyncState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

  it("matches primitive values directly with 2 arguments", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const tab$ = writable<"files" | "search" | "other">("files");
      const disposed: string[] = [];

      const root = h("div", [
        match(tab$, {
          files: (h) => {
            h.scope.use(() => disposed.push("files"));
            return h("p", "Files pane");
          },
          search: (h) => {
            h.scope.use(() => disposed.push("search"));
            return h("p", "Search pane");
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
      const h = createH(s);
      const state$ = writable<AsyncState>({ status: "loading" });
      let readyMounts = 0;

      const root = h("div", [
        match(state$, "status", {
          loading: (h) => h("span", "loading"),
          error: (h, err$) => h("span", [derived(err$, (e) => `err:${e.message}`)]),
          ready: (h, r$) => {
            readyMounts++;
            return h("span", [derived(r$, (r) => `count:${r.count}`)]);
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
    const h = createH(s);
    const num$ = writable(0);

    const root = h("div", [
      match(num$, (n) => (n > 0 ? "pos" : "other"), {
        pos: (h, v$) => h("span", [derived(v$, (v) => `+${v}`)]),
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

describe("each", () => {
  it("reconciles keyed Readable arrays incrementally without moving untouched DOM nodes", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const items$ = writable([
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ]);
      const disposedKeys: string[] = [];

      const container = h("ul", [
        each(
          items$,
          (item) => item.id,
          (h, item$, index$) => {
            const id = item$.peek().id;
            h.scope.use(() => disposedKeys.push(id));
            return h("li", { attrs: { "data-id": id } }, [derived([item$, index$], (it, idx) => `${idx}:${it.label}`)]);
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

  it("works standalone with mount(), ReactiveList, DocumentFragment multi-node items, and empty item results", () => {
    const report = trackLeaks(() => {
      const list = reactiveList([{ id: 1, v: "one" }]);
      const container = document.createElement("div");

      // Single mount() handle owns and disposes the entire each() View without a wrapper scope
      const unmount = mount(
        container,
        each(
          list,
          (it) => it.id,
          (h, item$) => {
            if (item$.peek().id === 0) {
              return null;
            }
            const frag = document.createDocumentFragment();
            frag.append(
              h(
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

      unmount();
      expect(container.childNodes.length).toBe(0);
      list.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("throws on duplicate key in dev mode and skips check in prod mode", () => {
    const report = trackLeaks(() => {
      const items$ = writable([{ id: "x" }, { id: "x" }]);

      expect(() =>
        each(
          items$,
          (i) => i.id,
          (h) => h("li", "row"),
        ),
      ).toThrow("Duplicate key in each: x");

      setDevMode(false);
      const dup$ = writable([{ id: "x" }, { id: "x" }]);
      const listView = each(
        dup$,
        (i) => i.id,
        (h) => h("li", "row"),
      );
      listView.dispose();
    });

    expect(report.leaks).toEqual([]);
  });
});

describe("dev outer-scope leak guard", () => {
  it("throws in dev mode when outer h registers bindings inside view/when/match/each callbacks, and skips check in prod", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const text$ = writable("hi");
      const show$ = writable(true);
      const items$ = writable([{ id: "1" }]);

      // Pure static outer h does not register on outer scope -> allowed
      const staticView = when(show$, () => h("span", "static"));
      staticView.dispose();

      // Reactive binding via outer h throws immediately in dev mode (without leaking branchSlot)
      expect(() => when(show$, () => h("span", text$))).toThrow(
        "Outer `h` cannot register reactive bindings or child views inside a `view`/`when`/`match`/`each` callback",
      );

      // Reactive binding via outer h inside nested view() throws immediately (and disposes inner scope cleanly)
      expect(() => view(() => h("span", text$))).toThrow("Outer `h` cannot register");

      // Reactive text child via outer h throws immediately
      expect(() => when(show$, () => h("span", [text$]))).toThrow("Outer `h` cannot register");

      // Adopting a child View onto outer h inside a callback throws immediately
      const childView: View = { el: document.createElement("span"), dispose: () => {} };
      expect(() => when(show$, () => h("div", [childView]))).toThrow("Outer `h` cannot register");

      // Outer h reactive class (both composite and direct Readable) throws immediately
      expect(() => when(show$, () => h("span", { class: ["a", { b: show$ }] }))).toThrow("Outer `h` cannot register");
      expect(() => when(show$, () => h("span", { class: text$ }))).toThrow("Outer `h` cannot register");

      // Outer h ref returning a cleanup inside callback throws immediately
      expect(() => when(show$, () => h("span", { ref: () => () => {} }))).toThrow("Outer `h` cannot register");

      // Asynchronous branch activation still catches outer h
      const asyncShow$ = writable(false);
      const asyncView = when(asyncShow$, () => h("span", text$));
      asyncShow$.set(true);
      expect(() => flush()).toThrow("Outer `h` cannot register");
      asyncView.dispose();

      // Throwing inside each render cleans up row scopes and entries without leaking
      expect(() =>
        each(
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
    const h2 = createH(s2);
    const text$ = writable("hi");
    const show$ = writable(true);
    const absent$ = writable<boolean>(false);
    const tab$ = writable<"a" | "b">("a");
    const keyed$ = writable<{ k: "a"; v: number } | { k: "b"; v: number }>({ k: "a", v: 1 });
    const prodLeak = when(show$, () => h2("span", { class: { on: show$ } }, text$));
    prodLeak.dispose();
    expect(
      h2("div", [
        when(
          absent$,
          (h) => h("span", "on"),
          (h) => h("span", "fb"),
        ),
        match(tab$, { a: (h) => h("span", "A") }),
        match(keyed$, "k", { a: (h, v$) => h("span", [v$.peek().v]) }),
      ]).textContent,
    ).toBe("fbA1");
    s2.dispose();
  });

  it("seals h and h.scope after view/when/match/each setup returns in dev mode, while allowing child scopes, reads, createH, and prod mode", () => {
    const report = trackLeaks(() => {
      let staleH!: H;
      let dynamicCleanupCalls = 0;
      const onClickSlot = vi.fn();

      const v = view(
        (h) => {
          staleH = h;
          const slot = h.scope.use(scopeOne());
          const pool = h.scope.use(scopeSet());
          return h("button", {
            on: {
              click: () => {
                // Child scopes created during setup remain mutable
                slot.use(() => {
                  dynamicCleanupCalls++;
                });
                pool.use(() => {
                  dynamicCleanupCalls++;
                });
                onClickSlot(h.scope.signal.aborted, h.scope.disposed, h.scope.size, inspect(h.scope).name);
              },
            },
          });
        },
        { name: "SealedComp" },
      );

      // Legitimate post-setup child scope usage and metadata reads succeed
      v.el.click();
      expect(onClickSlot).toHaveBeenCalledWith(false, false, 3, "SealedComp");

      // Post-setup mutations via stale h / svg / h.scope throw immediately in dev mode
      expect(() => staleH("span", "late")).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => svg(staleH, "circle", { r: 4 })).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => staleH.scope.use(() => {})).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => staleH.scope.useAll([() => {}])).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => staleH.scope.adopt({}, () => {})).toThrow(/Cannot use `h` or register resources on `h\.scope`/);

      v.dispose();
      expect(dynamicCleanupCalls).toBe(2);

      // Branch scopes in when / each are sealed after setup too
      let whenH!: H;
      const show$ = writable(true);
      const wv = when(show$, (h) => {
        whenH = h;
        return h("span", "ok");
      });
      expect(() => whenH("span")).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => whenH.scope.use(() => {})).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      wv.dispose();

      let rowH!: H;
      const items$ = writable([{ id: "1" }]);
      const ev = each(
        items$,
        (it) => it.id,
        (h) => {
          rowH = h;
          return h("li", "row");
        },
      );
      expect(() => rowH("li")).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      expect(() => rowH.scope.use(() => {})).toThrow(/Cannot use `h` or register resources on `h\.scope`/);
      ev.dispose();

      // Imperative createH(scope) is never sealed
      const impScope = scope();
      const impH = createH(impScope);
      expect(impH("div").tagName).toBe("DIV");
      impScope.use(() => {});
      impScope.dispose();
    });

    expect(report.leaks).toEqual([]);

    // Production mode disables post-setup sealing completely
    setDevMode(false);
    let prodH!: H;
    const prodView = view((h) => {
      prodH = h;
      return h("div");
    });
    expect(prodH("span").tagName).toBe("SPAN");
    expect(svg(prodH, "circle").tagName).toBe("circle");
    prodH.scope.use(() => {});
    prodView.dispose();
  });
});
