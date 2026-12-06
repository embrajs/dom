import { scope } from "@embra/disposable";
import { trackLeaks } from "@embra/disposable/debug";
import { derived, flush, type Readable, writable } from "@embra/reactivity";
import { describe, expect, it } from "vitest";
import { dom, each, listen, mount, type View, when } from "../src";

interface Item {
  id: string;
  title: string;
}

function DetailPreview(item$: Readable<Item>): View<HTMLElement> {
  const s = scope();
  const h = dom(s);
  const root = h("aside", { class: "detail" }, [
    h(
      "h3",
      derived(item$, (i) => i.title),
    ),
  ]);
  return { el: root, dispose: s.dispose };
}

function Explorer(): View<HTMLElement> {
  const s = scope();
  const h = dom(s);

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

  let search: HTMLInputElement;

  const root = h("section", { class: "explorer" }, [
    h("header", { class: "toolbar" }, [
      (search = h("input", {
        class: "search",
        attrs: { type: "search" },
        value: query$,
      })),
      h("span", { class: "count" }, [derived(filtered$, (l) => `${l.length} items`)]),
    ]),
    h("ul", { class: "list" }, [
      each(
        filtered$,
        (i) => i.id,
        (h, item$) =>
          h(
            "li",
            {
              class: ["row", { selected: derived([item$, selectedId$], (it, id) => it.id === id) }],
              on: { click: () => selectedId$.set(item$.peek().id) },
            },
            derived(item$, (i) => i.title),
          ),
      ),
    ]),
    when(selected$, (_, item$) => DetailPreview(item$)),
  ]);

  s.use(
    listen(search, "keydown", (e) => {
      if (e.key === "Escape") {
        query$.set("");
      }
    }),
  );

  return { el: root, dispose: s.dispose };
}

describe("integration: Explorer with dom(s) + self-owning child Views + zero leaks", () => {
  it("composes real HTMLElement trees, keyed lists, and self-owning child Views with zero leaks", () => {
    const report = trackLeaks(() => {
      const host = document.createElement("div");
      const unmount = mount(host, Explorer());

      const input = host.querySelector("input") as HTMLInputElement;
      expect(input).toBeInstanceOf(HTMLInputElement);
      expect(host.querySelector(".count")?.textContent).toBe("3 items");
      expect(host.querySelector("aside")).toBe(null);

      // Select first item
      (host.querySelectorAll("li")[0] as HTMLLIElement).click();
      flush();
      expect(host.querySelectorAll("li")[0].classList.contains("selected")).toBe(true);
      const asideEl = host.querySelector("aside");
      expect(asideEl).not.toBe(null);
      expect(asideEl?.querySelector("h3")?.textContent).toBe("Reactivity");

      // Switch selection -> reuses DetailPreview asideEl without rebuilding DOM
      (host.querySelectorAll("li")[2] as HTMLLIElement).click();
      flush();
      expect(host.querySelector("aside")).toBe(asideEl);
      expect(asideEl?.querySelector("h3")?.textContent).toBe("DOM");

      // Filter via two-way input
      input.value = "dis";
      input.dispatchEvent(new Event("input"));
      flush();
      expect(host.querySelector(".count")?.textContent).toBe("1 items");
      expect(host.querySelectorAll("li").length).toBe(1);
      expect(host.querySelector("li")?.textContent).toBe("Disposable");

      // Escape clears search via listen()
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      flush();
      expect(input.value).toBe("");
      expect(host.querySelector(".count")?.textContent).toBe("3 items");

      // Unmount disposes Explorer + DetailPreview + all rows and removes DOM
      unmount();
      expect(host.childNodes.length).toBe(0);
    });

    expect(report.leaks).toEqual([]);
  });
});
