import { isDisposable } from "@embra/disposable";
import type { View } from "./types";

/** @internal */
export function isNode(value: unknown): value is Node {
  return typeof (value as Node)?.nodeType === "number";
}

/**
 * Returns `true` if `value` is a {@link View} (`{ el: Node, dispose(): void }`).
 *
 * @category Utilities
 */
export function isView(value: unknown): value is View<Node> {
  return isNode((value as View<Node> | undefined)?.el) && isDisposable(value);
}

/** @internal */
export function toNodes(node: Node): ChildNode[] {
  return node.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */
    ? ([...node.childNodes] as ChildNode[])
    : [node as ChildNode];
}
