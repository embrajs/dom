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
export function setStyle(style: CSSStyleDeclaration, prop: string, value: StyleValue): void {
  const v = value ?? "";
  if (prop[0] === "-") {
    if (v) {
      style.setProperty(prop, v);
    } else {
      style.removeProperty(prop);
    }
  } else {
    (style as any)[prop] = v;
  }
}

/** @internal */
export function setAttr(el: Element, attr: string, value: AttrValue): void {
  if (value == null || value === false) {
    el.removeAttribute(attr);
  } else {
    el.setAttribute(attr, value === true ? "" : (value as string));
  }
}
