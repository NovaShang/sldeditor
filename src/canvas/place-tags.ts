/** Where the labels of a highlight stand: beside their thing, off each other. */

import type { AnnBBox } from '../lib/annotation-geom';

export interface TagSpot {
  /** What it stands beside, px. */
  box: AnnBBox;
  w: number;
  h: number;
  /** Long things are named at their start, over the line. */
  long?: boolean;
}

const GAP = 7;
/** Between two labels. */
const AIR = 4;
/** More than this are not kept apart: too many to read, and to compare. */
const MOST = 150;

/** Size of a label that has no room as it is. */
export const SMALL_TAG = 0.8;

const over = (a: AnnBBox, b: AnnBBox) =>
  Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) *
  Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));

/**
 * Labels that stand on nothing: neither on another labelled thing nor on what
 * is in `off`. Smaller where that helps, and null where there is no room, for
 * what is also said elsewhere. A label stays next to its thing, or it would be
 * read as its neighbour's.
 */
export function placeTagsClear(
  tags: readonly TagSpot[],
  off: readonly AnnBBox[],
): ({ at: [number, number]; small: boolean } | null)[] {
  const placed: AnnBBox[] = [];
  if (tags.length > MOST) return placeTags(tags).map((at) => ({ at, small: false }));
  return tags.map((tag, i) => {
    const { box: b } = tag;
    const reach = tag.w + 2 * GAP;
    const near = { minX: b.minX - reach, minY: b.minY - reach, maxX: b.maxX + reach, maxY: b.maxY + reach };
    const taken = [...off, ...tags.flatMap((t, j) => (j === i ? [] : [t.box])), ...placed].filter((o) => over(near, o) > 0);
    // At its right it is on no wire of its own: rather smaller there than
    // whole above or below.
    for (const [k, from, to] of [[1, 0, 1], [SMALL_TAG, 0, 1], [1, 1, 8], [SMALL_TAG, 1, 8]]) {
      const [w, h] = [tag.w * k, tag.h * k];
      const [mx, my] = [(b.minX + b.maxX) / 2 - w / 2, (b.minY + b.maxY) / 2 - h / 2];
      const [left, right, top, foot] = [b.minX - GAP - w, b.maxX + GAP, b.minY - GAP - h, b.maxY + GAP];
      const spots: [number, number][] = [
        [right, my], [mx, foot], [left, my], [mx, top],
        [right, b.minY], [right, b.maxY - h], [left, b.minY], [left, b.maxY - h],
      ];
      for (const at of spots.slice(from, to)) {
        const r = { minX: at[0] - AIR / 2, minY: at[1] - AIR / 2, maxX: at[0] + w + AIR / 2, maxY: at[1] + h + AIR / 2 };
        if (taken.some((o) => over(r, o) > 0)) continue;
        placed.push(r);
        return { at, small: k !== 1 };
      }
    }
    return null;
  });
}

/** Top left corners, px. */
export function placeTags(tags: readonly TagSpot[]): [number, number][] {
  const placed: AnnBBox[] = [];
  const loose = tags.length > MOST;
  return tags.map((tag, i) => {
    const { box: b, w, h, long } = tag;
    const [mx, my] = [(b.minX + b.maxX) / 2 - w / 2, (b.minY + b.maxY) / 2 - h / 2];
    const right = b.maxX + GAP;
    const spots: [number, number][] = long
      ? [[b.minX, b.minY - GAP - h], [b.minX, b.maxY + GAP], [b.maxX - w, b.minY - GAP - h], [right, my]]
      : [[right, my], [mx, b.maxY + GAP], [b.minX - GAP - w, my], [mx, b.minY - GAP - h]];
    if (loose) return spots[0];
    for (let k = 1; k <= 4; k++) spots.push([right, my + k * (h + AIR)], [right, my - k * (h + AIR)]);
    let best = spots[0];
    let least = Infinity;
    for (const at of spots) {
      const r = { minX: at[0] - AIR, minY: at[1] - AIR, maxX: at[0] + w + AIR, maxY: at[1] + h + AIR };
      let cost = 0;
      for (const p of placed) cost += over(r, p);
      // Rather over another labelled thing than over its label.
      for (let j = 0; j < tags.length; j++) if (j !== i) cost += over(r, tags[j].box) / 4;
      if (cost < least) [least, best] = [cost, at];
      if (cost === 0) break;
    }
    placed.push({ minX: best[0], minY: best[1], maxX: best[0] + w, maxY: best[1] + h });
    return best;
  });
}

