import { scope } from "@embra/disposable";
import { formatTree, trackLeaks } from "@embra/disposable/debug";
import { derived, flush, reactiveList, reactiveMap, reactiveSet, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { bindText, each, el, isView, match, mount, type View, type ViewScope, view, when } from "../src";
import { setDevMode } from "./setup";

describe("when", () => {
  it("keeps DOM stable across present updates, treats 0 and empty string as present, and exposes formatTree", () => {
    const report = trackLeaks(() => {
      const val$ = writable<number | string | null | undefined | false>(0);
      let renderCount = 0;

      const rootScope = scope({ name: "Root" });
      const app = rootScope.use(
        view(
          (s) =>
            el(
              "div",
              s.h(
                when(val$, (bs, v$) => {
                  renderCount++;
                  const span = el("span");
                  bs.use(
                    bindText(
                      span,
                      derived(v$, (v) => `v=${String(v)}`),
                    ),
                  );
                  return span;
                }),
              ),
            ),
          { name: "WhenHost" },
        ),
      );

      expect(renderCount).toBe(1);
      expect(app.el.textContent).toBe("v=0");
      const spanEl = app.el.querySelector("span");
      expect(spanEl).not.toBe(null);

      const tree = formatTree(rootScope);
      expect(tree).toContain("WhenHost");
      expect(tree).toContain("when");
      expect(tree).toContain("branch");

      // Empty string is present -> updates in place without rebuilding DOM
      val$.set("");
      flush();
      expect(renderCount).toBe(1);
      expect(app.el.querySelector("span")).toBe(spanEl);
      expect(app.el.textContent).toBe("v=");

      // Absent -> disposes branch and removes DOM
      val$.set(false);
      flush();
      expect(app.el.querySelector("span")).toBe(null);

      // Present again -> remounts cleanly
      val$.set(42);
      flush();
      expect(renderCount).toBe(2);
      expect(app.el.textContent).toBe("v=42");

      rootScope.dispose();
      expect(app.el.childNodes.length).toBe(0);
    });

    expect(report.leaks).toEqual([]);
  });

  it("supports fallback, View / Fragment / null results, nested control flow (direct & s.h), and teardown-before-setup", () => {
    const report = trackLeaks(() => {
      const user$ = writable<{ name: string } | null | undefined>(null);
      const events: string[] = [];
      let fallbackMounts = 0;

      function UserBadge(u$: ReturnType<typeof writable<{ name: string }>>): View<DocumentFragment> {
        return view((s) => {
          events.push("mount:user");
          s.use(() => events.push("dispose:user"));
          const b = el("b");
          s.use(
            bindText(
              b,
              derived(u$, (u) => u.name),
            ),
          );
          const frag = document.createDocumentFragment();
          frag.append(b, document.createTextNode("!"));
          return frag;
        });
      }

      const region = when(
        user$,
        (_, u$) => UserBadge(u$ as ReturnType<typeof writable<{ name: string }>>),
        (s) => {
          fallbackMounts++;
          events.push("mount:fallback");
          s.use(() => events.push("dispose:fallback"));
          return el("p", "empty");
        },
      );
      expect(isView(region)).toBe(true);

      const app = view((s) => el("div", s.h(region)));
      expect(fallbackMounts).toBe(1);
      expect(app.el.textContent).toBe("empty");

      // Staying absent (null -> undefined) does not remount fallback
      user$.set(undefined);
      flush();
      expect(fallbackMounts).toBe(1);

      // Absent -> present: teardown-before-setup (fallback disposed BEFORE user mounts)
      user$.set({ name: "Ada" });
      flush();
      expect(events).toEqual(["mount:fallback", "dispose:fallback", "mount:user"]);
      expect(app.el.textContent).toBe("Ada!");

      // Present -> absent: teardown-before-setup
      user$.set(null);
      flush();
      expect(events).toEqual(["mount:fallback", "dispose:fallback", "mount:user", "dispose:user", "mount:fallback"]);
      expect(app.el.textContent).toBe("empty");

      // Null / empty DocumentFragment branch results
      const empty$ = writable<boolean>(true);
      const emptyApp = view((s) =>
        el(
          "div",
          s.h(
            when(
              empty$,
              () => null,
              () => document.createDocumentFragment(),
            ),
          ),
        ),
      );
      expect(emptyApp.el.textContent).toBe("");
      empty$.set(false);
      flush();
      expect(emptyApp.el.textContent).toBe("");
      emptyApp.dispose();

      // Nested control flow: returning View directly AND via s.h() without memory pinning
      const outer$ = writable(true);
      const inner$ = writable(true);
      const host = el("div");
      const unmount1 = mount(
        host,
        when(outer$, () => when(inner$, () => el("span", "nested-direct"))),
      );
      expect(host.textContent).toBe("nested-direct");
      inner$.set(false);
      flush();
      expect(host.textContent).toBe("");
      inner$.set(true);
      flush();
      expect(host.textContent).toBe("nested-direct");
      unmount1();
      expect(host.childNodes.length).toBe(0);

      const unmount2 = mount(
        host,
        when(outer$, (s) => s.h(when(inner$, () => el("span", "nested-sview")))),
      );
      expect(host.textContent).toBe("nested-sview");
      unmount2();
      expect(host.childNodes.length).toBe(0);

      app.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("recovers cleanly when a branch throws during initial mount or switch without leaking scopes", () => {
    const report = trackLeaks(() => {
      // 1. Initial mount throws -> cleans up partial branch & owner scope
      const initCleaned = vi.fn();
      expect(() =>
        when(writable(true), (s) => {
          s.use(initCleaned);
          throw new Error("init boom");
        }),
      ).toThrow("init boom");
      expect(initCleaned).toHaveBeenCalledTimes(1);

      // 2. Branch switch throws -> old branch disposed, partial new branch disposed, activeKey reset so retry works
      const flag$ = writable(false);
      let shouldThrow = true;
      const oldCleaned = vi.fn();
      const partialCleaned = vi.fn();
      const host = el("div");

      const unmount = mount(
        host,
        when(
          flag$,
          (s) => {
            s.use(partialCleaned);
            if (shouldThrow) {
              throw new Error("switch boom");
            }
            return el("span", "recovered");
          },
          (s) => {
            s.use(oldCleaned);
            return el("span", "fallback");
          },
        ),
      );

      expect(host.textContent).toBe("fallback");
      flag$.set(true);
      expect(() => flush()).toThrow("switch boom");
      expect(oldCleaned).toHaveBeenCalledTimes(1);
      expect(partialCleaned).toHaveBeenCalledTimes(1);
      expect(host.textContent).toBe("");

      // Flip back and retry true after error clears -> renders cleanly (activeKey was not stuck on true)
      shouldThrow = false;
      flag$.set(false);
      flush();
      expect(host.textContent).toBe("fallback");
      flag$.set(true);
      flush();
      expect(host.textContent).toBe("recovered");

      unmount();
    });

    expect(report.leaks).toEqual([]);
  });
});

describe("match", () => {
  type AsyncState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; count: number };

  it("matches primitive keys (including nullable sources and Object.prototype keys) with 2 arguments", () => {
    const report = trackLeaks(() => {
      const tab$ = writable<"files" | "search" | "other" | null | undefined>("files");
      const disposed: string[] = [];

      const rootScope = scope({ name: "Root" });
      const app = rootScope.use(
        view(
          (s) =>
            el(
              "div",
              s.h(
                match(tab$, (bs, tab) => {
                  if (tab !== "files" && tab !== "search") return null;
                  bs.use(() => disposed.push(tab));
                  return el("p", tab === "files" ? "Files pane" : "Search pane");
                }),
              ),
            ),
          { name: "MatchHost" },
        ),
      );

      expect(app.el.textContent).toBe("Files pane");
      expect(formatTree(rootScope)).toContain("match");

      tab$.set("search");
      flush();
      expect(disposed).toEqual(["files"]);
      expect(app.el.textContent).toBe("Search pane");

      // Nullable source clears active branch
      tab$.set(null);
      flush();
      expect(disposed).toEqual(["files", "search"]);
      expect(app.el.textContent).toBe("");

      // Repeated null is a no-op
      tab$.set(null);
      flush();
      expect(app.el.textContent).toBe("");

      tab$.set(undefined);
      flush();
      expect(app.el.textContent).toBe("");

      // Unhandled and Object.prototype keys clear cleanly
      tab$.set("other");
      flush();
      expect(app.el.textContent).toBe("");

      tab$.set("toString" as "other");
      flush();
      expect(app.el.textContent).toBe("");

      rootScope.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("switches branches by discriminant property on nullable tagged unions and updates same-key branch in place", () => {
    const report = trackLeaks(() => {
      const state$ = writable<AsyncState | null | undefined>({ status: "loading" });
      let readyMounts = 0;

      const app = view((s) =>
        el(
          "div",
          s.h(
            match(state$, "status", {
              loading: () => el("span", "loading"),
              error: (bs, err$) => {
                const span = el("span");
                bs.use(
                  bindText(
                    span,
                    derived(err$, (e) => `err:${e.message}`),
                  ),
                );
                return span;
              },
              ready: (bs, r$) => {
                readyMounts++;
                const span = el("span");
                bs.use(
                  bindText(
                    span,
                    derived(r$, (r) => `count:${r.count}`),
                  ),
                );
                return span;
              },
            }),
          ),
        ),
      );

      expect(app.el.textContent).toBe("loading");

      state$.set({ status: "ready", count: 1 });
      flush();
      expect(readyMounts).toBe(1);
      const readySpan = app.el.querySelector("span");
      expect(readySpan).not.toBe(null);
      expect(app.el.textContent).toBe("count:1");

      // Same-key update keeps DOM node intact
      state$.set({ status: "ready", count: 2 });
      flush();
      expect(readyMounts).toBe(1);
      expect(app.el.querySelector("span")).toBe(readySpan);
      expect(app.el.textContent).toBe("count:2");

      // Nullable transition clears branch
      state$.set(null);
      flush();
      expect(app.el.textContent).toBe("");

      state$.set({ status: "error", message: "boom" });
      flush();
      expect(app.el.textContent).toBe("err:boom");

      app.dispose();
    });

    expect(report.leaks).toEqual([]);
  });
});

describe("each", () => {
  it("reconciles keyed arrays without moving untouched nodes and exposes formatTree", () => {
    const report = trackLeaks(() => {
      const items$ = writable([
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
      ]);
      const disposedKeys: string[] = [];

      const rootScope = scope({ name: "Root" });
      const app = rootScope.use(
        view(
          (s) =>
            el(
              "ul",
              s.h(
                each(
                  items$,
                  (item) => item.id,
                  (rs, item$, index$) => {
                    const id = item$.peek().id;
                    rs.use(() => disposedKeys.push(id));
                    const li = el("li", { attrs: { "data-id": id } });
                    rs.use(
                      bindText(
                        li,
                        derived([item$, index$], (it, idx) => `${idx}:${it.label}`),
                      ),
                    );
                    return li;
                  },
                ),
              ),
            ),
          { name: "EachHost" },
        ),
      );

      const container = app.el;
      const liA = container.querySelector('[data-id="a"]');
      const liB = container.querySelector('[data-id="b"]');
      const liC = container.querySelector('[data-id="c"]');
      expect(Array.from(container.children).map((c) => c.textContent)).toEqual(["0:A", "1:B", "2:C"]);

      const tree = formatTree(rootScope);
      expect(tree).toContain("EachHost");
      expect(tree).toContain("each");
      expect(tree).toContain("row");

      const beforeSpy = vi.spyOn(Comment.prototype, "before");
      const elemBeforeSpy = vi.spyOn(Element.prototype, "before");

      // Same order, content update -> zero DOM moves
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

      // Append -> only 1 DOM insert for D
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
      rootScope.dispose();
      expect(container.childNodes.length).toBe(0);
      expect(disposedKeys).toEqual(["b", "a", "c", "d"]);
    });

    expect(report.leaks).toEqual([]);
  });

  it("consumes ReactiveList.$, ReactiveSet.$, ReactiveMap.$, multi-node Fragments, and null items", () => {
    const report = trackLeaks(() => {
      // 1. ReactiveList.$ + DocumentFragment + null item
      const list = reactiveList([{ id: 1, v: "one" }]);
      const host = el("div");
      const unmountList = mount(
        host,
        each(
          list.$,
          (it) => it.id,
          (s, item$) => {
            if (item$.peek().id === 0) {
              return null;
            }
            const span = el("span");
            s.use(
              bindText(
                span,
                derived(item$, (it) => it.v),
              ),
            );
            const frag = document.createDocumentFragment();
            frag.append(span, document.createTextNode(";"));
            return frag;
          },
        ),
      );
      expect(host.textContent).toBe("one;");
      list.push({ id: 0, v: "skip" }, { id: 2, v: "two" });
      flush();
      expect(host.textContent).toBe("one;two;");
      list.splice(0, 1);
      flush();
      expect(host.textContent).toBe("two;");
      unmountList();
      expect(host.childNodes.length).toBe(0);
      list.dispose();

      // 2. ReactiveSet.$
      const set = reactiveSet(["x", "y"]);
      const unmountSet = mount(
        host,
        each(
          set.$,
          (v) => v,
          (_, item$) => el("span", item$.peek()),
        ),
      );
      expect(host.textContent).toBe("xy");
      set.add("z");
      set.delete("x");
      flush();
      expect(host.textContent).toBe("yz");
      unmountSet();
      set.dispose();

      // 3. ReactiveMap.$
      const map = reactiveMap<string, number>([
        ["a", 1],
        ["b", 2],
      ]);
      const unmountMap = mount(
        host,
        each(
          map.$,
          ([k]) => k,
          (s, entry$) => {
            const span = el("span");
            s.use(
              bindText(
                span,
                derived(entry$, ([k, v]) => `${k}=${v};`),
              ),
            );
            return span;
          },
        ),
      );
      expect(host.textContent).toBe("a=1;b=2;");
      map.set("a", 10);
      flush();
      expect(host.textContent).toBe("a=10;b=2;");
      unmountMap();
      map.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("uses spec-compliant moveBefore on connected same-parent reorders, avoids HierarchyRequestError on new inserts, and resists form clobbering", () => {
    const report = trackLeaks(() => {
      const moveCalls: Node[] = [];
      // Spec-compliant moveBefore stub: throws HierarchyRequestError if disconnected or different parent
      const stubMoveBefore = function (this: Element, node: Node, child: Node | null) {
        if (!this.isConnected || node.parentNode !== this) {
          throw new DOMException("Node must already be a child of connected parent", "HierarchyRequestError");
        }
        moveCalls.push(node);
        this.insertBefore(node, child);
      };

      const ul = el("ul");
      (ul as any).moveBefore = stubMoveBefore;
      document.body.append(ul);

      const items$ = writable(["a", "b", "c"]);
      const unmount = mount(
        ul,
        each(
          items$,
          (k) => k,
          (_, item$) => el("li", item$.peek()),
        ),
      );

      expect(Array.from(ul.children).map((c) => c.textContent)).toEqual(["a", "b", "c"]);
      // Initial mount inside fragment did not call moveBefore on unconnected nodes
      expect(moveCalls).toHaveLength(0);

      // Mixed reorder + new insert on connected parent -> moveBefore for existing moved node, cursor.before for brand-new "d"
      items$.set(["c", "d", "a", "b"]);
      flush();
      expect(Array.from(ul.children).map((c) => c.textContent)).toEqual(["c", "d", "a", "b"]);
      expect(moveCalls.length).toBeGreaterThan(0);

      unmount();
      ul.remove();

      // Detached parent with moveBefore skips moveBefore safely
      const detachedUl = el("ul");
      const detachedSpy = vi.fn(stubMoveBefore);
      (detachedUl as any).moveBefore = detachedSpy;
      const dItems$ = writable(["1", "2"]);
      const unmountDetached = mount(
        detachedUl,
        each(
          dItems$,
          (k) => k,
          (_, item$) => el("li", item$.peek()),
        ),
      );
      dItems$.set(["2", "1"]);
      flush();
      expect(detachedSpy).not.toHaveBeenCalled();
      expect(Array.from(detachedUl.children).map((c) => c.textContent)).toEqual(["2", "1"]);
      unmountDetached();

      // <form><input name="moveBefore"> DOM Clobbering -> typeof form.moveBefore !== "function" -> safe fallback
      const form = el("form", el("input", { name: "moveBefore" }));
      document.body.append(form);
      expect(typeof (form as any).moveBefore).not.toBe("function");
      const fItems$ = writable(["x", "y"]);
      const unmountForm = mount(
        form,
        each(
          fItems$,
          (k) => k,
          (_, item$) => el("span", item$.peek()),
        ),
      );
      fItems$.set(["y", "x"]);
      flush();
      expect(Array.from(form.querySelectorAll("span")).map((s) => s.textContent)).toEqual(["y", "x"]);
      unmountForm();
      form.remove();
    });

    expect(report.leaks).toEqual([]);
  });

  it("disposes partial row scopes when row render throws on initial mount or update", () => {
    const report = trackLeaks(() => {
      const cleaned: string[] = [];
      const items$ = writable(["ok", "bad"]);

      // Initial mount throw on 2nd row cleans up both row 2 and row 1
      expect(() =>
        each(
          items$,
          (k) => k,
          (s, item$) => {
            const k = item$.peek();
            s.use(() => cleaned.push(k));
            if (k === "bad") {
              throw new Error("row boom");
            }
            return el("li", k);
          },
        ),
      ).toThrow("row boom");
      expect(cleaned).toEqual(["bad", "ok"]);

      // A failed update releases all new rows and preserves existing rows for retry.
      const live$ = writable(["a"]);
      const liveCleaned: string[] = [];
      const host = el("ul");
      const unmount = mount(
        host,
        each(
          live$,
          (k) => k,
          (s, item$) => {
            const k = item$.peek();
            s.use(() => liveCleaned.push(k));
            if (k === "fail") {
              throw new Error("update row boom");
            }
            return el("li", k);
          },
        ),
      );
      const original = host.firstChild;
      live$.set(["b", "a", "fail"]);
      expect(() => flush()).toThrow("update row boom");
      expect(liveCleaned).toEqual(["fail", "b"]);
      expect(host.textContent).toBe("a");
      live$.set(["a", "b"]);
      flush();
      expect(host.firstChild).toBe(original);
      expect(host.textContent).toBe("ab");
      unmount();
      expect(liveCleaned).toEqual(["fail", "b", "a", "b"]);
    });

    expect(report.leaks).toEqual([]);
  });

  it("enforces dev guards across when/match/each and disables them cleanly in prod mode", () => {
    const report = trackLeaks(() => {
      // 1. Duplicate key in each
      expect(() =>
        each(
          writable([{ id: "x" }, { id: "x" }]),
          (i) => i.id,
          () => el("li", "row"),
        ),
      ).toThrow("Duplicate key in each: x");

      // 2. Passing ReactiveList directly instead of list.$
      const list = reactiveList([1]);
      expect(() =>
        each(
          list as any,
          (i: number) => i,
          () => el("li"),
        ),
      ).toThrow(/pass `collection\.\$`/);
      list.dispose();

      // 3. Row returning top-level dynamic control-flow View or s.h(when(...))
      const show$ = writable(true);
      expect(() =>
        each(
          writable(["a"]),
          (k) => k,
          // @ts-expect-error Dynamic fragments cannot serve as stable row roots.
          () => when(show$, () => el("span", "bad")),
        ),
      ).toThrow(/each\(\) row renderer cannot return a control-flow View/);

      expect(() =>
        each(
          writable(["a"]),
          (k) => k,
          // @ts-expect-error Dynamic fragments cannot serve as stable row roots.
          (s) => s.h(when(show$, () => el("span", "bad"))),
        ),
      ).toThrow(/each\(\) row renderer cannot return a control-flow View/);

      // 4. Branch returning raw control-flow DocumentFragment without View or s.h()
      let strayWhen!: View<DocumentFragment>;
      expect(() =>
        when(show$, () => {
          strayWhen = when(show$, () => el("span", "raw"));
          return strayWhen.el;
        }),
      ).toThrow(/raw control-flow DocumentFragment/);
      strayWhen.dispose();

      // 5. Branch returning manually mixed DocumentFragment containing control-flow anchor
      expect(() =>
        when(show$, (s) => {
          const frag = document.createDocumentFragment();
          frag.append(el("h1", "title"), s.h(when(show$, () => el("span", "inner"))));
          return frag;
        }),
      ).toThrow(/DocumentFragment containing a control-flow anchor mixed/);

      // 6. Outer ViewScope leak inside when / each
      expect(() =>
        view((outer) =>
          el(
            "div",
            outer.h(
              when(show$, () => {
                outer.use(() => {});
                return el("span");
              }),
            ),
          ),
        ),
      ).toThrow(/Outer `ViewScope` cannot register/);

      expect(() =>
        view((outer) =>
          el(
            "ul",
            outer.h(
              each(
                writable(["1"]),
                (k) => k,
                () => {
                  outer.use(() => {});
                  return el("li");
                },
              ),
            ),
          ),
        ),
      ).toThrow(/Outer `ViewScope` cannot register/);

      // 7. Sealed ViewScope after when / each branch setup returns
      let whenS!: ViewScope;
      const wv = when(show$, (s) => {
        whenS = s;
        return el("span", "ok");
      });
      expect(() => whenS.use(() => {})).toThrow(/Cannot register resources on `s` after/);
      wv.dispose();

      let rowS!: ViewScope;
      const ev = each(
        writable(["1"]),
        (k) => k,
        (s) => {
          rowS = s;
          return el("li", "row");
        },
      );
      expect(() => rowS.use(() => {})).toThrow(/Cannot register resources on `s` after/);
      ev.dispose();
    });

    expect(report.leaks).toEqual([]);

    // Production mode disables all dev guards across when / match / each
    setDevMode(false);
    const absent$ = writable<boolean>(false);
    const nested$ = writable<boolean>(true);
    const tab$ = writable<"a" | "b">("a");
    const keyed$ = writable<{ k: "a"; v: number } | { k: "b"; v: number } | null>({ k: "a", v: 1 });
    const dup$ = writable([{ id: "x" }, { id: "x" }]);
    const prodApp = view((s) =>
      el(
        "div",
        s.h(
          when(
            absent$,
            () => el("span", "on"),
            () => when(nested$, () => el("span", "fb")),
          ),
        ),
        s.h(match(tab$, (_, tab) => (tab === "a" ? el("span", "A") : null))),
        s.h(match(keyed$, "k", { a: (_, v$) => el("span", String(v$.peek().v)) })),
        s.h(
          each(
            dup$,
            (i) => i.id,
            () => el("span", "r"),
          ),
        ),
      ),
    );
    expect(prodApp.el.textContent).toBe("fbA1r");
    prodApp.dispose();
  });
});

describe("match identities", () => {
  it("passes raw values, including nullish values, and skips SameValueZero repeats", () => {
    const value = writable<number | null | undefined>(null, { equal: false });
    const seen: (number | null | undefined)[] = [];
    const region = match(value, (s, v) => {
      seen.push(v);
      return s.h("span", String(v));
    });
    for (const v of [undefined, NaN, NaN, 0, -0, 1]) {
      value.set(v);
      flush();
    }
    expect(seen).toEqual([null, undefined, NaN, 0, 1]);
    region.dispose();
  });
  it("keeps a focused input while updating a NaN-keyed branch", () => {
    const state = writable({ key: NaN, title: "one" });
    const stop = mount(
      document.body,
      match(state, "key", { NaN: (s, v) => s.h("input", { title: s.use(derived(v, (x) => x.title)) }) }),
    );
    const input = document.body.querySelector('input[title="one"]') as HTMLInputElement;
    input.focus();
    state.set({ key: NaN, title: "two" });
    flush();
    expect(document.activeElement).toBe(input);
    expect(input.title).toBe("two");
    stop();
  });
  it("retries the same component after failed setup and insertion", () => {
    const report = trackLeaks(() => {
      const host = el("div");
      const clean = vi.fn();
      let attempt = 0;
      const Page = () =>
        view((s) => {
          s.use(clean);
          if (++attempt === 1) throw Error("failed");
          return attempt === 2 ? document : s.h("section", "done");
        });
      const page = writable<null | typeof Page>(null, { equal: false });
      const stop = mount(
        host,
        match(page, (s, Component) => (Component ? s.h(Component()) : s.h("p", "before"))),
      );
      page.set(Page);
      expect(() => flush()).toThrow("failed");
      expect(host.textContent).toBe("");
      page.set(Page);
      expect(() => flush()).toThrow();
      expect(clean).toHaveBeenCalledTimes(2);
      page.set(Page);
      flush();
      expect(host.textContent).toBe("done");
      stop();
      expect(clean).toHaveBeenCalledTimes(3);
    });
    expect(report.leaks).toEqual([]);
  });
});
