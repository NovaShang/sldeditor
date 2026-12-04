/**
 * Screen-space bounding box of what is selected, read from the canvas DOM.
 * Shared by the selection toolbar (which follows it every frame) and the
 * inspector sheet (which pans it out from under itself).
 */

import type { ScreenBox } from './contextual-toolbar-place';

export interface SelectionRefs {
  elements: readonly string[];
  wire?: string | null;
  node?: string | null;
  annotations?: readonly string[];
}

export function measureSelection(sel: SelectionRefs): ScreenBox | null {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const accept = (r: DOMRect) => {
    if (r.width === 0 && r.height === 0) return;
    if (r.left < left) left = r.left;
    if (r.right > right) right = r.right;
    if (r.top < top) top = r.top;
    if (r.bottom > bottom) bottom = r.bottom;
  };
  if (sel.elements.length > 0) {
    for (const id of sel.elements) {
      const node = document.querySelector(`[data-element-id="${CSS.escape(id)}"]`);
      if (node) accept(node.getBoundingClientRect());
    }
  } else if (sel.wire) {
    const w = document.querySelector(`polyline.ole-wire[data-wire-id="${CSS.escape(sel.wire)}"]`);
    if (w) accept(w.getBoundingClientRect());
  } else if (sel.node) {
    const wires = document.querySelectorAll(
      `polyline.ole-wire[data-node-id="${CSS.escape(sel.node)}"]`,
    );
    for (const w of wires) accept(w.getBoundingClientRect());
  }
  for (const id of sel.annotations ?? []) {
    const a = document.querySelector(`[data-annotation-id="${CSS.escape(id)}"]`);
    if (a) accept(a.getBoundingClientRect());
  }
  return left === Infinity ? null : { left, right, top, bottom };
}
