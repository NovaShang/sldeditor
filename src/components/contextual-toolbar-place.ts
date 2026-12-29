/**
 * Where the selection toolbar goes: above the selection, else below, else the
 * nearest free place. It always lies flat, and never on the selection, under
 * the pointer or under a panel; over other things only if it must.
 *
 * Pure geometry in screen px. The scene comes from `contextual-toolbar-scene`.
 */

export interface ScreenBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface Obstacle extends ScreenBox {
  /** How bad it is to cover this. */
  weight: number;
}

/** What covering something costs. Anything here is worth moving a little
 *  further away for. */
export const WEIGHT = {
  /** Panels and bars over the canvas: under one, a button is lost. */
  chrome: 1000,
  /** The pointer: the second press of a double click would land on a button. */
  pointer: 500,
  /** The selection itself. */
  selection: 200,
  /** The printed name of the selection. */
  ownLabel: 20,
  /** Pins of the selection, where wires are drawn from. */
  ownPin: 8,
  /** The wire that is selected. */
  ownWire: 6,
  symbol: 4,
  label: 3,
  /** Above or below a device there is always one. */
  wire: 1,
} as const;

export type ToolbarSide = 'top' | 'right' | 'left' | 'bottom';

/** A place relative to the selection's box, so it holds while the view moves. */
export interface ToolbarSpot {
  side: ToolbarSide;
  /** Distance from the box. */
  gap: number;
  /** Position along the side: 0 centred, -1 and 1 clear of the box's ends. */
  along: number;
}

export interface ToolbarSize {
  width: number;
  height: number;
}

/** Covering the selection, the pointer or a panel costs at least this. */
const NEVER = WEIGHT.selection * 10;

const SIDES: readonly ToolbarSide[] = ['top', 'bottom', 'right', 'left'];
const BELOW = 25;
const BESIDE = 90;
/** By where the bar really is: at the edge of the view "above" can end up
 *  beside the selection. */
const sideCost = (r: ScreenBox, box: ScreenBox) =>
  r.bottom <= box.top ? 0 : r.top >= box.bottom ? BELOW : BESIDE;
export const TOOLBAR_GAP_PX = 14;
/** The far ones clear the busbar over a device that hangs low. */
const GAPS = [TOOLBAR_GAP_PX, 26, 42, 64, 76, 90, 104, 118, 132];
/** Fine steps too: a bus is wide, and has gaps between its feeders. */
const ALONG = [0, -0.12, 0.12, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1];
/** Screen px from the middle of the selection that cost 1. */
const PX_PER_COST = 10;
/** Air to the selection beyond which it no longer reads as belonging to it:
 *  from there on each px costs this. */
const NEAR_PX = 90;
const FAR_COST = 2;
/** The current spot stays unless another is better by this much. */
const STAY = 40;
const EDGE_PX = 8;

const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

/** The bar's rectangle for `spot`, kept inside `area`. */
export function spotRect(
  spot: ToolbarSpot,
  box: ScreenBox,
  size: ToolbarSize,
  area: ScreenBox,
): ScreenBox {
  const { width: w, height: h } = size;
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  let x: number;
  let y: number;
  if (spot.side === 'left' || spot.side === 'right') {
    x = spot.side === 'right' ? box.right + spot.gap : box.left - spot.gap - w;
    y = cy - h / 2 + spot.along * ((box.bottom - box.top + h) / 2);
  } else {
    y = spot.side === 'top' ? box.top - spot.gap - h : box.bottom + spot.gap;
    x = cx - w / 2 + spot.along * ((box.right - box.left + w) / 2);
  }
  x = clamp(x, area.left + EDGE_PX, area.right - EDGE_PX - w);
  y = clamp(y, area.top + EDGE_PX, area.bottom - EDGE_PX - h);
  return { left: x, top: y, right: x + w, bottom: y + h };
}

function overlap(a: ScreenBox, b: ScreenBox): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

function cost(rect: ScreenBox, box: ScreenBox, obstacles: readonly Obstacle[]): number {
  // A selection that fills the view cannot be kept clear: then at its edge.
  const deep = Math.min(rect.bottom - box.top, box.bottom - rect.top);
  let c = overlap(rect, box) > 0 ? NEVER + deep : 0;
  for (const o of obstacles) {
    const area = overlap(rect, o);
    if (area > 0) c += o.weight * (10 + Math.sqrt(area));
  }
  return c;
}

const SCAN_PX = 12;

/** Every place in `area`, as spots relative to `box`. */
function* everySpot(box: ScreenBox, size: ToolbarSize, area: ScreenBox): Generator<ToolbarSpot> {
  const { width: w, height: h } = size;
  for (let y = area.top + EDGE_PX; y + h <= area.bottom - EDGE_PX; y += SCAN_PX) {
    for (let x = area.left + EDGE_PX; x + w <= area.right - EDGE_PX; x += SCAN_PX) {
      // `spotRect` the other way round.
      const along = (x + w / 2 - (box.left + box.right) / 2) / ((box.right - box.left + w) / 2);
      yield y + h / 2 < (box.top + box.bottom) / 2
        ? { side: 'top', gap: box.top - h - y, along }
        : { side: 'bottom', gap: y - box.bottom, along };
    }
  }
}

export function placeContextualToolbar(
  box: ScreenBox,
  size: ToolbarSize,
  area: ScreenBox,
  obstacles: readonly Obstacle[],
  current: ToolbarSpot | null = null,
): ToolbarSpot {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const total = (spot: ToolbarSpot) => {
    const r = spotRect(spot, box, size, area);
    const away = Math.hypot((r.left + r.right) / 2 - cx, (r.top + r.bottom) / 2 - cy);
    const air = Math.hypot(
      Math.max(0, box.left - r.right, r.left - box.right),
      Math.max(0, box.top - r.bottom, r.top - box.bottom),
    );
    const far = Math.max(0, air - NEAR_PX) * FAR_COST;
    return cost(r, box, obstacles) + sideCost(r, box) + away / PX_PER_COST + far;
  };

  let best: ToolbarSpot = { side: 'top', gap: TOOLBAR_GAP_PX, along: 0 };
  let bestCost = Infinity;
  for (const side of SIDES) {
    for (const gap of GAPS) {
      for (const along of ALONG) {
        const spot = { side, gap, along };
        const c = total(spot);
        if (c < bestCost) {
          best = spot;
          bestCost = c;
        }
      }
    }
  }
  // Boxed in on every side of the selection: look everywhere.
  if (bestCost >= NEVER) {
    for (const spot of everySpot(box, size, area)) {
      const c = total(spot);
      if (c < bestCost) {
        best = spot;
        bestCost = c;
      }
    }
  }
  if (current && total(current) <= bestCost + STAY) return current;
  return best;
}
