import { scope, scopeSet } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { flush, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import { dom, isView, mount, type View } from "../src";
import { setDevMode } from "./setup";

describe("dom, h, isView, mount", () => {
  it("parses selectors into native typed HTMLElements and defaults missing tag to div", () => {
    const s = scope();
    const h = dom(s);

    expect(h.scope).toBe(s);

    const card = h(".card.elevated");
    expect(card).toBeInstanceOf(HTMLDivElement);
    expect(card.className).toBe("card elevated");
    expect(card.id).toBe("");

    const app = h("#app.shell");
    expect(app).toBeInstanceOf(HTMLDivElement);
    expect(app.id).toBe("app");
    expect(app.className).toBe("shell");

    const input = h("input#q.search", { attrs: { type: "search" } });
    expect(input).toBeInstanceOf(HTMLInputElement);
    expect(input.id).toBe("q");
    expect(input.className).toBe("search");
    expect(input.type).toBe("search");

    const custom = h("my-widget.open");
    expect(custom.tagName).toBe("MY-WIDGET");
    expect(custom.className).toBe("open");

    s.dispose();
  });

  it("validates selectors in dev mode and skips check in prod mode", () => {
    const s = scope();
    const h = dom(s);

    expect(() => h("")).toThrow('Invalid selector: ""');
    expect(() => h("div@root")).toThrow('Invalid selector: "div@root"');
    expect(() => h("div span")).toThrow('Invalid selector: "div span"');

    setDevMode(false);
    const el = h("span.ok");
    expect(el.tagName).toBe("SPAN");
    expect(el.className).toBe("ok");

    s.dispose();
  });

  it("supports spec, inline variable capture, all child forms, and adopts View children", () => {
    const report = trackLeaks(() => {
      const s = scope();
      const h = dom(s);
      const count$ = writable<number | null>(1);
      const childDisposed = vi.fn();
      const rawSpan = document.createElement("span");
      rawSpan.textContent = "raw";

      function ChildWidget(): View<HTMLParagraphElement> {
        const sub = scope();
        const ch = dom(sub);
        sub.use(childDisposed);
        return { el: ch("p.child", "widget"), dispose: sub.dispose };
      }

      let capturedInput: HTMLInputElement;
      const refCleanup = vi.fn();
      let childCountInRef = -1;
      const root = h(
        "section.root",
        {
          classList: { extra: true },
          ref: (el) => {
            childCountInRef = el.children.length;
            return refCleanup;
          },
        },
        [
          (capturedInput = h("input.q", { attrs: { type: "text" } })),
          h("div", "text"),
          h("div", 99),
          h("div", count$),
          h("div", [null, undefined, false, rawSpan]),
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

  it("works with scopeSet as well as scope", () => {
    const s = scopeSet();
    const h = dom(s);
    const val$ = writable("a");
    const span = h("span", [val$]);
    expect(span.textContent).toBe("a");

    val$.set("b");
    flush();
    expect(span.textContent).toBe("b");

    s.dispose();
    val$.set("c");
    flush();
    expect(span.textContent).toBe("b");
  });

  it("identifies View objects via isView", () => {
    const div = document.createElement("div");
    expect(isView({ el: div, dispose: () => {} })).toBe(true);
    expect(isView(div)).toBe(false);
    expect(isView({ el: "not-a-node", dispose: () => {} })).toBe(false);
    expect(isView({ el: div })).toBe(false);
    expect(isView(null)).toBe(false);
    expect(isView("str")).toBe(false);
  });

  it("mounts Node, DocumentFragment, View, and falsy targets into Element or Comment hosts idempotently", () => {
    const report = trackLeaks(() => {
      const container = document.createElement("div");

      // Falsy target is a safe no-op
      const noopUnmount = mount(container, null);
      noopUnmount();
      expect(container.childNodes.length).toBe(0);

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
      const h = dom(s);
      const frag = document.createDocumentFragment();
      frag.append(h("span", "A"), h("span", "B"));
      const view: View<DocumentFragment> = { el: frag, dispose: s.dispose };

      const unmountView = mount(anchor, view);
      expect(container.textContent).toBe("HABF");
      expect(s.disposed).toBe(false);

      unmountView();
      expect(s.disposed).toBe(true);
      expect(container.textContent).toBe("HF");
    });

    expect(report.leaks).toEqual([]);
  });
});