export interface NumberSpot {
  /** The thing itself, without its name, px. */
  box: AnnBBox;
  id: string;
  w: number;
  h: number;
}

export interface Surroundings {
  /** Symbols, printed texts, the title block: not covered. */
  things: readonly { box: AnnBBox; id?: string }[];
  /** The runs of the wires, and what each one connects. */
  wires: readonly { box: AnnBBox; ends: readonly string[] }[];
}

export interface PlacedNumber {
  at: [number, number];
  /** Where a line to its thing ends; null for a number right beside it. */
  lead: [number, number] | null;
}

/** Distances from the thing, px; the first is right beside it. */
const RINGS = [5, 14, 24, 36, 50, 70, 95, 130];
/** Below and above first: there is only the wire of the same circuit. */
const WAYS: readonly (readonly [number, number])[] = [
  [0, 1], [0, -1], [1, 0], [-1, 0], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7],
  [0.4, 0.9], [-0.4, 0.9], [0.4, -0.9], [-0.4, -0.9], [0.9, 0.4], [-0.9, 0.4], [0.9, -0.4], [-0.9, -0.4],
];
/** What a line to the thing costs, against distance in px. */
const LEAD_COST = 14;
const FOREIGN_WIRE_COST = 24;
const CROSSING_COST = 40;

const grown = (b: AnnBBox, by: number): AnnBBox => ({ minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by });

/**
 * The numbered discs of a list of findings. Each stands clear of all symbols
 * and texts, on nothing of another circuit if that can be helped. One that is
 * not right beside its thing, or just as near to another, gets a line to it.
 */
export function placeNumbers(tags: readonly NumberSpot[], around: Surroundings): PlacedNumber[] {
  const placed: AnnBBox[] = [];
  return tags.map(({ box: b, id, w, h }) => {
    const reach = grown(b, RINGS[RINGS.length - 1] + 2 * Math.max(w, h));
    const things = around.things.filter((o) => over(reach, grown(o.box, 0.5)) > 0);
    const wires = around.wires.filter((o) => !o.ends.includes(id) && over(reach, grown(o.box, 0.5)) > 0);
    const [cx, cy] = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
    /** To the edge of the symbol, a little inside: its corners are empty. */
    const leadTo = (x: number, y: number): [number, number] => {
      const [dx, dy] = [x - cx, y - cy];
      const k = Math.min(((b.maxX - b.minX) * 0.4) / Math.max(Math.abs(dx), 0.01), ((b.maxY - b.minY) * 0.45) / Math.max(Math.abs(dy), 0.01), 1);
      return [cx + dx * k, cy + dy * k];
    };
    let best: PlacedNumber = { at: [cx - w / 2, b.maxY + RINGS[0]], lead: null };
    let least = Infinity;
    RINGS.forEach((d, ring) => {
      if (d >= least) return;
      (ring === 0 ? WAYS.slice(0, 4) : WAYS).forEach(([ux, uy], i) => {
        const x = cx + ux * ((b.maxX - b.minX) / 2 + d + w / 2);
        const y = cy + uy * ((b.maxY - b.minY) / 2 + d + h / 2);
        const r = { minX: x - w / 2, minY: y - h / 2, maxX: x + w / 2, maxY: y + h / 2 };
        const tight = grown(r, 1);
        if (things.some((o) => over(tight, o.box) > 0) || placed.some((o) => over(grown(r, AIR / 2), o) > 0)) return;
        const foreign = wires.some((o) => over(tight, grown(o.box, 0.5)) > 0);
        // Straight above or below it is on the line of its own circuit.
        const shared = ux !== 0 && things.some((o) => o.id !== id && over(grown(r, RINGS[0] + 2), o.box) > 0);
        const lead = ring > 0 || foreign || shared ? leadTo(x, y) : null;
        let cost = d + i / 4 + (lead ? LEAD_COST : 0) + (foreign ? FOREIGN_WIRE_COST : 0);
        if (cost >= least) return;
        if (lead) {
          const crosses = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].some((k) => {
            const [px, py] = [x + (lead[0] - x) * k, y + (lead[1] - y) * k];
            return things.some((o) => o.id !== id && px > o.box.minX && px < o.box.maxX && py > o.box.minY && py < o.box.maxY);
          });
          if (crosses) cost += CROSSING_COST;
        }
        if (cost >= least) return;
        least = cost;
        best = { at: [r.minX, r.minY], lead };
      });
    });
    const [x, y] = best.at;
    placed.push({ minX: x, minY: y, maxX: x + w, maxY: y + h });
    return best;
  });
}
