import { scope, scopeOne } from "@embra/disposable";
import { formatTree, trackLeaks } from "@embra/disposable/debug";
import { derived, flush, type Readable, withSetter, writable } from "@embra/reactivity";
import { describe, expect, it, vi } from "vitest";
import {
  bindAttr,
  bindChecked,
  bindClass,
  bindClassToggle,
  bindProp,
  bindStyle,
  bindText,
  bindValue,
  each,
  el,
  listen,
  mount,
  type View,
  view,
  when,
} from "../src";

interface Item {
  id: string;
  title: string;
}

class SearchBox implements View<HTMLDivElement> {
  readonly #s = scope({ name: "SearchBox" });
  readonly #input: HTMLInputElement;
  readonly el: HTMLDivElement;
  readonly dispose = this.#s.dispose;

  constructor(query$: ReturnType<typeof writable<string>>) {
    this.#input = el("input", { className: "search", type: "search" });
    this.el = el("div", { className: "search-box" }, this.#input);
    this.#s.useAll([
      bindValue(this.#input, query$),
      listen(this.#input, "keydown", (e) => {
        if (e.key === "Escape") {
          query$.set("");
        }
      }),
    ]);
  }

  focus(): void {
    this.#input.focus();
  }
}

const DetailPreview = (item$: Readable<Item>): View<HTMLElement> =>
  view(
    (s) => {
      const heading = el("h3");
      s.use(
        bindText(
          heading,
          derived(item$, (i) => i.title),
        ),
      );
      return el("aside", { className: "detail" }, heading);
    },
    { name: "DetailPreview" },
  );

const Explorer = (): View<HTMLElement> =>
  view(
    (s) => {
      const items$ = writable<Item[]>([
        { id: "1", title: "Reactivity" },
        { id: "2", title: "Disposable" },
        { id: "3", title: "DOM" },
      ]);
      const query$ = writable("");
      const selectedId$ = writable<string | null>(null);

      const filtered$ = derived([items$, query$], (items, q) => {
        const k = q.trim().toLowerCase();
        return k ? items.filter((i) => i.title.toLowerCase().includes(k)) : items;
      });
      const selected$ = derived([items$, selectedId$], (items, id) => items.find((i) => i.id === id) ?? null);

      const searchBox = s.use(new SearchBox(query$));
      const countSpan = el("span", { className: "count" });
      s.use(
        bindText(
          countSpan,
          derived(filtered$, (l) => `${l.length} items`),
        ),
      );

      return el(
        "section",
        { className: "explorer" },
        el("header", { className: "toolbar" }, searchBox.el, countSpan),
        el(
          "ul",
          { className: "list" },
          s.view(
            each(
              filtered$,
              (i) => i.id,
              (rs, item$) => {
                const li = el("li", { className: "row" });
                rs.useAll([
                  bindClassToggle(
                    li,
                    "selected",
                    derived([item$, selectedId$], (it, id) => it.id === id),
                  ),
                  bindText(
                    li,
                    derived(item$, (i) => i.title),
                  ),
                  listen(li, "click", () => selectedId$.set(item$.peek().id)),
                ]);
                return li;
              },
            ),
          ),
        ),
        s.view(when(selected$, (_, item$) => DetailPreview(item$))),
      );
    },
    { name: "Explorer" },
  );

