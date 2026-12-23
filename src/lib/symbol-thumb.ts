/**
 * The part of a symbol a small picture of it should show.
 *
 * A symbol's box holds its connection leads, which can be longer than the
 * device itself: at 30 px a disconnector was a hairline with a tick in it.
 * The thumbnail shows the device and a stub of each lead. The symbol itself is
 * never changed, only the window (`viewBox`) onto it.
 */

import { inkOf } from '../compiler/symbol-ink';
import type { LibraryEntry } from '../model/library';

/** A lead's stub, and the air around the picture, in symbol units. */
const STUB = 5;
const PAD = 1.5;
/** Farther from a lead's line than this is not that lead. */
const ON_LINE = 1.2;
/** Small symbols are enlarged at most this much. */
const MAX_SCALE = 1.4;

const cache = new WeakMap<LibraryEntry, Map<string, string>>();

/** `viewBox` for a picture of `entry` in a `w` × `h` px slot. */
export function thumbViewBox(entry: LibraryEntry, w: number, h: number): string {
  let boxes = cache.get(entry);
  if (!boxes) cache.set(entry, (boxes = new Map()));
  const key = `${w}x${h}`;
  let box = boxes.get(key);
  if (!box) boxes.set(key, (box = fit(entry, w, h)));
  return box;
}

function fit(entry: LibraryEntry, w: number, h: number): string {
  const body = bodyBox(entry);
  if (!body) return entry.viewBox;
  const [x0, y0, x1, y1] = body;
  const bw = Math.max(x1 - x0 + 2 * PAD, w / MAX_SCALE);
  const bh = Math.max(y1 - y0 + 2 * PAD, h / MAX_SCALE);
  const n = (v: number) => Number(v.toFixed(2));
  return [n((x0 + x1 - bw) / 2), n((y0 + y1 - bh) / 2), n(bw), n(bh)].join(' ');
}

function bodyBox(entry: LibraryEntry): [number, number, number, number] | null {
  const ink = placed(entry.svg, [...inkOf(entry), ...arcPoints(entry.svg), ...textCorners(entry.svg)]);
  const pins = entry.terminals;
  const onLead = ([x, y]: [number, number]) =>
    pins.some((p) =>
      p.orientation === 'n' || p.orientation === 's' ? Math.abs(x - p.x) < ON_LINE : Math.abs(y - p.y) < ON_LINE,
    );
  const body = ink.filter((p) => !onLead(p));
  if (body.length === 0) return null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  };
  for (const [x, y] of body) take(x, y);
  const [bx0, by0, bx1, by1] = [x0, y0, x1, y1];
  for (const p of pins) {
    // As far out as the pin, but no farther from the device than a stub.
    take(
      Math.min(Math.max(p.x, bx0 - STUB), bx1 + STUB),
      Math.min(Math.max(p.y, by0 - STUB), by1 + STUB),
    );
  }
  return [x0, y0, x1, y1];
}

/** Some symbols are mirrored as a whole by one group around everything. */
function placed(svg: string, pts: [number, number][]): [number, number][] {
  const m = /^<g transform="matrix\(([^)]*)\)">/.exec(svg)?.[1].trim().split(/[\s,]+/).map(Number);
  if (m?.length !== 6) return pts;
  const [a, b, c, d, e, f] = m;
  return pts.map(([x, y]) => [a * x + c * y + e, b * x + d * y + f]);
}

const NUM = '(-?[\\d.]+)';
const ARC = new RegExp(`M ${NUM} ${NUM} A ${NUM} ${NUM} 0 ([01]) ([01]) ${NUM} ${NUM}`, 'g');

/** Points along the arcs (`inkOf` has their chords only). Every arc in the
 *  library is an upright one written `M x y A rx ry 0 large sweep x y`. */
function arcPoints(svg: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of svg.matchAll(ARC)) {
    const [x0, y0, rx, ry, large, sweep, x1, y1] = m.slice(1).map(Number);
    if (!rx || !ry) continue;
    // On the unit circle: the centre lies beside the middle of the chord.
    const [ax, ay, bx, by] = [x0 / rx, y0 / ry, x1 / rx, y1 / ry];
    const half = Math.hypot(bx - ax, by - ay) / 2;
    if (half === 0) continue;
    const off = Math.sqrt(Math.max(0, 1 - half * half)) * (large === sweep ? -1 : 1);
    const r = Math.max(1, half);
    const cx = (ax + bx) / 2 - ((by - ay) / (2 * half)) * off;
    const cy = (ay + by) / 2 + ((bx - ax) / (2 * half)) * off;
    const from = Math.atan2(ay - cy, ax - cx);
    let turn = Math.atan2(by - cy, bx - cx) - from;
    if (sweep && turn < 0) turn += 2 * Math.PI;
    if (!sweep && turn > 0) turn -= 2 * Math.PI;
    for (let i = 0; i <= 16; i++) {
      const t = from + (turn * i) / 16;
      out.push([(cx + r * Math.cos(t)) * rx, (cy + r * Math.sin(t)) * ry]);
    }
  }
  return out;
}

/** Roughly where the lettering is: a letter is about 0.6 em wide. */
function textCorners(svg: string): [number, number][] {
  const out: [number, number][] = [];
  for (const [, attrs, content] of svg.matchAll(/<text\b([^>]*)>([^<]*)/g)) {
    const attr = (name: string) => attrs.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1];
    if (attrs.includes('transform=')) continue;
    const [x, y, size] = [Number(attr('x') ?? 0), Number(attr('y') ?? 0), Number(attr('font-size') ?? 16)];
    const width = content.length * size * 0.6;
    const left = attr('text-anchor') === 'middle' ? x - width / 2 : attr('text-anchor') === 'end' ? x - width : x;
    out.push([left, y - size * 0.75], [left + width, y]);
  }
  return out;
}
