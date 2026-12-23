/**
 * A way round for a wire whose plain route would be drawn over something.
 *
 * Shortest path (A*) over a sparse grid: the lines worth drawing on are the
 * pins' own, their exits, the middle between them, and one lane on each side
 * of every symbol near by. Nothing is forbidden, only priced. Running through
 * a symbol, over a foreign pin or along another conductor costs far more than
 * any detour, so a route always comes back and conflicts remain only where
 * there is truly no other way. Next come corners, then length; a crossing or
 * a sideways exit weighs about as much as a corner or a few.
 */

import { DOT_REACH } from '../lib/connection-dots';
import type { Orientation, WireEnd } from '../model';
import {
  AT_END,
  conflictCount,
  legRect,
  ON_LINE,
  pathConflicts,
  NEAR_BODY,
  pinExit,
  roomFrom,
  sharedLength,
  type Pt,
  type Rect,
  type Run,
  type Scene,
} from './wire-clearance';

const GRID = 10;
/** Straight run a wire takes out of a pin before it turns. */
const STUB = 20;
/** Least gap between a symbol's body and a lane beside it. */
const GAP = 8;
/** The same beside a label. */
const LABEL_GAP = 3;
/** How far around the two ends to look for a way, first try and second. */
const REACH = [100, 400];
/** Above this many symbols in reach, fewer spare lanes are tried. */
const CROWD = 40;
/** Give up beyond this many grid nodes (the plain route stays). */
const MAX_NODES = 60000;

const COST = {
  bend: 40,
  /** Leaving a pin sideways / against its exit. */
  sideways: 120,
  backwards: 3000,
  /** Leaving sideways along the symbol's own strokes. */
  alongSymbol: 1500,
  /** Turning closer to a pin than one grid step / than a full stub. */
  tightTurn: 60,
  earlyTurn: 25,
  throughBody: 1000,
  throughBodyPerUnit: 10,
  overPoint: 1500,
  shared: 400,
  sharedPerUnit: 8,
  /** A corner on another net's conductor looks like a tee. */
  cornerOnRun: 300,
  crossing: 15,
  crossingBus: 40,
  /** All along a symbol, so close that it looks stuck to it. */
  besideBody: 150,
  /** Per unit, hugging a symbol closer than a lane. */
  hug: 0.5,
  /** Right across a device's name or ratings: worth the other side of the
   *  symbol or a wider berth, never a run through anything. */
  throughLabel: 100,
  /** Per unit, close beside one: only ever breaks a tie. */
  nearLabel: 0.1,
  /** Per unit off the middle: settles ties symmetrically. */
  offMiddle: 0.01,
};

export interface RouteEnd {
  end: WireEnd;
  /** Where the plain route meets it (on a bus: the projected point). */
  at: Pt;
  /** Set for a bus: the wire may meet it anywhere on `from`..`to`. */
  bus?: { axis: 'x' | 'y'; from: number; to: number };
}

// Directions: 0 = east, 1 = south, 2 = west, 3 = north.
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const ORIENT: Orientation[] = ['e', 's', 'w', 'n'];
const DIR: Record<Orientation, number> = { e: 0, s: 1, w: 2, n: 3 };

/** `from` → `to`, or null when the surroundings are too big to search. */
export function avoidRoute(scene: Scene, from: RouteEnd, to: RouteEnd): Pt[] | null {
  // Drawn from either end, the same wire: search from the upper (then left)
  // one, or from the pin when the other end is a bus.
  const swap =
    !!from.bus || (!to.bus && (to.at[1] < from.at[1] || (to.at[1] === from.at[1] && to.at[0] < from.at[0])));
  if (swap && !(from.bus && to.bus)) {
    const back = avoidRoute(scene, to, from);
    return back && back.reverse();
  }
  let last: Pt[] | null = null;
  for (const reach of REACH) {
    const path = search(scene, from, to, reach);
    if (!path) return last;
    if (conflictCount(pathConflicts(scene, path, [from.end, to.end])) === 0) return path;
    last = path;
  }
  return last;
}

