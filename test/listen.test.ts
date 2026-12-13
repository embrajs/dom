import { scope } from "@embra/disposable";
import { describe, expect, expectTypeOf, it } from "vitest";
import { el, listen } from "../src";

describe("listen", () => {
  it("attaches and detaches DOM event listeners", () => {
    const btn = el("button");
    const calls: number[] = [];
    const off = listen(btn, "click", () => calls.push(1));

    btn.click();
    expect(calls).toEqual([1]);

    off();
    btn.click();
    expect(calls).toEqual([1]);
  });

  it("composes cleanly with scope and forwards options", () => {
    const s = scope();
    const div = el("div");
    let count = 0;
    s.use(
      listen(
        div,
        "custom",
        () => {
          count++;
        },
        { capture: true },
      ),
    );

    div.dispatchEvent(new Event("custom"));
    expect(count).toBe(1);

    s.dispose();
    div.dispatchEvent(new Event("custom"));
    expect(count).toBe(1);
  });

  it("infers MediaQueryListEvent on MediaQueryList targets", () => {
    const mql = new EventTarget() as MediaQueryList;
    let calls = 0;
    const off = listen(mql, "change", (e) => {
      expectTypeOf(e).toEqualTypeOf<MediaQueryListEvent>();
      calls++;
    });

    mql.dispatchEvent(new Event("change"));
    expect(calls).toBe(1);

    off();
    mql.dispatchEvent(new Event("change"));
    expect(calls).toBe(1);
  });
});
