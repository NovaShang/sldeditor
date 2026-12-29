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
 *  - An enclosure brings what is in it, and its frame needs room like a device:
 *    set down over others it would take them for its own.
 */

import type { InternalModel } from '../compiler/internal-model';
import { OPERATED_KINDS } from '../health/roles';
import { targetBox } from '../health/present';
import { annotationBBox } from '../lib/annotation-geom';
import { busNameBox, placeBusNames } from '../lib/circuit-marks';
import { elementLabelBoxes, labelBlockWidth, resolveLabelFontSize } from '../lib/element-labels';
import { placeWireTexts, wireTextBox } from '../lib/wire-labels';
import { isContinuation } from '../lib/kind-families';
import type {
  LibraryEntry,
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
  /** Symbols of the drawing's own that the devices use: it may be pasted into
   *  another drawing. */
  kinds?: LibraryEntry[];
  /** What the devices named by a `fedFrom` are: in another drawing the same id
   *  is another device. */
  feeders?: Record<ElementId, FeederMark>;
}

export interface FeederMark {
  kind: string;
  name?: string;
}

export interface Copied {
  diagram: DiagramFile;
  /** Original → copy. */
  ids: Map<string, string>;
  annotations: AnnotationId[];
}

/** `d` with the symbols of its own that `clip` needs. */
function withKinds(d: DiagramFile, clip: ClipboardData): DiagramFile {
  const more = (clip.kinds ?? []).filter((k) => !d.customKinds?.some((o) => o.id === k.id));
  return more.length ? { ...d, customKinds: [...(d.customKinds ?? []), ...more] } : d;
}

/** Whether the circuit a copied board hung on is on this drawing. */
function isThere(d: DiagramFile, clip: ClipboardData, id: ElementId): boolean {
  const [was, is] = [clip.feeders?.[id], d.elements.find((e) => e.id === id)];
  return !!was && !!is && was.kind === is.kind && was.name === is.name;
}

/** `d` with a copy of `clip` moved by `by`, and `taps`, wires from it to what
 *  is on the drawing already. */
