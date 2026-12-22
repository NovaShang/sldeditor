/**
 * Where the contextual (selection) toolbar goes: centred over the selection's
 * screen bbox, flipped below it when there's no room above, and clamped so
 * every button stays on screen while the selection is. On a phone a
 * selection near the left edge used to push rotate / mirror off the left of
 * the screen.
 */

export const CONTEXTUAL_GAP_PX = 12;
export const CONTEXTUAL_TOP_FLIP_PX = 56;
export const CONTEXTUAL_EDGE_PAD_PX = 8;

export interface ScreenBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Top-left corner (client px) for a toolbar of `width`×`height`. */
export function placeContextualToolbar(
  box: ScreenBox,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
  /** Flip below when the gap above the selection ends higher than this. */
  topFlip: number = CONTEXTUAL_TOP_FLIP_PX,
): { x: number; y: number } {
  const pad = CONTEXTUAL_EDGE_PAD_PX;
  const cx = (box.left + box.right) / 2;
  let x = cx - width / 2;
  // Above the selection unless that is too close to the top, then below.
  let y = box.top - CONTEXTUAL_GAP_PX - height;
  if (box.top - CONTEXTUAL_GAP_PX < topFlip) {
    y = box.bottom + CONTEXTUAL_GAP_PX;
  }
  // A selection panned fully off screen takes its toolbar with it rather
  // than leaving it pinned to an edge, pointing at nothing.
  const offScreen =
    box.right < 0 || box.left > viewportWidth || box.bottom < 0 || box.top > viewportHeight;
  if (offScreen) return { x, y };
  x = clampInto(x, pad, viewportWidth - pad - width);
  y = clampInto(y, pad, viewportHeight - pad - height);
  return { x, y };
}

/** Clamp into [lo, hi]; if the range is empty (toolbar wider than the
 *  window), pin to `lo` so the leading buttons stay reachable. */
function clampInto(v: number, lo: number, hi: number): number {
  if (hi < lo) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}