describe("integration: v3 CUJs", () => {
  it("CUJ 1: composes pure JS Views, class widgets, control flow, and reports 0 leaks + full formatTree", () => {
    const report = trackLeaks(() => {
      const host = el("div");
      const rootScope = scope({ name: "AppRoot" });
      const app = Explorer();
      const unmount = mount(host, rootScope.use(app));

      const input = host.querySelector("input") as HTMLInputElement;
      expect(input).toBeInstanceOf(HTMLInputElement);
      expect(host.querySelector(".count")?.textContent).toBe("3 items");
      expect(host.querySelector("aside")).toBe(null);

      // Select first item
      (host.querySelectorAll("li")[0] as HTMLLIElement).click();
      flush();
      expect(host.querySelectorAll("li")[0].classList.contains("selected")).toBe(true);
      const asideEl = host.querySelector("aside");
      expect(asideEl?.querySelector("h3")?.textContent).toBe("Reactivity");

      // formatTree connects AppRoot -> Explorer -> SearchBox / each / when -> DetailPreview
      const tree = formatTree(rootScope);
      expect(tree).toContain("Explorer");
      expect(tree).toContain("SearchBox");
      expect(tree).toContain("DetailPreview");

      // Switch selection -> reuses DetailPreview DOM in place
      (host.querySelectorAll("li")[2] as HTMLLIElement).click();
      flush();
      expect(host.querySelector("aside")).toBe(asideEl);
      expect(asideEl?.querySelector("h3")?.textContent).toBe("DOM");

      // Filter via two-way SearchBox input
      input.value = "dis";
      input.dispatchEvent(new Event("input"));
      flush();
      expect(host.querySelector(".count")?.textContent).toBe("1 items");
      expect(host.querySelector("li")?.textContent).toBe("Disposable");

      // Escape clears search
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      flush();
      expect(input.value).toBe("");
      expect(host.querySelector(".count")?.textContent).toBe("3 items");

      unmount();
      rootScope.dispose();
      expect(host.childNodes.length).toBe(0);
    });

    expect(report.leaks).toEqual([]);
  });

  it("CUJ 2: enhances SSR HTML with zero first-paint churn, preserves static classes, and leaves DOM intact on dispose", () => {
    const report = trackLeaks(() => {
      const container = el("div");
      container.innerHTML =
        '<button class="btn px-4 active" data-state="open" style="color: red; --gap: 8px">3</button>';
      const btn = container.querySelector("button") as HTMLButtonElement;

      const textSpy = vi.spyOn(Node.prototype, "textContent", "set");
      const attrSpy = vi.spyOn(btn, "setAttribute");
      const styleSpy = vi.spyOn(btn.style, "setProperty");

      const count$ = writable(3);
      const state$ = writable("open");
      const color$ = writable("red");
      const gap$ = writable("8px");
      const variant$ = writable<string | null>("active");
      const hot$ = writable(false);

      const s = scope([
        bindText(btn, count$),
        bindAttr(btn, "data-state", state$),
        bindStyle(btn, "color", color$),
        bindStyle(btn, "--gap", gap$),
        bindClass(btn, variant$),
        bindClassToggle(btn, "bg-red-500 text-white", hot$),
      ]);

      // Zero redundant first-paint writes on matching SSR content
      expect(textSpy).not.toHaveBeenCalled();
      expect(attrSpy).not.toHaveBeenCalled();
      expect(styleSpy).not.toHaveBeenCalled();
      expect(btn.classList.contains("btn")).toBe(true);
      expect(btn.classList.contains("px-4")).toBe(true);
      expect(btn.classList.contains("active")).toBe(true);

      // Reactive update preserves static classes
      count$.set(4);
      hot$.set(true);
      flush();
      expect(btn.textContent).toBe("4");
      expect(btn.classList.contains("btn")).toBe(true);
      expect(btn.classList.contains("bg-red-500")).toBe(true);

      // Disposing unsubscribes without reverting DOM
      s.dispose();
      count$.set(99);
      flush();
      expect(btn.textContent).toBe("4");

      textSpy.mockRestore();
      attrSpy.mockRestore();
      styleSpy.mockRestore();
    });

    expect(report.leaks).toEqual([]);
  });

  it("CUJ 3: supports Web Components with one-time Shadow DOM skeleton and disconnect/reconnect lifecycle via scopeOne", () => {
    const external$ = writable("v1");
    const tag = "embra-wc-test";

    class TestCounterElement extends HTMLElement {
      readonly #conn = scopeOne();
      readonly #label: HTMLSpanElement;
      skeletonCount = 0;

      constructor() {
        super();
        this.skeletonCount++;
        const shadow = this.attachShadow({ mode: "open" });
        this.#label = el("span", { className: "lbl" });
        shadow.append(el("div", this.#label));
      }

      connectedCallback(): void {
        this.#conn.use(scope([bindText(this.#label, external$)]));
      }

      disconnectedCallback(): void {
        this.#conn.flush();
      }
    }

    if (!customElements.get(tag)) {
      customElements.define(tag, TestCounterElement);
    }

    const inst = document.createElement(tag) as TestCounterElement;
    expect(inst.skeletonCount).toBe(1);

    const report = trackLeaks(() => {
      document.body.append(inst);
      expect(inst.shadowRoot?.textContent).toBe("v1");

      // Disconnect flushes bindings
      inst.remove();
      external$.set("v2");
      flush();
      expect(inst.shadowRoot?.textContent).toBe("v1");

      // Reconnect re-subscribes without rebuilding skeleton
      document.body.append(inst);
      expect(inst.skeletonCount).toBe(1);
      expect(inst.shadowRoot?.textContent).toBe("v2");

      inst.remove();
    });

    expect(report.leaks).toEqual([]);
  });

  it("CUJ 4: coordinates controlled form inputs (IME + withSetter + select + checkbox) with read-only bindProp projections", () => {
    const report = trackLeaks(() => {
      const amount$ = writable("50");
      const digits$ = withSetter(amount$, (v: string) => amount$.set(v.replace(/\D/g, "")));
      const unit$ = writable("px");
      const agreed$ = writable(false);
      const preview$ = derived([amount$, unit$], (a, u) => `${a}${u}`);
      const progress$ = derived(amount$, (a) => Math.min(100, Number(a) || 0));

      const numInput = el("input");
      const select = el("select", el("option", { value: "px" }, "px"), el("option", { value: "%" }, "%"));
      const checkbox = el("input", { type: "checkbox" });
      const roPreview = el("input", { readOnly: true });
      const progress = el("progress", { max: 100 });

      const s = scope([
        bindValue(numInput, digits$),
        bindValue(select, unit$),
        bindChecked(checkbox, agreed$),
        bindProp(roPreview, "value", preview$),
        bindProp(progress, "value", progress$),
      ]);

      expect(roPreview.value).toBe("50px");
      expect(progress.value).toBe(50);

      // Invalid chars rejected & snapped back
      numInput.value = "75abc";
      numInput.dispatchEvent(new Event("input"));
      flush();
      expect(numInput.value).toBe("75");
      expect(roPreview.value).toBe("75px");
      expect(progress.value).toBe(75);

      // Select & checkbox updates
      select.value = "%";
      select.dispatchEvent(new Event("change"));
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event("change"));
      flush();
      expect(roPreview.value).toBe("75%");
      expect(agreed$.peek()).toBe(true);

      s.dispose();
    });

    expect(report.leaks).toEqual([]);
  });

  it("CUJ 5: reorders 1,000-row keyed list with moveBefore and replaces rows without mount() memory pinning", () => {
    const report = trackLeaks(() => {
      const ul = el("ul");
      let moveCount = 0;
      (ul as any).moveBefore = function (this: Element, node: Node, child: Node | null) {
        if (!this.isConnected || node.parentNode !== this) {
          throw new DOMException("HierarchyRequestError", "HierarchyRequestError");
        }
        moveCount++;
        this.insertBefore(node, child);
      };
      document.body.append(ul);

      const initial = Array.from({ length: 1000 }, (_, i) => ({ id: i, text: `item-${i}` }));
      const rows$ = writable(initial);

      const unmount = mount(
        ul,
        each(
          rows$,
          (r) => r.id,
          (s, r$) => {
            const li = el("li");
            s.use(
              bindText(
                li,
                derived(r$, (r) => r.text),
              ),
            );
            return li;
          },
        ),
      );

      expect(ul.children.length).toBe(1000);
      const firstLi = ul.children[0] as HTMLLIElement;
      const lastLi = ul.children[999] as HTMLLIElement;
      const firstRemoveSpy = vi.spyOn(firstLi, "remove");

      // Move last item to the front -> uses moveBefore on connected ul
      rows$.set([initial[999], ...initial.slice(0, 999)]);
      flush();
      expect(moveCount).toBeGreaterThan(0);
      expect(ul.children[0]).toBe(lastLi);
      expect(ul.children[1]).toBe(firstLi);

      // Replace entire 1,000 rows with 2 new items
      rows$.set([
        { id: 2000, text: "new-a" },
        { id: 2001, text: "new-b" },
      ]);
      flush();
      expect(ul.children.length).toBe(2);
      expect(firstRemoveSpy).toHaveBeenCalledTimes(1);

      // Unmount must not re-touch already-removed initial row (no mount() initial-node pinning)
      unmount();
      expect(firstRemoveSpy).toHaveBeenCalledTimes(1);
      expect(ul.childNodes.length).toBe(0);

      firstRemoveSpy.mockRestore();
      ul.remove();
    });

    expect(report.leaks).toEqual([]);
  });
});
