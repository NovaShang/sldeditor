/**
 * Does a wire say what it connects?
 *
 * On an electrical drawing a line that runs through a symbol, over a pin it
 * is not joined to, or along another conductor reads as connected there. The
 * router (`avoid-route.ts`) uses these tests to keep automatic wires honest,
 * and the drawing check uses the same ones to report what could not be
 * avoided or was drawn by hand, so the two cannot disagree.
 *
 * A symbol's body is its viewBox, always the base entry's: switching the
 * symbol standard must never move a wire.
 */

import type { LibraryEntry, Orientation, TerminalRef, Wire, WireEnd, WireId } from '../model';
import type { InternalModel } from './internal-model';
import { LIBRARY } from './library-index';
import { transformPoint } from './transforms';

export type Pt = [number, number];

export interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** viewBoxes carry a 2-unit margin around the ink; one more keeps a wire
 *  along the pin row, or one that grazes an edge, out of the body. */
const BODY_INSET = 3;
/** Shortest stretch inside somebody else's body that counts. */
const MIN_CROSS = 2;
/** The same for a symbol the wire ends on: going back along its own short
 *  lead reads fine, going through the symbol does not. */
const MIN_CROSS_OWN = 24;
/** Two lines closer than this read as one. */
const VISIBLE = 4;
/** Shortest shared run with another conductor that reads as a joint. */
const MIN_SHARED = 4;
/** A pin this close to where a wire ends is touched whichever way it comes. */
export const AT_END = 6;
/** "On the same line", in world units. */
export const ON_LINE = 1;

export interface Body {
  id: string;
  rect: Rect;
}
/** A connection point: a device pin or a junction. */
export interface Point {
  ref: WireEnd;
  owner: string;
  at: Pt;
  node: string | undefined;
}
/** A straight conductor: one leg of a routed wire, or a whole bus. */
export interface Run {
  a: Pt;
  b: Pt;
  node: string | undefined;
  /** The bus it is, when it is one. */
  bus?: string;
}

/** Buckets rectangles by coarse cells so a leg only looks at its surroundings. */
export class Buckets<T> {
  private cells = new Map<number, { item: T; seen: number }[]>();
  private query = 0;
  add(r: Rect, item: T): void {
    const entry = { item, seen: 0 };
    const [i1, j1, i2, j2] = cellsOf(r);
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const list = this.cells.get(cellKey(i, j));
        if (list) list.push(entry);
        else this.cells.set(cellKey(i, j), [entry]);
      }
    }
  }
  near(r: Rect): T[] {
    const out: T[] = [];
    const q = ++this.query;
    const [i1, j1, i2, j2] = cellsOf(r);
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const list = this.cells.get(cellKey(i, j));
        if (!list) continue;
        for (const entry of list) {
          if (entry.seen === q) continue;
          entry.seen = q;
          out.push(entry.item);
        }
      }
    }
    return out;
  }
}

const CELL = 120;
const cellsOf = (r: Rect) => [
  Math.floor(r.x1 / CELL),
  Math.floor(r.y1 / CELL),
  Math.floor(r.x2 / CELL),
  Math.floor(r.y2 / CELL),
];
const cellKey = (i: number, j: number) => (i + 50000) * 100003 + (j + 50000);

/** What wires have to keep clear of, indexed by place. */
export interface Scene {
  model: InternalModel;
  bodies: Buckets<Body>;
  bodyOf: Map<string, Body>;
  points: Buckets<Point>;
  runs: Buckets<Run>;
  /** Names and ratings beside the symbols. Built on first use: only a wire
   *  that needs a way round ever asks. */
  labels: () => Buckets<Rect>;
  /** Two-pin devices wired the wrong way round, see `findCrossWired`. */
  crossWired: ReadonlySet<string>;
}

export const legRect = (a: Pt, b: Pt, pad = 0): Rect => ({
  x1: Math.min(a[0], b[0]) - pad,
  y1: Math.min(a[1], b[1]) - pad,
  x2: Math.max(a[0], b[0]) + pad,
  y2: Math.max(a[1], b[1]) + pad,
});

