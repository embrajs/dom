import { scope, scopeOne, scopeSet } from "@embra/disposable";
import { formatTree, inspect, trackLeaks } from "@embra/disposable/debug";
import { flush, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { bindText, el, isView, listen, mount, type View, type ViewScope, view, when } from "../src";
import { setDevMode } from "./setup";

class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(initial = "") {
    this.#input = el("input", { type: "search", value: initial });
    this.el = el("div", { className: "search-box" }, this.#input);
  }

  get value(): string {
    return this.#input.value;
  }

  reset(): void {
    this.#input.value = "";
  }
}

describe("isView", () => {
  it("identifies View objects across all value shapes", () => {
    const v = view(() => el("div"));
    expect(isView(v)).toBe(true);
    expect(isView(null)).toBe(false);
    expect(isView(undefined)).toBe(false);
    expect(isView(el("div"))).toBe(false);
    expect(isView({ el: el("div") })).toBe(false);
    expect(isView({ el: "not-a-node", dispose: () => {} })).toBe(false);
    v.dispose();
  });
});

describe("view & ViewScope", () => {
  it("composes child Views via s.view(), widgets via s.use(), returns child View directly, and disposes cleanly", () => {
    const report = trackLeaks(() => {
      const disposed: string[] = [];

      const Child = (label: string) =>
        view(
          (s) => {
            s.use(() => disposed.push(label));
            return el("span", label);
          },
          { name: `Child:${label}` },
        );

      const Parent = () =>
        view(function ParentSetup(s) {
          const box = s.use(new SearchBox("init"));
          const show = false;
          const extra: View<HTMLSpanElement> | undefined = undefined;
          const root = el(
            "section",
            box.el,
            s.view(Child("A")),
            s.view(show && Child("never")),
            s.view(null),
            s.view(extra),
          );
          s.useAll([() => disposed.push("parent-useAll")]);
          s.adopt(root, () => disposed.push("parent-adopt"));
          box.reset();
          expect(box.value).toBe("");
          return root;
        });

      const rootScope = scope({ name: "Root" });
      const app = rootScope.use(Parent());
      expect(app.el.querySelectorAll("span")).toHaveLength(1);
      expect(app.el.textContent).toBe("A");
      const tree = formatTree(rootScope);
      expect(tree).toContain("ParentSetup");
      expect(tree).toContain("SearchBox");
      expect(tree).toContain("Child:A");

      rootScope.dispose();
      expect(disposed).toEqual(["parent-adopt", "parent-useAll", "A"]);

      // Returning a child View directly from view() adopts it and unwraps its el
      let innerDisposed = false;
      const Wrapper = () =>
        view(() =>
          view((s) => {
            s.use(() => {
              innerDisposed = true;
            });
            return el("p", "wrapped");
          }),
        );
      const wrapped = Wrapper();
      expect(wrapped.el).toBeInstanceOf(HTMLParagraphElement);
      expect(wrapped.el.textContent).toBe("wrapped");
      wrapped.dispose();
      expect(innerDisposed).toBe(true);
    });

    expect(report.leaks).toEqual([]);
  });

  it("rolls back registered resources when view() callback throws", () => {
    const report = trackLeaks(() => {
      const cleaned = vi.fn();
      expect(() =>
        view((s) => {
          s.use(cleaned);
          throw new Error("boom");
        }),
      ).toThrow("boom");
      expect(cleaned).toHaveBeenCalledTimes(1);
    });
    expect(report.leaks).toEqual([]);
  });

  it("enforces dev guards (sealed scope, outer scope leak, invalid s.view arg) and disables them in prod", () => {
    const report = trackLeaks(() => {
      let staleS!: ViewScope;
      let dynamicCleanup = 0;

      const v = view(
        (s) => {
          staleS = s;
          const slot = s.use(scopeOne());
          const pool = s.use(scopeSet());
          const btn = el("button", "run");
          s.use(
            listen(btn, "click", () => {
              slot.use(() => {
                dynamicCleanup++;
              });
              pool.use(() => {
                dynamicCleanup++;
              });
              expect(s.disposed).toBe(false);
              expect(s.signal.aborted).toBe(false);
              expect(inspect(s).name).toBe("GuardedComp");
            }),
          );
          return btn;
        },
        { name: "GuardedComp" },
      );

      v.el.click();

      // Post-setup calls on sealed scope throw
      expect(() => staleS.use(() => {})).toThrow(/Cannot register resources on `s` after/);
      expect(() => staleS.useAll([() => {}])).toThrow(/Cannot register resources on `s` after/);
      expect(() => staleS.adopt({}, () => {})).toThrow(/Cannot register resources on `s` after/);
      expect(() => staleS.view(null)).toThrow(/Cannot register resources on `s` after/);

      v.dispose();
      expect(dynamicCleanup).toBe(2);

      // Invalid s.view() argument in dev mode
      expect(() =>
        view((s) => {
          s.view(el("div") as any);
          return el("div");
        }),
      ).toThrow(/s\.view\(\) expects a View/);

      // Outer ViewScope used inside nested view() throws
      expect(() =>
        view((outer) => {
          const inner = view(() => {
            outer.use(() => {});
            return el("span");
          });
          return el("div", outer.view(inner));
        }),
      ).toThrow(/Outer `ViewScope` cannot register/);

      // ViewScope hides dispose/flush at compile time
      const _typeCheck = (s: ViewScope) => {
        // @ts-expect-error dispose hidden on ViewScope
        s.dispose();
        // @ts-expect-error flush hidden on ViewScope
        s.flush();
      };
      expect(_typeCheck).toBeTypeOf("function");
    });

    expect(report.leaks).toEqual([]);

    // Production mode uses bare ViewScopeImpl (covers ViewScopeImpl.view for both truthy and falsy)
    setDevMode(false);
    const prodDisposed = vi.fn();
    let prodS!: ViewScope;
    const prodApp = view((s) => {
      prodS = s;
      const child = view((cs) => {
        cs.use(prodDisposed);
        return el("span", "prod");
      });
      return el("div", s.view(child), s.view(null), s.view(false), s.view(undefined));
    });
    expect(prodApp.el.textContent).toBe("prod");
    // Prod mode does not seal
    prodS.use(() => {});
    prodApp.dispose();
    expect(prodDisposed).toHaveBeenCalledTimes(1);
  });
});

describe("mount", () => {
  it("mounts Nodes, Fragments, Views, and null/false into Element, ShadowRoot, DocumentFragment, and Comment", () => {
    const report = trackLeaks(() => {
      // Null / undefined / false target -> no-op disposer
      const host = el("div");
      const noop = mount(host, null);
      noop();
      expect(host.childNodes.length).toBe(0);

      // Raw Node + ShadowRoot host
      const shadowHost = el("div");
      const shadow = shadowHost.attachShadow({ mode: "open" });
      const unmountShadow = mount(shadow, el("p", "shadow"));
      expect(shadow.textContent).toBe("shadow");
      unmountShadow();
      expect(shadow.childNodes.length).toBe(0);

      // Static DocumentFragment + Comment anchor
      const anchor = document.createComment("slot");
      host.append(anchor);
      const frag = document.createDocumentFragment();
      frag.append(el("span", "a"), el("span", "b"));
      const unmountFrag = mount(anchor, frag);
      expect(host.textContent).toBe("ab");
      unmountFrag();
      expect(host.textContent).toBe("");
      expect(host.childNodes.length).toBe(1); // anchor remains

      // Empty DocumentFragment
      const emptyFrag = document.createDocumentFragment();
      const unmountEmpty = mount(host, emptyFrag);
      unmountEmpty();

      // View into DocumentFragment host
      const fragHost = document.createDocumentFragment();
      let viewDisposed = false;
      const unmountView = mount(
        fragHost,
        view((s) => {
          s.use(() => {
            viewDisposed = true;
          });
          return el("b", "bold");
        }),
      );
      expect(fragHost.childNodes.length).toBe(1);
      unmountView();
      expect(viewDisposed).toBe(true);
      expect(fragHost.childNodes.length).toBe(0);
    });

    expect(report.leaks).toEqual([]);
  });

  it("mounts control-flow dynamicFrags without pinning initial nodes, including Comment host and view(() => when(...))", () => {
    const report = trackLeaks(() => {
      const host = el("div");
      const flag$ = writable(true);
      const label$ = writable("first");

      // Mount control-flow wrapped in view() via s.view()
      const wrapped = view((s) =>
        s.view(
          when(flag$, (bs) => {
            const p = el("p");
            bs.use(bindText(p, label$));
            return p;
          }),
        ),
      );
      const unmount = mount(host, wrapped);
      const initialP = host.querySelector("p") as HTMLParagraphElement;
      expect(initialP.textContent).toBe("first");

      // Spy on initialP.remove: switching flag$ removes initialP once; unmount must NOT touch initialP again
      const removeSpy = vi.spyOn(initialP, "remove");
      flag$.set(false);
      flush();
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(host.querySelector("p")).toBe(null);

      unmount();
      // Proves mount() did not snapshot initialP in a nodes[] closure
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(host.childNodes.length).toBe(0);
      removeSpy.mockRestore();

      // Mount dynamicFrag before a connected Comment anchor
      const anchor = document.createComment("mount-anchor");
      host.append(anchor);
      const show$ = writable(true);
      const unmountBeforeComment = mount(
        anchor,
        when(show$, () => el("span", "before-comment")),
      );
      expect(host.textContent).toBe("before-comment");
      unmountBeforeComment();
      expect(host.textContent).toBe("");
      expect(host.childNodes.length).toBe(1);
    });

    expect(report.leaks).toEqual([]);
  });

  it("rejects detached Comment anchors, raw control-flow fragments, and mixed fragments in dev mode", () => {
    const report = trackLeaks(() => {
      // Detached Comment throws even when target is null
      const detached = document.createComment("detached");
      expect(() => mount(detached, null)).toThrow(/detached Comment anchor/);

      const host = el("div");
      const show$ = writable(true);

      // Raw control-flow DocumentFragment without View throws
      const rawWhen = when(show$, () => el("span", "x"));
      expect(() => mount(host, rawWhen.el)).toThrow(/raw control-flow DocumentFragment/);
      rawWhen.dispose();

      // Manually mixed DocumentFragment containing a control-flow anchor throws
      const mixedFrag = document.createDocumentFragment();
      const innerWhen = when(show$, () => el("span", "y"));
      mixedFrag.append(el("h1", "header"), innerWhen.el);
      expect(() => mount(host, mixedFrag)).toThrow(/containing a control-flow anchor mixed/);
      innerWhen.dispose();

      // Wrapping control flow inside an Element in a DocumentFragment is valid
      const safeFrag = document.createDocumentFragment();
      const safeWhen = when(show$, () => el("span", "ok"));
      safeFrag.append(el("div", safeWhen.el));
      const unmountSafe = mount(host, safeFrag);
      expect(host.textContent).toBe("ok");
      unmountSafe();
      safeWhen.dispose();
    });

    expect(report.leaks).toEqual([]);

    // Production mode skips dev checks
    setDevMode(false);
    const host = el("div");
    const show$ = writable(true);
    const w = when(show$, () => el("span", "p"));
    const unmount = mount(host, w.el);
    expect(host.textContent).toBe("p");
    unmount();
    w.dispose();
  });
});
