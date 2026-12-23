/**
 * Where the selection toolbar goes: next to the selection, on whichever side
 * covers the least. A single-line diagram runs top to bottom, so above and
 * below a device are its pins and wires; the bar then stands upright beside it
 * between two feeders.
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
  /** The selection itself. */
  selection: 200,
  /** Pins of the selection and the way a wire leaves them. */
  ownPin: 8,
  /** Wires attached to the selection. */
  ownWire: 6,
  symbol: 4,
  label: 3,
  wire: 2,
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

/** The bar lying down; upright it is `short` wide and `long` tall. */
export interface ToolbarSize {
  long: number;
  short: number;
}

export const isUpright = (side: ToolbarSide): boolean => side === 'left' || side === 'right';

const SIDES: { side: ToolbarSide; cost: number }[] = [
  { side: 'top', cost: 0 },
  { side: 'right', cost: 2 },
  { side: 'left', cost: 3 },
  { side: 'bottom', cost: 6 },
];
export const TOOLBAR_GAP_PX = 14;
const GAPS = [TOOLBAR_GAP_PX, 26, 42, 64, 90];
/** Fine steps too: a bus is wide, and has gaps between its feeders. */
const ALONG = [0, -0.12, 0.12, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1];
/** Screen px from the middle of the selection that cost 1. */
const PX_PER_COST = 10;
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
  const upright = isUpright(spot.side);
  const w = upright ? size.short : size.long;
  const h = upright ? size.long : size.short;
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  let x: number;
  let y: number;
  if (upright) {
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
  let c = overlap(rect, box) > 0 ? WEIGHT.selection * 10 : 0;
  for (const o of obstacles) {
    const area = overlap(rect, o);
    if (area > 0) c += o.weight * (10 + Math.sqrt(area));
  }
  return c;
}

const SCAN_PX = 12;

/** Every place in `area`, both ways up, as spots relative to `box`. */
function* everySpot(box: ScreenBox, size: ToolbarSize, area: ScreenBox): Generator<ToolbarSpot> {
  for (const side of ['top', 'right'] as const) {
    const w = isUpright(side) ? size.short : size.long;
    const h = isUpright(side) ? size.long : size.short;
    for (let y = area.top + EDGE_PX; y + h <= area.bottom - EDGE_PX; y += SCAN_PX) {
      for (let x = area.left + EDGE_PX; x + w <= area.right - EDGE_PX; x += SCAN_PX) {
        // `spotRect` the other way round.
        yield side === 'top'
          ? {
              side,
              gap: box.top - h - y,
              along: (x + w / 2 - (box.left + box.right) / 2) / ((box.right - box.left + w) / 2),
            }
          : {
              side,
              gap: x - box.right,
              along: (y + h / 2 - (box.top + box.bottom) / 2) / ((box.bottom - box.top + h) / 2),
            };
      }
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
  const total = (spot: ToolbarSpot, sideCost: number) => {
    const r = spotRect(spot, box, size, area);
    const away = Math.hypot((r.left + r.right) / 2 - cx, (r.top + r.bottom) / 2 - cy);
    return cost(r, box, obstacles) + sideCost + away / PX_PER_COST;
  };

  let best: ToolbarSpot = { side: 'top', gap: TOOLBAR_GAP_PX, along: 0 };
  let bestCost = Infinity;
  for (const { side, cost: sideCost } of SIDES) {
    for (const gap of GAPS) {
      for (const along of ALONG) {
        const spot = { side, gap, along };
        const c = total(spot, sideCost);
        if (c < bestCost) {
          best = spot;
          bestCost = c;
        }
      }
    }
  }
  // Boxed in by panels on every side of the selection: look everywhere.
  if (bestCost >= WEIGHT.chrome) {
    for (const spot of everySpot(box, size, area)) {
      const c = total(spot, 0);
      if (c < bestCost) {
        best = spot;
        bestCost = c;
      }
    }
  }
  if (current) {
    const sideCost = SIDES.find((s) => s.side === current.side)!.cost;
    if (total(current, sideCost) <= bestCost + STAY) return current;
  }
  return best;
}