const viewBoxes = new WeakMap<LibraryEntry, number[] | null>();
function viewBoxOf(lib: LibraryEntry): number[] | null {
  let vb = viewBoxes.get(lib);
  if (vb === undefined) {
    const n = lib.viewBox.trim().split(/[\s,]+/).map(Number);
    vb = n.length === 4 && n.every(Number.isFinite) ? n : null;
    viewBoxes.set(lib, vb);
  }
  return vb;
}

/** The body rectangle of a placed element in world units, or null. */
function bodyRect(m: InternalModel, id: string): Rect | null {
  const re = m.elements.get(id);
  const place = m.layout.get(id);
  if (!re?.libraryDef || !place) return null;
  const vb = viewBoxOf(LIBRARY.get(re.element.kind) ?? re.libraryDef);
  if (!vb) return null;
  const [x, y, w, h] = vb;
  const r = legRect(transformPoint([x, y], place), transformPoint([x + w, y + h], place), -BODY_INSET);
  return r.x2 > r.x1 && r.y2 > r.y1 ? r : null;
}

export function buildScene(m: InternalModel, labelBoxes: () => Iterable<Rect> = () => []): Scene {
  let labels: Buckets<Rect> | null = null;
  const scene: Scene = {
    model: m,
    bodies: new Buckets(),
    bodyOf: new Map(),
    points: new Buckets(),
    runs: new Buckets(),
    labels: () => {
      if (!labels) {
        labels = new Buckets();
        for (const r of labelBoxes()) labels.add(r, r);
      }
      return labels;
    },
    crossWired: new Set(),
  };
  for (const id of m.elements.keys()) {
    const rect = bodyRect(m, id);
    if (!rect) continue;
    const body = { id, rect };
    scene.bodies.add(rect, body);
    scene.bodyOf.set(id, body);
  }
  for (const t of m.terminals.values()) {
    const node = m.terminalToNode.get(t.ref);
    // PE / N pins draw nothing until something is wired to them.
    if (t.role && !node) continue;
    const at = t.world as Pt;
    scene.points.add(legRect(at, at, ON_LINE), { ref: t.ref, owner: t.elementId, at, node });
  }
  for (const [id, j] of m.junctions) {
    if (j.degree === 0) continue;
    const at = j.world as Pt;
    scene.points.add(legRect(at, at, ON_LINE), { ref: id, owner: id, at, node: m.terminalToNode.get(id) });
  }
  for (const [id, rb] of m.buses) {
    const { axis, at, span } = rb.geometry;
    const h = span / 2;
    const a: Pt = axis === 'x' ? [at[0] - h, at[1]] : [at[0], at[1] - h];
    const b: Pt = axis === 'x' ? [at[0] + h, at[1]] : [at[0], at[1] + h];
    scene.runs.add(legRect(a, b, ON_LINE), { a, b, node: m.terminalToNode.get(id), bus: id });
  }
  return scene;
}

/** Register a routed wire, so the ones after it keep off its line. */
export function addRuns(scene: Scene, path: readonly Pt[], node: string | undefined): void {
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i], path[i + 1]];
    scene.runs.add(legRect(a, b, ON_LINE), { a, b, node });
  }
}

/** Element a dotted wire end belongs to; undefined for a bus or junction. */
export function pinOwner(end: WireEnd): string | undefined {
  const dot = end.lastIndexOf('.');
  return dot > 0 ? end.slice(0, dot) : undefined;
}

/** Length of an axis-parallel leg inside a rectangle. */
function insideLength(a: Pt, b: Pt, r: Rect): number {
  const x1 = Math.max(Math.min(a[0], b[0]), r.x1);
  const x2 = Math.min(Math.max(a[0], b[0]), r.x2);
  const y1 = Math.max(Math.min(a[1], b[1]), r.y1);
  const y2 = Math.min(Math.max(a[1], b[1]), r.y2);
  if (x2 < x1 || y2 < y1) return 0;
  return Math.max(x2 - x1, y2 - y1);
}

function pinWithin(scene: Scene, end: WireEnd, r: Rect): boolean {
  const p = scene.model.terminals.get(end as TerminalRef)?.world;
  return !!p && within(p as Pt, r);
}

const within = (p: Pt, r: Rect) => p[0] > r.x1 && p[0] < r.x2 && p[1] > r.y1 && p[1] < r.y2;

