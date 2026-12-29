/** The way of a dashed link between two things no wire connects: right angles
 *  only, and between sheets along the gaps rather than across what is drawn. */

import { sheetIndexAt, sheetRect, type Sheet } from '../model';
import type { AnnBBox } from '../lib/annotation-geom';

type Pt = [number, number];
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Kept from a sheet that has no neighbour on that side, and from what the
 *  link leaves or enters sideways; drawing units. */
const AIR = 24;

const middle = (b: AnnBBox): Pt => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];

/** Drops points that say nothing new. */
function tidy(path: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of path) {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (b && b[0] === p[0] && b[1] === p[1]) continue;
    if (a && b && ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1]))) out.pop();
    out.push(p);
  }
  return out;
}

/** Out of the foot of the one, into the head of the other; the other way
 *  round where the other stands higher; along below both where they stand
 *  side by side. */
function near(a: AnnBBox, b: AnnBBox): Pt[] {
  const [ax, bx] = [middle(a)[0], middle(b)[0]];
  const between = (from: number, to: number): Pt[] => {
    const y = (from + to) / 2;
    return [[ax, from], [ax, y], [bx, y], [bx, to]];
  };
  if (b.minY >= a.maxY) return between(a.maxY, b.minY);
  if (a.minY >= b.maxY) return between(a.minY, b.maxY);
  const y = Math.max(a.maxY, b.maxY) + AIR;
  return [[ax, a.maxY], [ax, y], [bx, y], [bx, b.maxY]];
}

/** The middle of the gap beside `r`, towards `side`. */
function gap(r: Rect, others: readonly Rect[], side: 'above' | 'below' | 'left' | 'right'): number {
  const v = side === 'above' || side === 'below';
  const [lo, hi] = v ? [r.y, r.y + r.h] : [r.x, r.x + r.w];
  let free = Infinity;
  for (const o of others) {
    // Only what stands across from it.
    if (v ? o.x >= r.x + r.w || o.x + o.w <= r.x : o.y >= r.y + r.h || o.y + o.h <= r.y) continue;
    const d = side === 'above' || side === 'left' ? lo - (v ? o.y + o.h : o.x + o.w) : (v ? o.y : o.x) - hi;
    if (d >= 0) free = Math.min(free, d);
  }
  const by = Math.min(free / 2, AIR);
  return side === 'above' || side === 'left' ? lo - by : hi + by;
}

/** SVG path of a curve out of the side of `a` that faces `b`, to the foot (or
 *  head) of `b` on that side. Null where there is no such side: one above the
 *  other, or on two sheets. */
export function curvedLink(a: AnnBBox, b: AnnBBox, sheets: readonly Sheet[] | undefined): string | null {
  const [ma, mb] = [middle(a), middle(b)];
  if (sheets?.length && sheetIndexAt(sheets, ma) !== sheetIndexAt(sheets, mb)) return null;
  const by = AIR / 4;
  const right = mb[0] > ma[0];
  const x = right ? a.maxX + by : a.minX - by;
  const to = right ? b.minX - by : b.maxX + by;
  if (right ? to <= x : to >= x) return null;
  const y = mb[1] < ma[1] ? b.maxY : b.minY;
  const bend = x + (to - x) * 0.7;
  return `M${x},${ma[1]}C${bend},${ma[1]} ${bend},${y} ${to},${y}`;
}

export function linkPath(a: AnnBBox, b: AnnBBox, sheets: readonly Sheet[] | undefined): Pt[] {
  const [ia, ib] = [a, b].map((box) => sheetIndexAt(sheets ?? [], middle(box)));
  if (!sheets || ia < 0 || ib < 0 || ia === ib) return tidy(near(a, b));
  const rects = sheets.map(sheetRect);
  const [from, to] = [rects[ia], rects[ib]];
  const [ax, bx] = [middle(a)[0], middle(b)[0]];
  // Out below, along the gap under its sheet, and in from above.
  const out = gap(from, rects, 'below');
  if (to.y >= from.y + from.h) {
    const into = gap(to, rects, 'above');
    // The very next row: one gap is both.
    if (!rects.some((r) => r !== from && r !== to && r.y >= from.y + from.h && r.y + r.h <= to.y)) {
      const y = (from.y + from.h + to.y) / 2;
      return tidy([[ax, a.maxY], [ax, y], [bx, y], [bx, b.minY]]);
    }
    const x = gap(to, rects, bx >= ax ? 'left' : 'right');
    return tidy([[ax, a.maxY], [ax, out], [x, out], [x, into], [bx, into], [bx, b.minY]]);
  }
  // In the same row, or higher up: beside the sheet and in just above it.
  const x = gap(to, rects, to.x + to.w / 2 >= from.x + from.w / 2 ? 'left' : 'right');
  const into = Math.max(to.y + Math.min(AIR, to.h / 20), b.minY - AIR);
  return tidy([[ax, a.maxY], [ax, out], [x, out], [x, into], [bx, into], [bx, b.minY]]);
}
