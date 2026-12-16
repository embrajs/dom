/**
 * Full usage guide and AI agent reference: `node_modules/@embra/dom/llms.txt`.
 *
 * @packageDocumentation
 */

export { bindAttr, bindChecked, bindClassToggle, bindProp, bindStyle, bindText, bindValue } from "./bind";
export { cls } from "./cls";
export { each, match, when } from "./control-flow";
export { el, svg } from "./el";
export { listen } from "./listen";
export { isView } from "./shared";
export { trackDragOver, trackFocus, trackPointerDrag, trackSize } from "./track";
export type {
  AttrValue,
  BranchResult,
  ClassInput,
  ClassValue,
  ClsResult,
  DragOverHandlers,
  DynamicFragment,
  ElChild,
  ElementOf,
  ElProps,
  HChild,
  HProps,
  MountHost,
  MountTarget,
  PointerDragHandlers,
  Present,
  ResizeCallback,
  RowResult,
  StyleMap,
  StyleProp,
  StyleValue,
  SvgAttrs,
  SvgElementOf,
  SvgTagName,
  TagName,
  View,
  ViewScope,
  WritableDomProp,
} from "./types";
export { mount, view, viewScope } from "./view";