/** Length two legs run on top of each other (0 when merely crossing). */
export function sharedLength(a: Pt, b: Pt, c: Pt, d: Pt, tol = ON_LINE): number {
  const flat = Math.abs(a[1] - b[1]) <= ON_LINE;
  const u = flat ? 0 : 1;
  const v = 1 - u;
  if (Math.abs(c[v] - d[v]) > ON_LINE || Math.abs(c[v] - a[v]) > tol) return 0;
  return Math.max(
    0,
    Math.min(Math.max(a[u], b[u]), Math.max(c[u], d[u])) - Math.max(Math.min(a[u], b[u]), Math.min(c[u], d[u])),
  );
}

export interface SymbolConflict {
  pins: TerminalRef[];
  /** The wire ends on a pin of this symbol. */
  own: boolean;
  /** The wire's loose end lies inside it: worth a word, but no route helps. */
  inside?: boolean;
  at: Pt;
}

export interface PathConflicts {
  /** Symbols the path runs through, and the foreign pins of each it covers. */
  symbols: Map<string, SymbolConflict>;
  /** Joints of other nets under the path. */
  joints: number;
  /** Other conductors the path runs on top of. */
  shared: number;
}

export const conflictCount = (c: PathConflicts): number => {
  let n = c.joints + c.shared;
  for (const s of c.symbols.values()) if (!s.inside) n += 1 + s.pins.length;
  return n;
};

/**
 * What `path` (the wire between `ends`) is drawn over. Points and conductors
 * of the wire's own net are no conflict: touching them says nothing false.
 */
export function pathConflicts(scene: Scene, path: readonly Pt[], ends: readonly WireEnd[]): PathConflicts {
  const out: PathConflicts = { symbols: new Map(), joints: 0, shared: 0 };
  const node = scene.model.terminalToNode.get(ends[0]);
  const owners = ends.map(pinOwner);
  const through = new Map<Body, { len: number; at: Pt; most: number }>();
  const seen = new Set<unknown>();
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i], path[i + 1]];
    const box = legRect(a, b, ON_LINE);
    for (const body of scene.bodies.near(box)) {
      const len = insideLength(a, b, body.rect);
      if (len <= 0) continue;
      const r = body.rect;
      const mid: Pt = [
        (Math.max(box.x1, r.x1) + Math.min(box.x2, r.x2)) / 2,
        (Math.max(box.y1, r.y1) + Math.min(box.y2, r.y2)) / 2,
      ];
      const t = through.get(body);
      if (!t) through.set(body, { len, at: mid, most: len });
      else {
        t.len += len;
        if (len > t.most) [t.most, t.at] = [len, mid];
      }
    }
    for (const p of scene.points.near(box)) {
      if (seen.has(p) || ends.includes(p.ref) || (p.node !== undefined && p.node === node)) continue;
      if (p.at[0] < box.x1 || p.at[0] > box.x2 || p.at[1] < box.y1 || p.at[1] > box.y2) continue;
      // Another device's pin right where this wire ends: two symbols touch,
      // which is about them and not about the wire's way.
      if ([path[0], path[path.length - 1]].some((e) => Math.hypot(e[0] - p.at[0], e[1] - p.at[1]) <= AT_END)) continue;
      seen.add(p);
      if (!p.ref.includes('.')) {
        out.joints++;
        continue;
      }
      const s = out.symbols.get(p.owner);
      if (s) s.pins.push(p.ref as TerminalRef);
      else out.symbols.set(p.owner, { pins: [p.ref as TerminalRef], own: owners.includes(p.owner), at: p.at });
    }
    for (const r of scene.runs.near(box)) {
      if (seen.has(r) || (r.node !== undefined && r.node === node) || (r.bus && ends.includes(r.bus))) continue;
      if (sharedLength(a, b, r.a, r.b) <= MIN_SHARED || withinCrossWired(scene, owners, a, b, r)) continue;
      seen.add(r);
      out.shared++;
    }
  }
  for (const id of owners) if (id && (scene.crossWired.has(id) || isLineEnd(scene.model, id))) out.symbols.delete(id);
  for (const [body, t] of through) {
    if (owners.includes(body.id) && (scene.crossWired.has(body.id) || isLineEnd(scene.model, body.id))) continue;
    const own = owners.includes(body.id);
    if ((own ? t.most <= MIN_CROSS_OWN : t.len <= MIN_CROSS) || out.symbols.has(body.id)) continue;
    // A pin of the wire lies inside: the two symbols overlap, which is about
    // them and not about the wire's way.
    if (!own && ends.some((e) => pinWithin(scene, e, body.rect))) continue;
    if (own && ends.some((e) => pinOwner(e) === body.id && staysAtLead(scene, path, e, body.rect))) continue;
    const inside = !own && [path[0], path[path.length - 1]].some((p) => within(p, body.rect));
    out.symbols.set(body.id, { pins: [], own, at: t.at, ...(inside ? { inside } : {}) });
  }
  return out;
}

