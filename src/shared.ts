import type { Scope } from "@embra/disposable";
import type { AttrValue, StyleValue, View } from "./types";

/** @internal */
export function isNode(value: unknown): value is Node {
  return typeof (value as Node)?.nodeType === "number";
}

/**
 * Returns `true` if `value` is a {@link View} (`{ el: Node, dispose(): void }`).
 *
 * @category Views & Control Flow
 */
export function isView(value: unknown): value is View<Node> {
  return isNode((value as View)?.el) && typeof (value as View).dispose === "function";
}

/** @internal */
export function toNodes(node: Node): ChildNode[] {
  return node.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */
    ? ([...node.childNodes] as ChildNode[])
    : [node as ChildNode];
}

/** @internal */
export function removeNodes(nodes: ChildNode[]): void {
  for (const node of nodes) {
    node.remove();
  }
}

/** @internal */
export function setStyle(style: CSSStyleDeclaration, prop: string, value: StyleValue): void {
  const v = value ?? "";
  if (prop[0] === "-") {
    style.setProperty(prop, v);
  } else {
    (style as any)[prop] = v;
  }
}

/** @internal */
export function dev_assertAttr(name: string, value: AttrValue): void {
  if (typeof value === "boolean" && name.startsWith("aria-")) {
    throw new TypeError(
      `Received boolean ${String(value)} for "${name}". ARIA attributes require string values ("true" / "false"), not booleans.`,
    );
  }
}

/** @internal */
export function setAttr(el: Element, attr: string, value: AttrValue): void {
  if (__DEV__) {
    dev_assertAttr(attr, value);
  }
  if (value == null || value === false) {
    el.removeAttribute(attr);
  } else {
    el.setAttribute(attr, value === true ? "" : (value as string));
  }
}

/**
 * Tracks control-flow `DocumentFragment`s (`when`/`match`/`each`) whose Views clean up their own
 * anchor and dynamic DOM nodes on `dispose()`, so `mount()` and outer branches never snapshot and
 * pin initial dynamic children in memory.
 * @internal
 */
export const dynamicFrags = /* @__PURE__ */ new WeakSet<Node>();

/** @internal */
export const dev_adoptedDynamicFrags = /* @__PURE__ */ new WeakMap<Node, Scope>();

/** @internal */
export function dev_assertTextOnly(node: Node): void {
  if (node.nodeType === 1 && (node.childNodes.length > 1 || (node.firstChild && node.firstChild.nodeType !== 3))) {
    throw new Error("bindText() would overwrite non-text or multiple child nodes.");
  }
}

/** @internal */
export function dev_assertFragmentOwner(node: Node, scope: Scope): void {
  if (dynamicFrags.has(node) && dev_adoptedDynamicFrags.get(node) !== scope) {
    throw new Error(
      "Received a raw control-flow DocumentFragment without its View in this scope. Adopt it here with s.h(child).",
    );
  }
}
