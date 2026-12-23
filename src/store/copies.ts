/**
 * Copies of a part of the drawing: what paste and duplicate put down, and
 * where.
 *
 *  - Names: a copy is another device, so it takes the next free number ("QF3",
 *    "Bay 5") when its name is taken. The contacts of a coil go with the coil;
 *    without it they are more contacts of the same device and keep its tag.
 *    Off-page connectors keep their name: it is what they connect to.
 *  - Wires inside the copied part come along. Of those that leave it, a
 *    duplicate keeps the ones to a bus: another feeder of the same board. A
 *    wire to anything else would tie two devices to one pin.
 *  - Place: a duplicate goes on where its row goes on, with the gap the row
 *    has; duplicated again after it was moved, it repeats that move. A paste
 *    goes to the point it is given, or beside it when that is taken.
 */

import type { InternalModel } from '../compiler/internal-model';
import { OPERATED_KINDS } from '../health/roles';
import { targetBox } from '../health/present';
import { annotationBBox } from '../lib/annotation-geom';
import { elementLabelBoxes } from '../lib/element-labels';
import { isContinuation } from '../lib/kind-families';
import type {
  Annotation,
  AnnotationId,
  Bus,
  BusId,
  BusLayout,
  DiagramFile,
  Element,
  ElementId,
  Junction,
  Placement,
  Wire,
  WireEnd,
} from '../model';
import { compile } from '../compiler';
import { endOwner } from './group-move';
import { mergeWires } from './connect-wire';
import { newAnnotationId, newBusId, newElementId, newJunctionId, wireIdFromEnds } from './id-allocator';

type Pt = [number, number];

/**
 * Self-contained snapshot of a copied selection. Placements are pre-resolved
 * (auto-layout positions baked in) so paste survives later edits to the
 * source diagram. Wires only include those whose endpoints are all within
 * the selection.
 */
export interface ClipboardData {
  elements: Element[];
  buses: Bus[];
  junctions: Junction[];
  placements: Record<ElementId, Placement>;
  busLayouts: Record<BusId, BusLayout>;
  wires: Wire[];
  /** Copied free annotations (from the `selectedAnnotations` channel). */
  annotations: Annotation[];
}

export interface Copied {
  diagram: DiagramFile;
  /** Original → copy. */
  ids: Map<string, string>;
  annotations: AnnotationId[];
}

/** `d` with a copy of `clip` moved by `by`, and `taps`, wires from it to what
 *  is on the drawing already. */
export function withCopies(d: DiagramFile, clip: ClipboardData, by: Pt, taps: readonly Wire[] = []): Copied {
  const ids = new Map<string, string>();
  // Each new id is taken before the next is looked for.
  let taken: DiagramFile = d;
  for (const { id, kind } of clip.elements) {
    const next = newElementId(taken, kind);
    ids.set(id, next);
    taken = { ...taken, elements: [...taken.elements, { id: next, kind }] };
  }
  for (const { id } of clip.buses) {
    const next = newBusId(taken);
    ids.set(id, next);
    taken = { ...taken, buses: [...(taken.buses ?? []), { id: next }] };
  }
  for (const { id } of clip.junctions) {
    const next = newJunctionId(taken);
    ids.set(id, next);
    taken = { ...taken, junctions: [...(taken.junctions ?? []), { id: next }] };
  }
  const annotations: Annotation[] = [];
  for (const a of clip.annotations) {
    const copy = { ...structuredClone(a), id: newAnnotationId(taken), at: moved(a.at, by) };
    annotations.push(copy);
    taken = { ...taken, annotations: [...(taken.annotations ?? []), copy] };
  }

  const names = freshNames(d, clip.elements);
  const layout = { ...(d.layout ?? {}) };
  for (const [from, to] of ids) {
    const p = clip.placements[from];
    if (p) layout[to] = { ...p, at: moved(p.at, by) };
  }
  const end = (e: WireEnd): WireEnd => {
    const to = ids.get(endOwner(e));
    return to ? ((to + e.slice(endOwner(e).length)) as WireEnd) : e;
  };
  const wires = [...clip.wires, ...taps].map((w): Wire => {
    const { route, path, by: _by, ...rest } = structuredClone(w);
    const ends: [WireEnd, WireEnd] = [end(w.ends[0]), end(w.ends[1])];
    const whole = ids.has(endOwner(w.ends[0])) && ids.has(endOwner(w.ends[1]));
    return {
      ...rest,
      id: wireIdFromEnds(...ends),
      ends,
      ...(whole && route ? { route } : {}),
      ...(whole && path ? { path: path.map((p) => moved(p, by)) } : {}),
    };
  });
  const list = <T>(old: T[] | undefined, more: T[]) => (more.length ? [...(old ?? []), ...more] : old);
  const allWires = mergeWires(d.wires ?? [], wires);
  return {
    diagram: {
      ...d,
      elements: [
        ...d.elements,
        ...clip.elements.map((e) => {
          const name = names.get(e.id);
          return { ...structuredClone(e), id: ids.get(e.id)!, ...(name !== undefined ? { name } : {}) };
        }),
      ],
      buses: list(d.buses, clip.buses.map((b) => {
        const at = clip.busLayouts[b.id];
        return { ...structuredClone(b), id: ids.get(b.id)!, ...(at ? { layout: { ...at, at: moved(at.at, by) } } : {}) };
      })),
      junctions: list(d.junctions, clip.junctions.map((j) => ({
        ...structuredClone(j),
        id: ids.get(j.id)!,
        ...(j.layout ? { layout: { at: moved(j.layout.at, by) } } : {}),
      }))),
      wires: allWires.length ? allWires : undefined,
      layout: Object.keys(layout).length ? layout : undefined,
      annotations: list(d.annotations, annotations),
    },
    ids,
    annotations: annotations.map((a) => a.id),
  };
}

