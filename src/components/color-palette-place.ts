/**
 * Where the colour palette goes: on the side of the toolbar away from the
 * selection, slid along or moved to another side until nothing lies over it.
 * Every colour has to be reachable; only then does nearness count.
 *
 * Pure geometry in screen px.
 */

import type { ScreenBox, ToolbarSide } from './contextual-toolbar-place';

const GAP_PX = 6;
const EDGE_PX = 8;
/** Air to a panel. Less than the toolbar keeps, so that a place beside the
 *  toolbar is not refused for a hair. */
const AIR_PX = 4;
const STEP_PX = 8;
/** Screen px it may lie further away before another side is better. */
const PER_SIDE = 60;

/** The palette's corner relative to the toolbar's, so it moves with it. */
export interface PalettePlace {
  dx: number;
  dy: number;
}

const overlap = (a: ScreenBox, b: ScreenBox, air: number) =>
  Math.max(0, Math.min(a.right, b.right + air) - Math.max(a.left, b.left - air)) *
  Math.max(0, Math.min(a.bottom, b.bottom + air) - Math.max(a.top, b.top - air));

export function placePalette(
  bar: ScreenBox,
  button: ScreenBox,
  size: { width: number; height: number },
  area: ScreenBox,
  covers: readonly ScreenBox[],
  away: ToolbarSide,
  current: PalettePlace | null = null,
): PalettePlace {
  const { width: w, height: h } = size;
  const lo = { x: area.left + EDGE_PX, y: area.top + EDGE_PX };
  const hi = { x: area.right - EDGE_PX - w, y: area.bottom - EDGE_PX - h };
  const cx = (button.left + button.right) / 2;
  const cy = (button.top + button.bottom) / 2;

  /** Px² of the palette that cannot be reached, or that hide the toolbar. */
  const lost = (x: number, y: number) => {
    const r = { left: x, top: y, right: x + w, bottom: y + h };
    const seen = overlap(r, area, 0);
    return covers.reduce(
      (sum, c) => sum + overlap(r, c, AIR_PX),
      w * h - seen + overlap(r, bar, 0),
    );
  };

  if (current && lost(bar.left + current.dx, bar.top + current.dy) === 0) return current;

  let best = { x: lo.x, y: lo.y };
  let bestLost = Infinity;
  let bestFar = Infinity;
  const consider = (x: number, y: number, extra: number) => {
    const l = lost(x, y);
    if (l > bestLost) return;
    const far = Math.hypot(x + w / 2 - cx, y + h / 2 - cy) + extra;
    if (l === bestLost && far >= bestFar) return;
    best = { x, y };
    bestLost = l;
    bestFar = far;
  };

  // The side the toolbar took first. Beside the selection the bar has it at
  // its other end, so that side comes last.
  const beside = away === 'left' || away === 'right';
  const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[away];
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const extra = side === away ? 0 : side === opposite && beside ? 3 * PER_SIDE : PER_SIDE;
    if (side === 'left' || side === 'right') {
      const x = side === 'left' ? bar.left - GAP_PX - w : bar.right + GAP_PX;
      consider(x, Math.max(lo.y, Math.min(hi.y, cy - h / 2)), extra);
      for (let y = lo.y; y <= hi.y; y += STEP_PX) consider(x, y, extra);
    } else {
      const y = side === 'top' ? bar.top - GAP_PX - h : bar.bottom + GAP_PX;
      consider(Math.max(lo.x, Math.min(hi.x, cx - w / 2)), y, extra);
      for (let x = lo.x; x <= hi.x; x += STEP_PX) consider(x, y, extra);
    }
  }
  // Panels on every side of the toolbar: anywhere.
  if (bestLost > 0) {
    for (let y = lo.y; y <= hi.y; y += STEP_PX) {
      for (let x = lo.x; x <= hi.x; x += STEP_PX) consider(x, y, 0);
    }
  }
  return { dx: best.x - bar.left, dy: best.y - bar.top };
}