/** Answers of the last searches, by everything they depended on. */
const recent = new Map<string, { ox: number; oy: number; path: Pt[] }>();
const RECENT_MAX = 2000;

function middle(a: number, b: number): number {
  const m = (a + b) / 2;
  const g = Math.round(m / GRID) * GRID;
  return Math.min(Math.abs(g - a), Math.abs(g - b)) >= GRID ? g : m;
}

function search(scene: Scene, from: RouteEnd, to: RouteEnd, reach: number): Pt[] | null {
  const node = scene.model.terminalToNode.get(from.end) ?? scene.model.terminalToNode.get(to.end);
  const foreign = (n: string | undefined) => n === undefined || n !== node;
  const [s, g] = [from.at, to.at];
  const win = legRect(s, g, reach);

  // ---- The lines to draw on ----------------------------------------------
  const xs = new Set<number>([s[0], g[0], middle(s[0], g[0])]);
  const ys = new Set<number>([s[1], g[1], middle(s[1], g[1])]);
  const exits = [from, to].map((e) => {
    const o = pinExit(scene, e.end);
    if (!o) return -1;
    const d = DIR[o];
    if (DX[d]) xs.add(e.at[0] + DX[d] * STUB);
    else ys.add(e.at[1] + DY[d] * STUB);
    return d;
  });
  const leave = [from, to].map((e, k) =>
    ORIENT.map((o, d) => {
      if (exits[k] < 0 || d === exits[k]) return 0;
      if (d === (exits[k] + 2) % 4) return COST.backwards;
      return roomFrom(scene, e.end, o) === Infinity ? COST.sideways : COST.alongSymbol;
    }),
  );
  const bodies = scene.bodies.near(win).filter((b) => overlaps(b.rect, win));
  for (const { rect: r } of bodies) {
    xs.add(Math.floor((r.x1 - GAP) / GRID) * GRID);
    xs.add(Math.ceil((r.x2 + GAP) / GRID) * GRID);
    ys.add(Math.floor((r.y1 - GAP) / GRID) * GRID);
    ys.add(Math.ceil((r.y2 + GAP) / GRID) * GRID);
  }
  const labels = scene.labels().near(win).filter((r) => overlaps(r, win));
  if (bodies.length <= CROWD) {
    for (const r of labels) {
      xs.add(Math.floor((r.x1 - LABEL_GAP) / GRID) * GRID);
      xs.add(Math.ceil((r.x2 + LABEL_GAP) / GRID) * GRID);
    }
  }
  const runs = scene.runs.near(win).filter(
    (r) => foreign(r.node) && r.bus !== from.end && r.bus !== to.end && overlaps(legRect(r.a, r.b), win),
  );
  const points = scene.points.near(win).filter(
    (p) =>
      foreign(p.node) &&
      p.ref !== from.end &&
      p.ref !== to.end &&
      ![s, g].some((e) => Math.hypot(e[0] - p.at[0], e[1] - p.at[1]) <= AT_END),
  );
  // Same surroundings, same answer: while devices are dragged, or on the next
  // edit, only the wires near them are searched again. Measured from the grid
  // cell the wire starts in, so a group carries its routes along.
  const ox = Math.floor(s[0] / GRID) * GRID;
  const oy = Math.floor(s[1] / GRID) * GRID;
  const k: (number | string)[] = [reach, s[0] - ox, s[1] - oy, g[0] - ox, g[1] - oy, ...leave[0], ...leave[1]];
  if (to.bus) {
    const o = to.bus.axis === 'x' ? ox : oy;
    k.push(to.bus.axis, to.bus.from - o, to.bus.to - o);
  }
  for (const { rect: r } of bodies) k.push(r.x1 - ox, r.y1 - oy, r.x2 - ox, r.y2 - oy);
  k.push('|');
  for (const r of labels) k.push(r.x1 - ox, r.y1 - oy, r.x2 - ox, r.y2 - oy);
  k.push('|');
  for (const p of points) k.push(p.at[0] - ox, p.at[1] - oy, p.dot ? 1 : 0);
  k.push('|');
  for (const r of runs) k.push(r.a[0] - ox, r.a[1] - oy, r.b[0] - ox, r.b[1] - oy, r.bus ? 1 : 0);
  const key = k.join(' ');
  const known = recent.get(key);
  if (known) {
    // To the last digit: level with an end stays level with it.
    const dx = ox - known.ox;
    const dy = oy - known.oy;
    const at = (v: number, d: number, was: Pt[], u: 0 | 1) =>
      v === was[0][u] ? s[u] : v === was[was.length - 1][u] && !to.bus ? g[u] : v + d;
    return known.path.map((p) => [at(p[0], dx, known.path, 0), at(p[1], dy, known.path, 1)]);
  }
  // A lane somebody else already runs in: offer the ones beside it.
  const takenX = new Set<number>();
  const takenY = new Set<number>();
  for (const r of runs) {
    if (Math.abs(r.a[1] - r.b[1]) <= ON_LINE) takenY.add(Math.round(r.a[1]));
    else takenX.add(Math.round(r.a[0]));
  }
  for (let pass = 0; pass < (bodies.length <= CROWD ? 3 : 1); pass++) {
    for (const [set, taken] of [[xs, takenX], [ys, takenY]]) {
      for (const line of [...set]) {
        if (!taken.has(Math.round(line))) continue;
        set.add(line - GRID);
        set.add(line + GRID);
      }
    }
  }
  // And the ones beside a dot that is on a line.
  for (const p of points) {
    if (!p.dot) continue;
    for (const [set, v] of [[xs, p.at[0]], [ys, p.at[1]]] as const) {
      if (![...set].some((line) => Math.abs(line - v) <= DOT_REACH)) continue;
      set.add(Math.floor((v - DOT_REACH) / GRID) * GRID);
      set.add(Math.ceil((v + DOT_REACH) / GRID) * GRID);
    }
  }
  const X = [...xs].filter((x) => x >= win.x1 && x <= win.x2).sort((a, b) => a - b);
  const Y = [...ys].filter((y) => y >= win.y1 && y <= win.y2).sort((a, b) => a - b);
  const W = X.length;
  const H = Y.length;
  if (W * H > MAX_NODES) return null;

  // ---- What each stretch of line costs beyond its length -----------------
  /** Extra cost of the edge going east / south out of a node. */
  const east = new Float32Array(W * H);
  const south = new Float32Array(W * H);
  /** Extra cost of turning at a node. */
  const turn = new Float32Array(W * H);
  /** Every edge with some part in the open rectangle `r`. */
  const eachEdge = (r: Rect, fn: (edges: Float32Array, at: number, len: number) => void) => {
    const [i0, i1] = [lowerBound(X, r.x1), lowerBound(X, r.x2)];
    const [j0, j1] = [lowerBound(Y, r.y1), lowerBound(Y, r.y2)];
    for (let j = j0; j < H && Y[j] < r.y2; j++) {
      if (Y[j] <= r.y1) continue;
      for (let i = Math.max(0, i0 - 1); i < Math.min(i1, W - 1); i++) {
        const len = Math.min(X[i + 1], r.x2) - Math.max(X[i], r.x1);
        if (len > 0) fn(east, j * W + i, len);
      }
    }
    for (let i = i0; i < W && X[i] < r.x2; i++) {
      if (X[i] <= r.x1) continue;
      for (let j = Math.max(0, j0 - 1); j < Math.min(j1, H - 1); j++) {
        const len = Math.min(Y[j + 1], r.y2) - Math.max(Y[j], r.y1);
        if (len > 0) fn(south, j * W + i, len);
      }
    }
  };
  for (const { rect: r } of bodies) {
    const width = { e: r.x2 - r.x1, s: r.y2 - r.y1 };
    eachEdge(r, (edges, at, len) => {
      edges[at] += (COST.throughBody * len) / (edges === east ? width.e : width.s) + COST.throughBodyPerUnit * len;
    });
    eachEdge({ x1: r.x1 - NEAR_BODY, y1: r.y1 - NEAR_BODY, x2: r.x2 + NEAR_BODY, y2: r.y2 + NEAR_BODY }, (edges, at, len) => {
      edges[at] += (COST.besideBody * len) / ((edges === east ? width.e : width.s) + 2 * NEAR_BODY);
    });
    eachEdge({ x1: r.x1 - GAP, y1: r.y1 - GAP, x2: r.x2 + GAP, y2: r.y2 + GAP }, (edges, at, len) => {
      edges[at] += COST.hug * len;
    });
  }
  for (const text of labels) {
    const r = { x1: text.x1 - LABEL_GAP, y1: text.y1 - LABEL_GAP, x2: text.x2 + LABEL_GAP, y2: text.y2 + LABEL_GAP };
    const width = { e: r.x2 - r.x1, s: r.y2 - r.y1 };
    eachEdge(r, (edges, at, len) => {
      edges[at] += (COST.throughLabel * len) / (edges === east ? width.e : width.s);
    });
    eachEdge({ ...r, x1: r.x1 - STUB, x2: r.x2 + STUB }, (edges, at, len) => {
      edges[at] += COST.nearLabel * len;
    });
  }
  for (const p of points) {
    eachEdge(legRect(p.at, p.at, (p.dot ? DOT_REACH : ON_LINE) + 0.01), (edges, at) => {
      edges[at] += COST.overPoint;
    });
  }
  for (const r of runs) priceRun(r, X, Y, east, south, turn);

  // ---- A* ------------------------------------------------------------------
  // The hot loop of every drag: whatever depends on a line only is worked out
  // per line first, and the arrays are kept between searches.
  const [si, sj] = [lowerBound(X, s[0]), lowerBound(Y, s[1])];
  const start = sj * W + si;
  const bx = to.bus?.axis === 'x' ? to.bus : { from: g[0], to: g[0] };
  const by = to.bus?.axis === 'y' ? to.bus : { from: g[1], to: g[1] };
  const [gi0, gi1] = [lowerBound(X, bx.from), upperBound(X, bx.to) - 1];
  const [gj0, gj1] = [lowerBound(Y, by.from), upperBound(Y, by.to) - 1];
  /** What arriving in direction `d` costs. Into a bus: square on, not along it. */
  const arrive = [0, 1, 2, 3].map((d) =>
    to.bus ? ((to.bus.axis === 'x') === (DX[d] !== 0) ? COST.sideways : 0) : leave[1][(d + 2) % 4],
  );
  // Least cost of the corners still to come, by where the goal lies (sign of
  // the offset per axis) and the direction of travel.
  const corners = new Float64Array(36);
  for (let sx = -1; sx <= 1; sx++) {
    for (let sy = -1; sy <= 1; sy++) {
      for (let d = 0; d < 4; d++) {
        let least = Infinity;
        for (let a = 0; a < 4; a++) least = Math.min(least, minBends(d, a, sx, sy) * COST.bend + arrive[a]);
        corners[((sx + 1) * 3 + sy + 1) * 4 + d] = least;
      }
    }
  }
  corners.fill(0, 16, 20); // there
  // How far off the goal each line is, and on which side: the lower bound of
  // the cost from a node is `goX + goY + corners[sideX + sideY + direction]`.
  const goX = X.map((x) => (x < bx.from ? bx.from - x : x > bx.to ? x - bx.to : 0));
  const goY = Y.map((y) => (y < by.from ? by.from - y : y > by.to ? y - by.to : 0));
  const sideX = X.map((x, i) => (goX[i] === 0 ? 1 : x < bx.from ? 2 : 0) * 12);
  const sideY = Y.map((y, j) => (goY[j] === 0 ? 1 : y < by.from ? 2 : 0) * 4);
  /** Turning `d` along a pin's own line, away from it. */
  const tight = (d: number) => (d === 0 || d >= STUB ? 0 : d < GRID ? COST.tightTurn : COST.earlyTurn);
  const [tightSX, tightSY] = [X.map((x) => tight(Math.abs(x - s[0]))), Y.map((y) => tight(Math.abs(y - s[1])))];
  const [tightGX, tightGY] = [X.map((x) => tight(Math.abs(x - g[0]))), Y.map((y) => tight(Math.abs(y - g[1])))];
  const [ggi, ggj] = to.bus ? [-1, -1] : [gi0, gj0];
  const [midX, midY] = [(s[0] + g[0]) / 2, (s[1] + g[1]) / 2];
  const offX = X.map((x) => COST.offMiddle * Math.abs(x - midX));
  const offY = Y.map((y) => COST.offMiddle * Math.abs(y - midY));

  const states = W * H * 4;
  if (states > best.length) {
    best = new Float64Array(states * 2);
    prev = new Int32Array(states * 2);
  }
  best.fill(Infinity, 0, states);
  heap.clear();
  for (let d = 0; d < 4; d++) {
    const st = start * 4 + d;
    best[st] = leave[0][d];
    prev[st] = -1;
    heap.push(best[st] + goX[si] + goY[sj] + corners[sideX[si] + sideY[sj] + d], st);
  }
  while (heap.size > 0) {
    const st = heap.pop();
    const f = heap.key;
    const n = st >> 2;
    const dir = st & 3;
    const j = (n / W) | 0;
    const i = n - j * W;
    const cost = best[st];
    if (f > cost + (goX[i] + goY[j] + corners[sideX[i] + sideY[j] + dir]) + 1e-6) continue;
    if (n !== start && i >= gi0 && i <= gi1 && j >= gj0 && j <= gj1) {
      const path: Pt[] = [];
      for (let q = st; q >= 0; q = prev[q]) {
        const p: Pt = [X[(q >> 2) % W], Y[((q >> 2) / W) | 0]];
        const [a, b] = [path[path.length - 1], path[path.length - 2]];
        // Keep corners only.
        if (a && b && ((a[0] === b[0] && a[0] === p[0]) || (a[1] === b[1] && a[1] === p[1]))) path.pop();
        path.push(p);
      }
      path.reverse();
      if (recent.size >= RECENT_MAX) recent.delete(recent.keys().next().value!);
      recent.set(key, { ox, oy, path: path.map((p) => [p[0], p[1]]) });
      return path;
    }
    // Turning here, beyond the corner itself.
    let corner = COST.bend + turn[n];
    if (i === si) corner += tightSY[j];
    else if (j === sj) corner += tightSX[i];
    if (i === ggi) corner += tightGY[j];
    else if (j === ggj) corner += tightGX[i];
    for (let d = 0; d < 4; d++) {
      if (d === (dir ^ 2) || (n === start && d !== dir)) continue;
      const ni = i + DX[d];
      const nj = j + DY[d];
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const m = nj * W + ni;
      let c = cost;
      if (d !== dir) {
        c += corner;
        c += (d & 1) === 0 ? offY[j] : offX[i];
      }
      if (d === 0) c = c + (X[ni] - X[i]) + east[n];
      else if (d === 1) c = c + (Y[nj] - Y[j]) + south[n];
      else if (d === 2) c = c + (X[i] - X[ni]) + east[m];
      else c = c + (Y[j] - Y[nj]) + south[m];
      if (ni >= gi0 && ni <= gi1 && nj >= gj0 && nj <= gj1) c += arrive[d];
      const next = m * 4 + d;
      if (c >= best[next] - 1e-9) continue;
      best[next] = c;
      prev[next] = st;
      heap.push(c + (goX[ni] + goY[nj] + corners[sideX[ni] + sideY[nj] + d]), next);
    }
  }
  return null;
}

