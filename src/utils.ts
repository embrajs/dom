import { isDisposable, type Scope } from "@embra/disposable";
import type { BranchResult, View } from "./types";

/** @internal */
export const NOOP = (): void => {};

/**
 * Returns `true` if `value` is a {@link View} (`{ el: Node, dispose(): void }`).
 *
 * @category Utilities
 */
export function isView(value: unknown): value is View<Node> {
  return typeof value === "object" && value !== null && (value as View<Node>).el instanceof Node && isDisposable(value);
}

/** @internal */
export function toNodes(node: Node): ChildNode[] {
  return node instanceof DocumentFragment ? ([...node.childNodes] as ChildNode[]) : [node as ChildNode];
}

/** @internal */
export function removeNodes(nodes: ChildNode[]): void {
  for (const node of nodes) {
    node.remove();
  }
}

/** @internal */
export function mountBranchNodes(result: BranchResult, sub: Scope): ChildNode[] {
  if (!result) {
    return [];
  }
  const nodes = toNodes(isView(result) ? sub.use(result).el : result);
  if (nodes.length) {
    sub.use(() => removeNodes(nodes));
  }
  return nodes;
}

// Dev-only tracker preventing outer `h` from leaking bindings into an active child branch callback.
const devBlockedScopes = new Set<Scope>();

/** @internal */
export function runWithBlockedOuterScope<R>(outerScope: Scope, fn: () => R): R {
  devBlockedScopes.add(outerScope);
  try {
    return fn();
  } finally {
    devBlockedScopes.delete(outerScope);
  }
}

/** @internal */
export function assertNotOuterScope(scope: Scope): void {
  if (devBlockedScopes.has(scope)) {
    throw new Error(
      "Outer `h` cannot register reactive bindings or dynamic regions inside a `when`/`match`/`each` callback. Use the callback's own `h` parameter or return a standalone View component.",
    );
  }
}
