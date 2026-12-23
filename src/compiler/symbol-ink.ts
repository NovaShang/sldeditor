/**
 * How far a wire can run sideways out of a pin before it touches the symbol.
 *
 * A symbol's rectangle cannot tell a pin at the tip of a lead, where turning
 * off at once reads fine, from one on the outline of a winding, where the
 * wire would lie on the winding itself. The drawing can: its strokes are
 * sampled once per library entry, coarsely, which is all a clearance needs.
 */

import type { LibraryEntry, Orientation } from '../model';

type Pt = [number, number];

/** A wire nearer than this to a stroke reads as part of the symbol. */
const CLEAR = 4;
/** Strokes this close to the pin itself are its own lead. */
const LEAD = 4;
const STEP = 2;

const cache = new WeakMap<LibraryEntry, Map<string, number>>();

/** Distance along local direction `o` from pin `pin` to the first stroke the
 *  wire would lie on or graze; Infinity when that way is open. */
export function sidewaysRoom(lib: LibraryEntry, pin: string, at: Pt, o: Orientation): number {
  let rooms = cache.get(lib);
  if (!rooms) cache.set(lib, (rooms = new Map()));
  const key = `${pin} ${o}`;
  const known = rooms.get(key);
  if (known !== undefined) return known;
  let room = Infinity;
  for (const [x, y] of inkOf(lib)) {
    const [dx, dy] = [x - at[0], y - at[1]];
    const [along, off] = o === 'n' ? [-dy, dx] : o === 's' ? [dy, dx] : o === 'e' ? [dx, dy] : [-dx, dy];
    if (Math.abs(off) < CLEAR && along > LEAD) room = Math.min(room, along);
  }
  rooms.set(key, room);
  return room;
}

const inks = new WeakMap<LibraryEntry, Pt[]>();

/** The strokes of a symbol as points, about `STEP` apart. */
export function inkOf(lib: LibraryEntry): Pt[] {
  const known = inks.get(lib);
  if (known) return known;
  const out: Pt[] = [];
  const line = (a: Pt, b: Pt) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP));
    for (let i = 0; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
  };
  const chain = (pts: Pt[]) => pts.forEach((p, i) => i && line(pts[i - 1], p));
  for (const [, tag, attrs] of lib.svg.matchAll(/<(line|polyline|polygon|rect|circle|ellipse|path)\b([^>]*)>/g)) {
    const num = (name: string) => Number(attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? 0) || 0;
    const text = (name: string) => attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '';
    if (tag === 'line') line([num('x1'), num('y1')], [num('x2'), num('y2')]);
    else if (tag === 'rect') {
      const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
      chain([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
    } else if (tag === 'circle' || tag === 'ellipse') {
      const [rx, ry] = tag === 'circle' ? [num('r'), num('r')] : [num('rx'), num('ry')];
      const at = (k: number): Pt => [num('cx') + rx * Math.cos(k), num('cy') + ry * Math.sin(k)];
      chain(Array.from({ length: 33 }, (_, i) => at((i * Math.PI) / 16)));
    } else if (tag === 'path') tracePath(text('d'), line);
    else {
      const v = (text('points').match(NUMBER) ?? []).map(Number);
      const pts: Pt[] = [];
      for (let i = 0; i + 1 < v.length; i += 2) pts.push([v[i], v[i + 1]]);
      if (tag === 'polygon' && pts.length) pts.push(pts[0]);
      chain(pts);
    }
  }
  inks.set(lib, out);
  return out;
}

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Curves and arcs as their chords: they are small parts of these symbols. */
function tracePath(d: string, line: (a: Pt, b: Pt) => void): void {
  let at: Pt = [0, 0];
  let start: Pt = at;
  for (const [, cmd, rest] of d.matchAll(/([MLHVCSQTAZ])([^MLHVCSQTAZ]*)/gi)) {
    const up = cmd.toUpperCase();
    const v = (rest.match(NUMBER) ?? []).map(Number);
    if (up === 'Z') {
      line(at, start);
      at = start;
      continue;
    }
    const n = ARGS[up];
    for (let i = 0; i + n <= v.length; i += n) {
      const [ox, oy] = cmd === up ? [0, 0] : at;
      const to: Pt =
        up === 'H' ? [ox + v[i], at[1]] : up === 'V' ? [at[0], oy + v[i]] : [ox + v[i + n - 2], oy + v[i + n - 1]];
      if (up === 'M' && i === 0) start = to;
      else line(at, to);
      at = to;
    }
  }
}