const moved = (p: readonly [number, number], by: Pt): Pt => [p[0] + by[0], p[1] + by[1]];

// ---- Names -----------------------------------------------------------------

const firstLine = (name: string | undefined) => (name ?? '').split(/\r\n|\r|\n/)[0].trim();

/** "QF1", "-KM2", "T1 1000 kVA": a designation, its number, and the rest. */
const TAG = /^(-?\p{L}{1,4})(\d{1,4})(?![\p{L}\d.,/])(.*)$/u;
/** "Bay 1", "Bay 1 — 40 A": numbered by a word, and nothing but a dash, a
 *  comma or a bracket after the number. "Main 400 A" is a rating. */
const NUMBERED = /^(\D*\p{L}\D*)(\d{1,3})(?=\s*(?:$|[—–,:;(·]|-\s))(.*)$/u;

function numberOf(name: string): { stem: string; n: number; rest: string; tag: boolean } | null {
  const tag = TAG.exec(name);
  const m = tag ?? NUMBERED.exec(name);
  return m && { stem: m[1], n: Number(m[2]), rest: m[3], tag: !!tag };
}

/** New names, by element id, for copies whose name is taken. */
function freshNames(d: DiagramFile, copied: readonly Element[]): Map<ElementId, string> {
  const out = new Map<ElementId, string>();
  const key = (stem: string, n: number) => `${stem.replace(/^-/, '').trim().toLowerCase()} ${n}`;
  const used = new Set<string>();
  const stems = new Map<string, number>();
  for (const e of d.elements) {
    // An unnamed device is labelled with its id.
    const m = numberOf(firstLine(e.name) || e.id);
    if (!m) continue;
    const k = key(m.stem, m.n);
    if (!used.has(k)) stems.set(key(m.stem, 0), (stems.get(key(m.stem, 0)) ?? 0) + 1);
    used.add(k);
  }
  const taken = new Set(used);
  const renumbered = new Map<string, number>();
  // Coils and other devices first: their contacts follow.
  const contact = (e: Element) => !!OPERATED_KINDS[e.kind];
  for (const e of [...copied].sort((a, b) => Number(contact(a)) - Number(contact(b)))) {
    const first = firstLine(e.name);
    const m = first ? numberOf(first) : null;
    if (!m || isContinuation(e.kind)) continue;
    const k = key(m.stem, m.n);
    if (!taken.has(k)) continue;
    let n = renumbered.get(k);
    if (n === undefined) {
      if (contact(e)) continue;
      // Only one "Bay 1" on the drawing: that is a name, not a series.
      if (!m.tag && (stems.get(key(m.stem, 0)) ?? 0) < 2) continue;
      n = m.n + 1;
      while (used.has(key(m.stem, n))) n++;
      used.add(key(m.stem, n));
      renumbered.set(k, n);
    }
    out.set(e.id, `${m.stem}${n}${m.rest}${e.name!.trimStart().slice(first.length)}`);
  }
  return out;
}

// ---- Place -----------------------------------------------------------------

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
/** Air between a copy and what is there. */
const GAP = 4;
const STEP = 10;

const meet = (a: Box, b: Box, by: Pt) =>
  a.minX + by[0] < b.maxX + GAP && a.maxX + by[0] > b.minX - GAP && a.minY + by[1] < b.maxY + GAP && a.maxY + by[1] > b.minY - GAP;

function union(boxes: readonly Box[]): Box | null {
  if (!boxes.length) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/** Outlines of devices, buses and joints. */
function boxesOf(m: InternalModel): Box[] {
  return [...m.elements.keys(), ...m.buses.keys(), ...m.junctions.keys()].flatMap((id) => targetBox(m, id) ?? []);
}

/** Outlines of the names, of all devices or of these. */
const textsOf = (m: InternalModel, d: DiagramFile, ids?: readonly string[]): Box[] =>
  [...elementLabelBoxes(m, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize })]
    .filter(([id]) => !ids || ids.includes(id))
    .map(([, b]) => ({ minX: b.x1, minY: b.y1, maxX: b.x2, maxY: b.y2 }));

/** The model of a clipboard on its own. */
const modelOf = (clip: ClipboardData, like: DiagramFile): InternalModel =>
  compile({
    version: like.version,
    ...(like.customKinds ? { customKinds: like.customKinds } : {}),
    ...(like.meta?.diagramType ? { meta: { diagramType: like.meta.diagramType } } : {}),
    elements: clip.elements,
    layout: clip.placements,
    buses: clip.buses.map((b) => ({ ...b, layout: clip.busLayouts[b.id] ?? b.layout })),
    junctions: clip.junctions,
  });

/** How far around the wished-for place a paste looks for a free one. */
const SEARCH = 600;

/**
 * The offset that puts `clip` with its middle on `at`. Where something is in
 * the way it goes to the nearest free place, to the right when several are as
 * near, so that a copy never lies on its original nor on the last copy.
 */
export function pasteOffset(clip: ClipboardData, d: DiagramFile, m: InternalModel, at: Pt, grid: number): Pt {
  const own = modelOf(clip, d);
  const mine = boxesOf(own);
  const notes = clip.annotations.map(annotationBBox);
  const all = union([...mine, ...notes]);
  if (!all) return [0, 0];
  const snap = (v: number) => (grid ? Math.round(v / grid) * grid : v);
  const by: Pt = [snap(at[0] - (all.minX + all.maxX) / 2), snap(at[1] - (all.minY + all.maxY) / 2)];
  // Notes lie over a drawing by nature: only a note right on another counts.
  const theirs = mine.length ? boxesOf(m) : [];
  const spots = new Set((d.annotations ?? []).map((a) => String(a.at)));
  const free = (o: Pt) =>
    !mine.some((b) => theirs.some((t) => meet(b, t, o))) && !clip.annotations.some((a) => spots.has(String(moved(a.at, o))));
  if (free(by)) return by;
  // Moving aside anyway, it also keeps clear of the names, where there is room.
  const mineAll = [...mine, ...textsOf(own, d)];
  const theirsAll = [...theirs, ...textsOf(m, d)];
  const clear = (o: Pt) => free(o) && !mineAll.some((b) => theirsAll.some((t) => meet(b, t, o)));
  for (const fits of [clear, free]) {
    for (let r = STEP; r <= SEARCH; r += STEP) {
      for (const [x, y] of [[r, 0], [0, r], [-r, 0], [0, -r]]) {
        const o: Pt = [by[0] + x, by[1] + y];
        if (fits(o)) return o;
      }
    }
  }
  return by;
}

/** The pin a part hangs from: at the top, or at the left for one that lies. */
function hangsFrom(m: InternalModel, ids: readonly string[]): { at: Pt; o: string } | null {
  let best: { at: Pt; o: string } | null = null;
  for (const id of ids) {
    const t = (m.elementToTerminals.get(id) ?? []).map((r) => m.terminals.get(r)).find((p) => p && !p.role);
    if (t && (!best || t.world[1] < best.at[1])) best = { at: t.world, o: t.orientation };
  }
  return best;
}

/** Where a duplicate of `ids` goes. `clip` is the same part as a clipboard. */
export function duplicateOffset(clip: ClipboardData, d: DiagramFile, m: InternalModel, ids: readonly string[]): Pt {
  const boxes = ids.flatMap((id) => targetBox(m, id) ?? []);
  if (!boxes.length) return [2 * STEP, 2 * STEP];
  const text = textsOf(m, d, ids);
  const [mineAll, theirs, theirsAll] = [[...boxes, ...text], boxesOf(m), [...boxesOf(m), ...textsOf(m, d)]];
  const free = (by: Pt) => !boxes.some((b) => theirs.some((t) => meet(b, t, by)));
  const clear = (by: Pt) => !mineAll.some((b) => theirsAll.some((t) => meet(b, t, by)));
  /** The first free place, a whole number of `by` away. */
  const nth = (by: Pt): Pt | null => {
    // Names that are longer than the row is wide run into each other anyway.
    const fits = mineAll.some((a) => mineAll.some((b) => meet(a, b, by))) ? free : clear;
    for (let n = 1; n <= 200; n++) if (fits([n * by[0], n * by[1]])) return [n * by[0], n * by[1]];
    return null;
  };
  const pin = hangsFrom(m, ids);
  // Feeders stand side by side; what hangs from an upright bus goes down.
  const k = pin && (pin.o === 'e' || pin.o === 'w') ? 1 : 0;
  const along = (v: number): Pt => (k === 0 ? [v, 0] : [0, v]);
  if (pin) {
    const mine = new Set(ids);
    // The row: pins at the same height, and whatever hangs from the same bus.
    const links = (d.wires ?? []).map((w) => w.ends.map(endOwner));
    const buses = new Set(links.filter((l) => l.some((e) => mine.has(e))).flat().filter((e) => m.buses.has(e)));
    const mates = new Set(links.filter((l) => l.some((e) => buses.has(e))).flat());
    const gaps: number[] = [];
    for (const [id, refs] of m.elementToTerminals) {
      const t = mine.has(id) ? undefined : refs.map((r) => m.terminals.get(r)).find((p) => p && !p.role);
      if (!t || t.orientation !== pin.o || (!mates.has(id) && Math.abs(t.world[1 - k] - pin.at[1 - k]) > 0.5)) continue;
      gaps.push(Math.abs(t.world[k] - pin.at[k]));
    }
    const gap = Math.min(...gaps.filter((g) => g > 1));
    const next = Number.isFinite(gap) ? nth(along(gap)) : null;
    if (next) return next;
  }
  // Nothing to go by: beside it, clear of its text.
  // A bus alone: another level.
  const down = k === 1 || (clip.elements.length === 0 && ids.every((id) => m.buses.get(id)?.geometry.axis === 'x'));
  const all = union(mineAll)!;
  const size = down ? all.maxY - all.minY : all.maxX - all.minX;
  const gap = Math.max(40, Math.ceil((size + 20) / STEP) * STEP);
  return nth(down ? [0, gap] : [gap, 0]) ?? [gap, 0];
}

/** How far the last tap on a bus stays from its end. */
const [MARGIN_MIN, MARGIN_MAX] = [20, 80];

/**
 * `d` with bus `id` drawn out so that the new taps `ats` are on it, with the
 * margin its ends have. As it is when it reaches far enough, or when something
 * stands where it would grow.
 */
export function busReaching(d: DiagramFile, m: InternalModel, id: BusId, ats: readonly Pt[], taps: readonly Pt[]): DiagramFile {
  const g = m.buses.get(id)?.geometry;
  if (!g) return d;
  const k = g.axis === 'x' ? 0 : 1;
  let [lo, hi] = [g.at[k] - g.span / 2, g.at[k] + g.span / 2];
  const last = taps.map((t) => t[k]).filter((v) => v >= lo && v <= hi);
  const others = [...m.elements.keys(), ...m.buses.keys()].filter((o) => o !== id).flatMap((o) => targetBox(m, o) ?? []);
  /** The new end for a tap at `v`, `dir` being the way it grows; its middle and
   *  its ends stay on the grid. */
  const grown = (v: number, end: number, dir: 1 | -1): number => {
    if ((v - end) * dir <= 0) return end;
    const margin = last.length ? Math.min(...last.map((t) => (end - t) * dir)) : MARGIN_MIN;
    const by = (v - end) * dir + Math.min(MARGIN_MAX, Math.max(MARGIN_MIN, margin));
    const next = end + dir * Math.ceil(by / (2 * STEP)) * 2 * STEP;
    const [a, b] = [Math.min(end + dir * (GAP + 1 + STEP), next), Math.max(end + dir * (GAP + 1 + STEP), next)];
    // Not up to another bus either: the two would read as one.
    const c = g.at[1 - k];
    const strip: Box =
      k === 0 ? { minX: a - STEP, maxX: b + STEP, minY: c - 2, maxY: c + 2 } : { minX: c - 2, maxX: c + 2, minY: a - STEP, maxY: b + STEP };
    return others.some((o) => meet(strip, o, [0, 0])) ? end : next;
  };
  const old = [lo, hi];
  hi = grown(Math.max(...ats.map((t) => t[k])), hi, 1);
  lo = grown(Math.min(...ats.map((t) => t[k])), lo, -1);
  if (lo === old[0] && hi === old[1]) return d;
  const mid: Pt = [g.at[0], g.at[1]];
  mid[k] = (lo + hi) / 2;
  return {
    ...d,
    buses: d.buses!.map((b) =>
      b.id === id ? { ...b, layout: { ...(b.layout ?? (g.rot ? { rot: g.rot } : {})), at: mid, span: hi - lo } } : b,
    ),
  };
}
