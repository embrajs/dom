import { scope, scopeSet } from "@embra/disposable";
import { inspect, trackLeaks } from "@embra/disposable/debug";
import { flush, type Writable, writable } from "@embra/reactivity";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { type BindSpec, createH, isView, type MaybeReadable, mount, type View, view } from "../src";
import { setDevMode } from "./setup";

describe("view, createH, isView, mount", () => {
  it("creates native typed HTMLElements from HTML and custom tag names", () => {
    const s = scope();
    const h = createH(s);

    expect(h.scope).toBe(s);

    const card = h("div", { class: "card elevated" });
    expect(card).toBeInstanceOf(HTMLDivElement);
    expect(card.className).toBe("card elevated");
    expect(card.id).toBe("");

    const app = h("div", { id: "app", class: "shell" });
    expect(app).toBeInstanceOf(HTMLDivElement);
    expect(app.id).toBe("app");
    expect(app.className).toBe("shell");

    const input = h("input", { id: "q", class: "search", type: "search" });
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input.id).toBe("q");
    expect(input.className).toBe("search");
    expect(input.type).toBe("search");

    const custom = h("my-widget", { class: "open" });
    expect(custom.tagName).toBe("MY-WIDGET");
    expect(custom.className).toBe("open");

    // Compile-time guard: flattened BindSpec omits readonly, methods, on*, aria*, and conflicting keys
    type DivKeys = keyof BindSpec<HTMLDivElement>;
    expectTypeOf<
      Extract<
        DivKeys,
        | "className"
        | "classList"
        | "textContent"
        | "innerHTML"
        | "onclick"
        | "ariaLabel"
        | "tagName"
        | "focus"
        | "value"
        | "checked"
      >
    >().toBeNever();
    expectTypeOf<BindSpec<HTMLProgressElement>["value"]>().toEqualTypeOf<MaybeReadable<number> | undefined>();
    expectTypeOf<BindSpec<HTMLInputElement>["value"]>().toEqualTypeOf<MaybeReadable<string> | undefined>();

    s.dispose();
  });

  it("supports view() for Node/View results, ScopeOptions, construction-error cleanup, and prod mode", () => {
    const report = trackLeaks(() => {
      const count$ = writable(1);
      const cleanup = vi.fn();

      // Node result + ScopeOptions
      const counter = view(
        (h) => {
          expect(inspect(h.scope).name).toBe("Counter");
          h.scope.use(cleanup);
          return h("div", ["Count: ", count$]);
        },
        { name: "Counter" },
      );
      expect(isView(counter)).toBe(true);
      expect(counter.el).toBeInstanceOf(HTMLDivElement);
      expect(counter.el.textContent).toBe("Count: 1");

      count$.set(2);
      flush();
      expect(counter.el.textContent).toBe("Count: 2");
      counter.dispose();
      expect(cleanup).toHaveBeenCalledTimes(1);

      // Returning a child View adopts it into the outer view scope
      const innerCleanup = vi.fn();
      const outerCleanup = vi.fn();
      const wrapped = view((h) => {
        h.scope.use(outerCleanup);
        return view((innerH) => {
          innerH.scope.use(innerCleanup);
          return innerH("span", "inner");
        });
      });
      expect(wrapped.el).toBeInstanceOf(HTMLSpanElement);
      expect(wrapped.el.textContent).toBe("inner");
      wrapped.dispose();
      expect(innerCleanup).toHaveBeenCalledTimes(1);
      expect(outerCleanup).toHaveBeenCalledTimes(1);

      // Throwing inside view() disposes already-registered resources with zero leaks
      const partialCleanup = vi.fn();
      expect(() =>
        view((h) => {
          h.scope.use(partialCleanup);
          throw new Error("boom");
        }),
      ).toThrow("boom");
      expect(partialCleanup).toHaveBeenCalledTimes(1);

      // Production mode skips dev_runInBranchScope
      setDevMode(false);
      const prodView = view((h) => h("p", "prod"));
      expect(prodView.el.textContent).toBe("prod");
      prodView.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("supports spec, inline variable capture, all child forms (including nested arrays), and adopts View children", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = createH(s);
      const count$ = writable<number | null>(1);
      const childDisposed = vi.fn();
      const rawSpan = document.createElement("span");
      rawSpan.textContent = "raw";

      function ChildWidget(): View<HTMLParagraphElement> {
        return view((ch) => {
          ch.scope.use(childDisposed);
          return ch("p", { class: "child" }, "widget");
        });
      }

      let capturedInput: HTMLInputElement;
      const refCleanup = vi.fn();
      let childCountInRef = -1;
      const root = h(
        "section",
        {
          class: ["root", "extra"],
          ref: (el) => {
            childCountInRef = el.children.length;
            return refCleanup;
          },
        },
        [
          (capturedInput = h("input", { class: "q", attrs: { type: "text" } })),
          h("div", "text"),
          h("div", 99),
          h("div", count$),
          h("div", [null, undefined, false, [rawSpan]]),
          h("div"),
          ChildWidget(),
        ],
      );

      expect(root).toBeInstanceOf(HTMLElement);
      expect(childCountInRef).toBe(7);
      expect(root.className).toBe("root extra");
      expect(capturedInput).toBeInstanceOf(HTMLInputElement);
      expect(root.children[0]).toBe(capturedInput);
      expect(root.children[1].textContent).toBe("text");
      expect(root.children[2].textContent).toBe("99");
      expect(root.children[3].textContent).toBe("1");
      expect(root.children[4].textContent).toBe("raw");
      expect(root.children[5].textContent).toBe("");
      expect(root.children[6].textContent).toBe("widget");

      count$.set(2);
      flush();
      expect(root.children[3].textContent).toBe("2");

      count$.set(null);
      flush();
      expect(root.children[3].textContent).toBe("");

      s.dispose();
      expect(childDisposed).toHaveBeenCalledTimes(1);
      expect(refCleanup).toHaveBeenCalledTimes(1);
    });

    expect(report.leaks).toEqual([]);
  });

  it("works with scopeSet and class-based widgets via createH(this.#s)", () => {
    const report = trackLeaks(() => {
      class SearchBox implements View<HTMLDivElement> {
        readonly #s = scope({ name: "SearchBox" });
        readonly #input: HTMLInputElement;
        readonly el: HTMLDivElement;
        readonly dispose = this.#s.dispose;

        constructor(query$: Writable<string>) {
          const h = createH(this.#s);
          this.#input = h("input", { type: "search", value: query$ });
          this.el = h("div", { class: "search-box" }, [this.#input]);
        }

        get value() {
          return this.#input.value;
        }
      }

      const query$ = writable("hi");
      const box = new SearchBox(query$);
      const container = document.createElement("div");
      const unmount = mount(container, box);
      expect(box.value).toBe("hi");
      query$.set("bye");
      expect(box.value).toBe("bye");
      unmount();
      expect(container.childNodes.length).toBe(0);

      const s = scopeSet();
      const h = createH(s);
      const val$ = writable<string | null>("a");
      const span = h("span", [val$]);
      expect(span.textContent).toBe("a");

      val$.set("b");
      flush();
      expect(span.textContent).toBe("b");

      val$.set(null);
      flush();
      expect(span.textContent).toBe("");

      s.dispose();
      val$.set("c");
      flush();
      expect(span.textContent).toBe("");
    });

    expect(report.leaks).toEqual([]);
  });

  it("identifies View objects via isView and handles cross-realm DOM nodes", () => {
    const div = document.createElement("div");
    expect(isView({ el: div, dispose: () => {} })).toBe(true);
    expect(isView(div)).toBe(false);
    expect(isView({ el: "not-a-node", dispose: () => {} })).toBe(false);
    expect(isView({ el: null, dispose: () => {} })).toBe(false);
    expect(isView({ el: div })).toBe(false);
    expect(isView(null)).toBe(false);
    expect(isView("str")).toBe(false);

    // Cross-realm iframe nodes fail `instanceof Node / DocumentFragment / Comment`
    const iframe = document.createElement("iframe");
    document.body.append(iframe);
    const frameDoc = iframe.contentDocument as Document;
    const frameSpan = frameDoc.createElement("span");
    frameSpan.textContent = "x";
    const frameFrag = frameDoc.createDocumentFragment();
    frameFrag.append(frameSpan);
    const frameAnchor = frameDoc.createComment("slot");
    frameDoc.body.append(frameAnchor);

    expect(frameSpan instanceof Node).toBe(false);
    expect(frameFrag instanceof DocumentFragment).toBe(false);
    expect(frameAnchor instanceof Comment).toBe(false);
    expect(isView({ el: frameSpan, dispose: () => {} })).toBe(true);

    const unmount = mount(frameAnchor, frameFrag);
    expect(frameDoc.body.textContent).toBe("x");
    unmount();
    expect(frameDoc.body.textContent).toBe("");

    const s = scope();
    const h = createH(s);
    const host = h("div", frameSpan);
    expect(host.textContent).toBe("x");
    s.dispose();
    iframe.remove();
  });

  it("mounts Node, DocumentFragment, View, and falsy targets into Element or Comment hosts idempotently", () => {
    const report = trackLeaks(() => {
      const container = document.createElement("div");

      // Falsy target returns an idempotent ManagedDisposer (supports using / .dispose())
      const noopUnmount = mount(container, null);
      noopUnmount[Symbol.dispose]();
      noopUnmount();
      expect(container.childNodes.length).toBe(0);

      // ManagedDisposer supports TC39 `using` and auto-detaches from a parent scope on early unmount
      const parent = scope();
      const earlyEl = document.createElement("span");
      earlyEl.textContent = "early";
      const earlyUnmount = parent.use(mount(container, earlyEl));
      expect(parent.size).toBe(1);
      earlyUnmount[Symbol.dispose]();
      expect(parent.size).toBe(0);
      expect(container.childNodes.length).toBe(0);
      parent.dispose();

      // Raw Node mounted into Element
      const rawP = document.createElement("p");
      rawP.textContent = "raw";
      const unmountRaw = mount(container, rawP);
      expect(container.textContent).toBe("raw");
      unmountRaw();
      unmountRaw(); // idempotent
      expect(container.childNodes.length).toBe(0);

      // Empty DocumentFragment
      const emptyFrag = document.createDocumentFragment();
      const unmountEmpty = mount(container, emptyFrag);
      expect(container.childNodes.length).toBe(0);
      unmountEmpty();

      // View mounted before a Comment anchor between static siblings
      const header = document.createElement("header");
      header.textContent = "H";
      const anchor = document.createComment("slot");
      const footer = document.createElement("footer");
      footer.textContent = "F";
      container.append(header, anchor, footer);

      const s = scope();
      const h = createH(s);
      const frag = document.createDocumentFragment();
      frag.append(h("span", "A"), h("span", "B"));
      const fragView: View<DocumentFragment> = { el: frag, dispose: s.dispose };

      const unmountView = mount(anchor, fragView);
      expect(container.textContent).toBe("HABF");
      expect(s.disposed).toBe(false);

      unmountView();
      expect(s.disposed).toBe(true);
      expect(container.textContent).toBe("HF");
    });

    expect(report.leaks).toEqual([]);
  });
});