/** A two-pin load (socket, heater) at the end of its feeder, wired to the far
 *  pin only: the line meets the load at the near pin on its way, and either
 *  pin says the same. */
function isLineEnd(m: InternalModel, id: string): boolean {
  if (m.elements.get(id)?.libraryDef?.category !== 'load') return false;
  const pins = mainPins(m, id);
  return pins.length === 2 && pins.filter((p) => m.terminalToNode.has(p)).length === 1;
}

/**
 * Set `scene.crossWired`: devices in line whose two pins are wired the wrong way round: the wire on
 * the upper pin goes down through the symbol and the one on the lower pin
 * goes up. The picture still says what is meant, a device in series, and two
 * loops round it would not, so the router leaves such a pair alone. (The
 * drawing check does name the wires: turning the symbol puts it right.) Only
 * as a pair: when one of the wires has to go round something else anyway, the
 * device is routed like any other.
 */
export function findCrossWired(
  scene: Scene,
  paths: readonly { ends: readonly WireEnd[]; path: readonly Pt[] }[],
): void {
  const m = scene.model;
  const runsOver = new Map<WireEnd, boolean>();
  for (const { ends, path } of paths) {
    for (const end of ends) {
      const id = pinOwner(end);
      const pins = id ? mainPins(m, id) : [];
      if (pins.length !== 2 || !pins.includes(end as TerminalRef)) continue;
      const other = m.terminals.get(pins[0] === end ? pins[1] : pins[0])!.world;
      const over = path.some((p, i) => {
        if (i === 0) return false;
        const r = legRect(path[i - 1], p, ON_LINE);
        return other[0] >= r.x1 && other[0] <= r.x2 && other[1] >= r.y1 && other[1] <= r.y2;
      });
      runsOver.set(end, over && (runsOver.get(end) ?? true));
    }
  }
  const out = new Set<string>();
  for (const [end, over] of runsOver) {
    const id = pinOwner(end)!;
    if (over && mainPins(m, id).every((p) => runsOver.get(p))) out.add(id);
  }
  scene.crossWired = out;
  for (let changed = out.size > 0; changed; ) {
    changed = false;
    for (const { ends, path } of paths) {
      const mine = ends.map(pinOwner).filter((id): id is string => !!id && out.has(id));
      if (mine.length === 0 || pathConflicts(scene, path, ends).symbols.size === 0) continue;
      for (const id of mine) out.delete(id);
      changed = true;
    }
  }
}

/** The two wires of a cross-wired device overlap across its symbol: that much
 *  shared line belongs to the picture of it. */
function withinCrossWired(scene: Scene, owners: (string | undefined)[], a: Pt, b: Pt, run: Run): boolean {
  return owners.some((id) => {
    const r = id && scene.crossWired.has(id) ? scene.bodyOf.get(id)?.rect : undefined;
    if (!r) return false;
    const [p, q] = [legRect(a, b), legRect(run.a, run.b)];
    return (
      Math.max(p.x1, q.x1) >= r.x1 - BODY_INSET &&
      Math.min(p.x2, q.x2) <= r.x2 + BODY_INSET &&
      Math.max(p.y1, q.y1) >= r.y1 - BODY_INSET &&
      Math.min(p.y2, q.y2) <= r.y2 + BODY_INSET
    );
  });
}

