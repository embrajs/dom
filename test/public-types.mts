// Compile against the packaged declarations after the build. Never executed.

import { type Readable, writable } from "@embra/reactivity";
import {
  bindAttr,
  bindValue,
  cls,
  type DynamicFragment,
  each,
  match,
  type View,
  viewScope,
  when,
} from "../dist/index.mjs";

const s = viewScope();
const label = writable("title"),
  active = writable(true);
declare const optional: { active?: Readable<boolean> };
declare const open: Record<string, Readable<boolean>>;
declare const numeric: Record<number, Readable<boolean>>;
declare const names: Readable<string>[];
declare const maybe: string | Readable<string>;
declare const child: View<HTMLInputElement>;
declare const flag: boolean;
declare function Select<T>(props: { items: T[]; key: (v: T) => string }): View<HTMLSelectElement>;

const input: HTMLInputElement = s.h("input", { setup: (node, scope) => scope.use(bindValue(node, label)) });
let ref: HTMLInputElement;
s.h("input", { setup: (node) => (ref = node) });
const button: HTMLButtonElement = s.h(
  "button",
  {
    className: cls("btn", { active }),
    disabled: active,
    attrs: { title: label },
    style: { color: label },
    on: { click: (e) => e.clientX },
  },
  [label, [input]],
);
const _select: HTMLSelectElement = s.h(Select({ items: [{ id: "1" }], key: (v) => v.id }));
const _nullable: HTMLInputElement | null = s.h(flag && child);
const _staticName: string = cls(["btn", false, { active: true }]);
const _dynamic: Readable<string> = cls("btn", [[label]]);
bindAttr(button, "class", cls({ active }));
function checkMaybe(value: string | Readable<string>) {
  return value;
}
checkMaybe(cls(maybe));
// @ts-expect-error Open records may be empty
const _fromRecord: Readable<string> = cls(open);
// @ts-expect-error Numeric records may be empty
const _fromNumbers: Readable<string> = cls(numeric);
// @ts-expect-error Array may be empty
const _fromList: Readable<string> = cls(names);
// @ts-expect-error Optional fields do not guarantee a signal
const _fromOptional: Readable<string> = cls(optional);
// @ts-expect-error Conditional signal
const _conditional: Readable<string> = cls(flag && label);
// @ts-expect-error Class switches require a key
cls(active);
// @ts-expect-error Switches must be boolean
cls({ active: label });
const { h: detached } = s;
// @ts-expect-error Receiver is required
detached("div");
// @ts-expect-error Raw views cannot be children
s.h("main", child);
// @ts-expect-error Components must be invoked
s.h(Select);
// @ts-expect-error Wrong property signal
s.h("button", { disabled: label });
// @ts-expect-error Use cls to combine class names
s.h("div", { className: ["btn"] });
// @ts-expect-error Text signals only
s.h("p", writable([input]));
each(
  writable([1]),
  (v) => v,
  // @ts-expect-error Dynamic row roots are unsafe
  (row) => row.h(when(active, () => input)),
);
const _dynamicMarker: DynamicFragment[EmbraDomTypeSymbols["DYNAMIC_ROOT"]] = true;
void _dynamicMarker;
declare const page: Readable<null | (() => View<HTMLElement>)>;
match(page, (branch, Page) => Page && branch.h(Page()));
declare const state: Readable<{ status: "a"; name: string } | { status: "b"; count: number } | null>;
match(state, "status", { a: (b, v) => b.h("p", v.get().name), b: (b, v) => b.h("p", v.get().count) });
// @ts-expect-error Wrong discriminant
match(state, "missing", {});
declare const record: Readable<{ status: "a" | "b"; name: string }>;
match(record, "status", { a: (b, v) => b.h("p", v.get().name) });

declare const numericState: Readable<{ key: number; title: string }>;
match(numericState, "key", { NaN: (branch, data) => branch.h("span", data.get().title) });
declare const response: Readable<{ code: 200; ok: string } | { code: 404; err: string } | null>;
match(response, "code", {
  200: (branch, data) => {
    const _ok: string = data.get().ok;
    const _code: 200 = data.get().code;
    // @ts-expect-error err does not exist on 200 branch
    data.get().err;
    return branch.h("span", _ok, _code);
  },
  404: (branch, data) => branch.h("span", data.get().err),
});
declare const singleNumeric: Readable<{ code: 1 | 2; title: string }>;
match(singleNumeric, "code", {
  1: (branch, data) => {
    const _c: 1 = data.get().code;
    return branch.h("span", _c, data.get().title);
  },
});
declare const mixedKey: Readable<{ code: "ok"; a: string } | { code: number; b: number }>;
match(mixedKey, "code", {
  ok: (branch, data) => branch.h("span", data.get().a),
  NaN: (branch, data) => branch.h("span", data.get().b),
});
// @ts-expect-error Removed primitive case table
match(label, { a: () => button });
// @ts-expect-error Use s.h(child) for adoption
s.view(child);