export function withCopies(d: DiagramFile, clip: ClipboardData, by: Pt, taps: readonly Wire[] = []): Copied {
  d = withKinds(d, clip);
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
          const { fedFrom, ...copy } = structuredClone(e);
          // Two boards on one circuit is not what a copy means; a board that was
          // cut out and put in again keeps its feeder.
          const taken = fedFrom !== undefined && d.elements.some((x) => x.fedFrom === fedFrom);
          const feeder = fedFrom && (ids.get(fedFrom) ?? (!taken && isThere(d, clip, fedFrom) ? fedFrom : undefined));
          return { ...copy, ...(feeder ? { fedFrom: feeder } : {}), id: ids.get(e.id)!, ...(name !== undefined ? { name } : {}) };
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

/** What the wires take up, every stretch of line. */
const linesOf = (m: InternalModel): Box[] =>
  [...m.wireRenders.values()].flatMap(({ path }) =>
    path.slice(1).map((q, i) => ({
      minX: Math.min(path[i][0], q[0]),
      minY: Math.min(path[i][1], q[1]),
      maxX: Math.max(path[i][0], q[0]),
      maxY: Math.max(path[i][1], q[1]),
    })),
  );

/** The texts on wires and the names of busbars. */
function wireTextsOf(m: InternalModel, d: DiagramFile): Box[] {
  if (d.meta?.labelMode === 'off') return [];
  const fs = resolveLabelFontSize(d.meta?.labelFontSize);
  return [
    ...placeWireTexts(m.wireRenders, fs).map((l) => {
      if (l.part === 'cable') {
        const b = wireTextBox(l, fs, labelBlockWidth);
        return { minX: b.x1, maxX: b.x2, minY: b.y1, maxY: b.y2 };
      }
      // Beside an upright wire a text wraps when something stands next to it.
      const w = l.textAnchor === 'middle' ? labelBlockWidth(l.lines, fs) : 3 * fs;
      const x = l.textAnchor === 'middle' ? l.world[0] - w / 2 : l.world[0];
      return { minX: x, maxX: x + w, minY: l.world[1] - fs, maxY: l.world[1] + (l.lines.length - 1) * l.lineHeight };
    }),
    ...placeBusNames(m, fs, d.meta?.labelMode).map((n) => {
      const b = busNameBox(n, fs);
      return { minX: b.x0, maxX: b.x1, minY: b.y0, maxY: b.y1 };
    }),
  ];
}

/** The frames of enclosures. */
const framesOf = (list: readonly Annotation[] | undefined): Box[] =>
  (list ?? []).flatMap((a) =>
    a.type === 'enclosure' ? [{ minX: a.at[0], minY: a.at[1], maxX: a.at[0] + a.size[0], maxY: a.at[1] + a.size[1] }] : [],
  );
const within = (a: Box, b: Box, by: Pt) =>
  a.minX + by[0] >= b.minX && a.maxX + by[0] <= b.maxX && a.minY + by[1] >= b.minY && a.maxY + by[1] <= b.maxY;
/** Whether frame `a` runs into frame `b`; standing in it is fine. */
const crossesFrame = (a: Box, b: Box, by: Pt) => meet(a, b, by) && !within(a, b, by);

/** The model of a clipboard on its own. */
const modelOf = (clip: ClipboardData, into: DiagramFile): InternalModel => {
  const like = withKinds(into, clip);
  return compile({
    version: like.version,
    ...(like.customKinds ? { customKinds: like.customKinds } : {}),
    ...(like.meta?.diagramType ? { meta: { diagramType: like.meta.diagramType } } : {}),
    elements: clip.elements,
    layout: clip.placements,
    buses: clip.buses.map((b) => ({ ...b, layout: clip.busLayouts[b.id] ?? b.layout })),
    junctions: clip.junctions,
  });
};

/** How far around the wished-for place a paste looks for a free one. */
const SEARCH = 600;

/**
 * The offset that puts `clip` with its middle on `at`. Where something is in
 * the way it goes to the nearest free place, to the right when several are as
 * near, so that a copy never lies on its original nor on the last copy, nor on
 * a wire, where it would look connected. Only a place the user points at
 * (`pointed`) may be on a wire: that is where they want it.
 */
export function pasteOffset(clip: ClipboardData, d: DiagramFile, m: InternalModel, at: Pt, grid: number, pointed = true): Pt {
  const own = modelOf(clip, d);
  const devices = boxesOf(own);
  // An empty frame may be put around what is there: that is what it is for.
  const frames = devices.length ? framesOf(clip.annotations) : [];
  const mine = [...devices, ...frames];
  const theirFrames = framesOf(d.annotations);
  const notes = clip.annotations.map(annotationBBox);
  const all = union([...mine, ...notes]);
  if (!all) return [0, 0];
  const snap = (v: number) => (grid ? Math.round(v / grid) * grid : v);
  const by: Pt = [snap(at[0] - (all.minX + all.maxX) / 2), snap(at[1] - (all.minY + all.maxY) / 2)];
  // Notes lie over a drawing by nature: only a note right on another counts.
  const theirs = mine.length ? boxesOf(m) : [];
  const spots = new Set((d.annotations ?? []).map((a) => String(a.at)));
  const free = (o: Pt) =>
    !mine.some((b) => theirs.some((t) => meet(b, t, o))) &&
    !frames.some((b) => theirFrames.some((t) => crossesFrame(b, t, o))) &&
    !clip.annotations.some((a) => spots.has(String(moved(a.at, o))));
  if (pointed && free(by)) return by;
  // Moving aside anyway, it also keeps clear of wires and names, where there is
  // room.
  const mineAll = [...mine, ...textsOf(own, d)];
  const theirsAll = mine.length ? [...theirs, ...textsOf(m, d), ...linesOf(m), ...wireTextsOf(m, d)] : [];
  const clear = (o: Pt) => free(o) && !mineAll.some((b) => theirsAll.some((t) => meet(b, t, o)));
  const far = SEARCH + (frames.length ? Math.max(all.maxX - all.minX, all.maxY - all.minY) : 0);
  for (const fits of [clear, free]) {
    for (let r = 0; r <= far; r += STEP) {
      for (const [x, y] of [[r, 0], [0, r], [-r, 0], [0, -r]]) {
        const o: Pt = [by[0] + x, by[1] + y];
        if (fits(o)) return o;
      }
    }
  }
  return by;
}

/** `by`, or as near to it as an enclosure in `clip` has room for its frame. */
export function beside(clip: ClipboardData, d: DiagramFile, m: InternalModel, by: Pt): Pt {
  if (!framesOf(clip.annotations).length) return by;
  const all = union([...boxesOf(modelOf(clip, d)), ...clip.annotations.map(annotationBBox)])!;
  return pasteOffset(clip, d, m, [(all.minX + all.maxX) / 2 + by[0], (all.minY + all.maxY) / 2 + by[1]], STEP);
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

/** The parts of `ids` that hold together by wires among themselves. */
function piecesOf(links: readonly string[][], ids: readonly string[]): string[][] {
  const left = new Set(ids);
  const out: string[][] = [];
  for (const first of ids) {
    if (!left.delete(first)) continue;
    const piece = new Set([first]);
    for (const id of piece) {
      for (const l of links) if (l.includes(id)) for (const e of l) if (left.delete(e)) piece.add(e);
    }
    out.push([...piece]);
  }
  return out;
}

/** A row: which way it runs and where along it things stand. */
interface Row {
  k: 0 | 1;
  bus?: BusId;
  /** Places of the selection, and all of them. */
  own: number[];
  slots: number[];
  mates: string[];
}

/**
 * The row a selection is part of. On a bus: what hangs from it on the same
 * side, so neither the incomer above nor a tie in line with the bus is in the
 * row of the feeders below. Without one: what stands at the same height and
 * no further off than the row is wide.
 */
function rowOf(d: DiagramFile, m: InternalModel, ids: readonly string[], pieces: readonly string[][]): Row | null {
  const mine = new Set(ids);
  const buses = new Map<string, { id: string; side: number; along: number }[]>();
  for (const w of d.wires ?? []) {
    for (const [bus, end] of [w.ends, [w.ends[1], w.ends[0]]]) {
      const g = mine.has(bus) ? undefined : m.buses.get(bus)?.geometry;
      const at = (m.terminals.get(end as never) ?? m.junctions.get(end))?.world;
      if (!g || !at) continue;
      const k = g.axis === 'x' ? 0 : 1;
      const off = at[1 - k] - g.at[1 - k];
      if (Math.abs(off) < 1) continue;
      const taps = buses.get(bus) ?? [];
      const id = endOwner(end);
      const side = Math.sign(off);
      // A device with several wires to the bus has one place on it.
      if (!taps.some((t) => t.id === id && t.side === side)) taps.push({ id, side, along: at[k] });
      buses.set(bus, taps);
    }
  }
  // The bus and side with most of the selection; below comes first, that is
  // the feeders' row.
  const [best] = [...buses]
    .flatMap(([bus, taps]) =>
      [1, -1].map((side) => {
        const row = taps.filter((t) => t.side === side);
        return { bus, side, row, own: row.filter((t) => mine.has(t.id)), k: m.buses.get(bus)!.geometry.axis === 'x' ? 0 : 1 } as const;
      }),
    )
    .sort((a, b) => b.own.length - a.own.length || b.side - a.side);
  if (best?.own.length) {
    return { k: best.k, bus: best.bus, own: best.own.map((t) => t.along), slots: best.row.map((t) => t.along), mates: best.row.map((t) => t.id) };
  }

  const heads = pieces.flatMap((p) => hangsFrom(m, p) ?? []);
  if (!heads.length) return null;
  const k = heads[0].o === 'e' || heads[0].o === 'w' ? 1 : 0;
  const own = heads.map((h) => h.at[k]);
  const others: { id: string; v: number }[] = [];
  for (const [id, refs] of m.elementToTerminals) {
    const t = mine.has(id) ? undefined : refs.map((r) => m.terminals.get(r)).find((p) => p && !p.role);
    if (t && heads.some((h) => h.o === t.orientation && Math.abs(h.at[1 - k] - t.world[1 - k]) <= 0.5)) others.push({ id, v: t.world[k] });
  }
  const reach = (v: number, from: readonly number[]) => Math.min(...from.map((o) => Math.abs(o - v)));
  const near = Math.min(...others.map((o) => reach(o.v, own)));
  const row: Row = { k, own, slots: own, mates: [...ids] };
  if (near > NEIGHBOUR) return row;
  // On from the selection, as long as the gaps stay about the same.
  for (let more = true; more; ) {
    const next = others.filter((o) => !row.mates.includes(o.id) && reach(o.v, row.slots) <= near * 1.5);
    more = next.length > 0;
    row.slots = [...row.slots, ...next.map((o) => o.v)];
    row.mates.push(...next.map((o) => o.id));
  }
  return row;
}

/** Further apart than this, two devices at one height are not a row. */
const NEIGHBOUR = 300;

/** The spacing of a row: the gap it has most often, else the last one at the
 *  end that grows (`dir`). */
function spacingOf(slots: readonly number[], dir: 1 | -1): number | null {
  const at = [...slots].sort((a, b) => (a - b) * dir);
  const gaps = at.slice(1).map((v, i) => Math.round(Math.abs(v - at[i]))).filter((g) => g > 1);
  let best: number | null = null;
  const often = (g: number) => gaps.filter((o) => o === g).length;
  for (const g of gaps) if (best === null || often(g) >= often(best)) best = g;
  return best;
}

/**
 * Where a duplicate of `ids` goes: as one group to the end of its row, one
 * spacing on from the last, and never on or between what is there. Where
 * something else stands at that end (the next bus section) the other end is
 * taken when it is nearer. `clip` is the same part as a clipboard.
 */
export function duplicateOffset(clip: ClipboardData, d: DiagramFile, m: InternalModel, ids: readonly string[]): Pt {
  const frames = framesOf(clip.annotations);
  const boxes = [...ids.flatMap((id) => targetBox(m, id) ?? []), ...frames];
  if (!boxes.length) return [2 * STEP, 2 * STEP];
  const theirFrames = framesOf(d.annotations);
  const mineAll = [...boxes, ...textsOf(m, d, ids)];
  // A symbol on a wire looks as if it were in it.
  const symbols = [...[...m.elements.keys(), ...m.junctions.keys()].flatMap((id) => targetBox(m, id) ?? []), ...linesOf(m)];
  const bars = [...m.buses.keys()].flatMap((id) => targetBox(m, id) ?? []);
  const theirsAll = [...symbols, ...textsOf(m, d), ...wireTextsOf(m, d)];
  // The room the group takes, gaps included. Only a bus may run through it.
  const [area, areaAll] = [union(boxes)!, union(mineAll)!];
  const free = (by: Pt) => !symbols.some((t) => meet(area, t, by)) && !boxes.some((b) => bars.some((t) => meet(b, t, by))) &&
    !frames.some((b) => theirFrames.some((t) => crossesFrame(b, t, by)));
  const clear = (by: Pt) => free(by) && !theirsAll.some((t) => meet(areaAll, t, by));

  const links = (d.wires ?? []).map((w) => w.ends.map(endOwner));
  const pieces = piecesOf(links, ids);
  const row = rowOf(d, m, ids, pieces);
  if (row) {
    const { k, bus, own, slots, mates } = row;
    const along = (v: number): Pt => (k === 0 ? [v, 0] : [0, v]);
    const ends = ([1, -1] as const).flatMap((dir) => {
      const step = spacingOf(slots, dir);
      if (step === null) return [];
      const last = dir * Math.max(...slots.map((v) => v * dir));
      const first = dir * Math.min(...own.map((v) => v * dir));
      // Names that are longer than the row is wide run into each other anyway.
      const long = [...pieces, ...mates.map((id) => [id])].some((p) => {
        const all = union([...p.flatMap((id) => targetBox(m, id) ?? []), ...textsOf(m, d, p)]);
        return all && meet(all, all, along(step));
      });
      return [{ at: (n: number) => along(last - first + dir * n * step), fits: long ? free : clear }];
    });
    /** The bus can be drawn out to there. */
    const reached = (by: Pt) => {
      if (!bus) return true;
      const [lo, hi] = busSpan(m, bus, own.map((v) => v + by[k]), slots);
      return own.every((v) => v + by[k] >= lo && v + by[k] <= hi);
    };
    // Past what the bus cannot pass only when neither end has room.
    for (const onBus of [true, false]) {
      const open = new Set(ends);
      for (let n = 1; open.size && n <= 200; n++) {
        for (const e of open) {
          if (!e.fits(e.at(n))) continue;
          if (!onBus || reached(e.at(n))) return e.at(n);
          open.delete(e);
        }
      }
    }
  }
  // Nothing to go by: beside it, clear of its text.
  // A bus alone: another level.
  const down = row?.k === 1 || (clip.elements.length === 0 && ids.length > 0 && !frames.length && ids.every((id) => m.buses.get(id)?.geometry.axis === 'x'));
  const size = down ? areaAll.maxY - areaAll.minY : areaAll.maxX - areaAll.minX;
  const gap = Math.max(40, Math.ceil((size + 20) / STEP) * STEP);
  for (let n = 1; n <= 200; n++) {
    const by: Pt = down ? [0, n * gap] : [n * gap, 0];
    if (clear(by)) return by;
  }
  return [gap, 0];
}

/** How far the last tap on a bus stays from its end. */
const [MARGIN_MIN, MARGIN_MAX] = [20, 80];

/** From where to where bus `id` goes when it is drawn out for taps at `ats`
 *  along it, with the margin its ends have (`taps`: those it has). It stays as
 *  it is where something stands in its way. */
function busSpan(m: InternalModel, id: BusId, ats: readonly number[], taps: readonly number[]): [number, number] {
  const g = m.buses.get(id)!.geometry;
  const k = g.axis === 'x' ? 0 : 1;
  const [lo, hi] = [g.at[k] - g.span / 2, g.at[k] + g.span / 2];
  const last = taps.filter((v) => v >= lo && v <= hi);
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
  return [grown(Math.min(...ats), lo, -1), grown(Math.max(...ats), hi, 1)];
}

/**
 * `d` with bus `id` drawn out so that the new taps `ats` are on it. As it is
 * when it reaches far enough, or when something stands where it would grow.
 */
export function busReaching(d: DiagramFile, m: InternalModel, id: BusId, ats: readonly Pt[], taps: readonly Pt[]): DiagramFile {
  const g = m.buses.get(id)?.geometry;
  if (!g) return d;
  const k = g.axis === 'x' ? 0 : 1;
  const [lo, hi] = busSpan(m, id, ats.map((t) => t[k]), taps.map((t) => t[k]));
  if (lo === g.at[k] - g.span / 2 && hi === g.at[k] + g.span / 2) return d;
  const mid: Pt = [g.at[0], g.at[1]];
  mid[k] = (lo + hi) / 2;
  return {
    ...d,
    buses: d.buses!.map((b) =>
      b.id === id ? { ...b, layout: { ...(b.layout ?? (g.rot ? { rot: g.rot } : {})), at: mid, span: hi - lo } } : b,
    ),
  };
}