const mainPins = (m: InternalModel, id: string): TerminalRef[] =>
  (m.elementToTerminals.get(id) ?? []).filter((ref) => !m.terminals.get(ref)?.role);

/** The wire turns off its own pin's lead without getting to the symbol proper
 *  or to a neighbouring lead: odd to look at, but it says the truth. */
function staysAtLead(scene: Scene, path: readonly Pt[], end: WireEnd, r: Rect): boolean {
  const m = scene.model;
  const pin = m.terminals.get(end as TerminalRef);
  if (!pin) return false;
  const mates = (m.elementToTerminals.get(pin.elementId) ?? []).filter(
    (ref) => m.terminals.get(ref)?.orientation === pin.orientation,
  );
  if (mates.length > 1) return false;
  const v = pin.orientation === 'n' || pin.orientation === 's' ? 1 : 0;
  const [lo, hi] = v === 1 ? [r.y1, r.y2] : [r.x1, r.x2];
  for (let i = 0; i + 1 < path.length; i++) {
    if (insideLength(path[i], path[i + 1], r) <= 0) continue;
    for (const p of [path[i], path[i + 1]]) {
      if (Math.abs(Math.max(lo, Math.min(hi, p[v])) - pin.world[v]) > MIN_CROSS_OWN) return false;
    }
  }
  return true;
}

/**
 * The way a wire leaves a pin. The library's word, unless that way leads
 * through the symbol itself: then the side the pin sits nearest to.
 */
export function pinExit(scene: Scene, end: WireEnd): Orientation | null {
  const t = scene.model.terminals.get(end as TerminalRef);
  if (!t) return null;
  const r = scene.bodyOf.get(t.elementId)?.rect;
  if (!r) return t.orientation;
  const depth: Record<Orientation, number> = {
    n: t.world[1] - r.y1,
    s: r.y2 - t.world[1],
    w: t.world[0] - r.x1,
    e: r.x2 - t.world[0],
  };
  if (depth[t.orientation] <= MIN_CROSS_OWN) return t.orientation;
  return (Object.keys(depth) as Orientation[]).reduce((p, q) => (depth[q] < depth[p] ? q : p));
}

/** Whether `path` keeps a visible distance from other nets' lines. */
export function standsClear(scene: Scene, path: readonly Pt[], ends: readonly WireEnd[]): boolean {
  const node = scene.model.terminalToNode.get(ends[0]);
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, b] = [path[i], path[i + 1]];
    for (const r of scene.runs.near(legRect(a, b, VISIBLE))) {
      if ((r.node !== undefined && r.node === node) || (r.bus && ends.includes(r.bus))) continue;
      if (sharedLength(a, b, r.a, r.b, VISIBLE) > MIN_SHARED) return false;
    }
  }
  return true;
}

export interface MisreadWire {
  wireId: WireId;
  ends: [WireEnd, WireEnd];
  /** The symbol it is drawn over. */
  elementId: string;
  /** Pins of that symbol under the wire that it is not joined to; empty when
   *  it only runs through the body. */
  pins: TerminalRef[];
  /** The wire ends on this very symbol. */
  own: boolean;
  /** Where on the drawing. */
  at: Pt;
}

/**
 * Wires drawn through a symbol, or over a pin they are not joined to:
 * automatic ones that found no way round and hand-drawn ones alike. The same
 * report serves the drawing check and hosts that read a drawing back.
 *
 * Left out, because the drawing still says the truth: a wire over the symbol
 * it ends on when that symbol has no other pin to be mistaken for.
 */
export function findMisreadWires(wires: readonly Wire[] | undefined, m: InternalModel): MisreadWire[] {
  const scene = buildScene(m);
  const out: MisreadWire[] = [];
  for (const w of wires ?? []) {
    const path = m.wireRenders.get(w.id)?.path;
    if (!path || path.length < 2) continue;
    for (const [elementId, s] of pathConflicts(scene, path, w.ends).symbols) {
      const single = (m.elements.get(elementId)?.libraryDef?.terminals.length ?? 0) < 2;
      if (s.own && single && s.pins.length === 0) continue;
      out.push({ wireId: w.id, ends: w.ends, elementId, pins: s.pins, own: s.own, at: s.at });
    }
  }
  return out;
}