/** Cost and predecessor per node and direction, for the search running. */
let best = new Float64Array(0);
let prev = new Int32Array(0);

/** Fewest corners from travelling in `d` to arriving in `a`, when the goal
 *  lies in the direction (`sx`, `sy`). */
function minBends(d: number, a: number, sx: number, sy: number): number {
  const ahead = (dir: number) => DX[dir] * sx + DY[dir] * sy;
  if (d === a) return ahead(d) <= 0 ? 4 : (DX[d] ? sy : sx) === 0 ? 0 : 2;
  if (d === (a + 2) % 4) return 2;
  return ahead(d) >= 0 && ahead(a) > 0 ? 1 : 3;
}

/** Charge a foreign conductor to the edges along it and across it. */
function priceRun(r: Run, X: number[], Y: number[], east: Float32Array, south: Float32Array, turn: Float32Array): void {
  const W = X.length;
  const flat = Math.abs(r.a[1] - r.b[1]) <= ON_LINE;
  const box = legRect(r.a, r.b);
  const [U, V, along, across] = flat ? [X, Y, east, south] : [Y, X, south, east];
  const [u1, u2, v] = flat ? [box.x1, box.x2, r.a[1]] : [box.y1, box.y2, r.a[0]];
  const at = (u: number, w: number) => (flat ? w * W + u : u * W + w);
  // On the same line.
  for (let w = lowerBound(V, v - ON_LINE); w < V.length && V[w] <= v + ON_LINE; w++) {
    for (let u = Math.max(0, lowerBound(U, u1) - 1); u < U.length && U[u] <= u2; u++) {
      if (U[u] >= u1) turn[at(u, w)] += COST.cornerOnRun;
      if (u + 1 >= U.length) break;
      const len = flat
        ? sharedLength([U[u], v], [U[u + 1], v], r.a, r.b)
        : sharedLength([v, U[u]], [v, U[u + 1]], r.a, r.b);
      if (len > 0) along[at(u, w)] += COST.shared + COST.sharedPerUnit * len;
    }
  }
  // Across: charge the one edge that starts on or before the line.
  const w = lowerBound(V, v + 1e-9) - 1;
  if (w < 0 || w + 1 >= V.length) return;
  for (let u = lowerBound(U, u1); u < U.length && U[u] <= u2; u++) {
    across[at(u, w)] += r.bus ? COST.crossingBus : COST.crossing;
  }
}

const overlaps = (a: Rect, b: Rect) => a.x1 <= b.x2 && a.x2 >= b.x1 && a.y1 <= b.y2 && a.y2 >= b.y1;

/** First index with `list[i] >= v`. */
function lowerBound(list: number[], v: number): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index with `list[i] > v`. */
function upperBound(list: number[], v: number): number {
  const i = lowerBound(list, v);
  return list[i] === v ? i + 1 : i;
}

/** Min-heap with four children to a node; equal keys come out in the order
 *  they went in, so the same drawing always gets the same route. */
class Heap {
  private keys = new Float64Array(1024);
  private seqs = new Int32Array(1024);
  private vals = new Int32Array(1024);
  private seq = 0;
  size = 0;
  /** Key of what `pop` returned last. */
  key = 0;
  clear(): void {
    this.size = 0;
    this.seq = 0;
  }
  push(key: number, val: number): void {
    if (this.size === this.keys.length) this.grow();
    const { keys, seqs, vals } = this;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 2;
      if (keys[p] <= key) break;
      keys[i] = keys[p];
      seqs[i] = seqs[p];
      vals[i] = vals[p];
      i = p;
    }
    keys[i] = key;
    seqs[i] = this.seq++;
    vals[i] = val;
  }
  pop(): number {
    const { keys, seqs, vals } = this;
    const out = vals[0];
    this.key = keys[0];
    const n = --this.size;
    const key = keys[n];
    const seq = seqs[n];
    let i = 0;
    for (;;) {
      let c = 4 * i + 1;
      if (c >= n) break;
      for (let k = c + 1, end = Math.min(c + 4, n); k < end; k++) {
        if (keys[k] < keys[c] || (keys[k] === keys[c] && seqs[k] < seqs[c])) c = k;
      }
      if (keys[c] > key || (keys[c] === key && seqs[c] > seq)) break;
      keys[i] = keys[c];
      seqs[i] = seqs[c];
      vals[i] = vals[c];
      i = c;
    }
    keys[i] = key;
    seqs[i] = seq;
    vals[i] = vals[n];
    return out;
  }
  private grow(): void {
    const n = this.keys.length * 2;
    const bigger = <T extends Float64Array | Int32Array>(to: T, from: T): T => (to.set(from), to);
    this.keys = bigger(new Float64Array(n), this.keys);
    this.seqs = bigger(new Int32Array(n), this.seqs);
    this.vals = bigger(new Int32Array(n), this.vals);
  }
}
const heap = new Heap();
