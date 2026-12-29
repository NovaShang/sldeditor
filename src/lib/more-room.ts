/**
 * A busbar has no room for what is to be added: a larger paper for its sheet,
 * or a new sheet on which the busbar goes on, joined to it by a pair of
 * off-page connectors, so that supply and loads are counted across the two.
 * What was asked for is added in the same step. All pure.
 */

import { compile } from '../compiler';
import type { InternalModel, ResolvedPlacement } from '../compiler/internal-model';
import { transformPoint } from '../compiler/transforms';
import { libraryById } from '../element-library';
import { SHEET_GAP_MM, UNITS_PER_MM, clampSheetScale, largerPapers, nextSheetId, sheetContentArea, sheetIndexAt, sheetRect, type PaperId, type Sheet } from '../model/sheet';
import type { Bus, DiagramFile, Element, Wire } from '../model';
import { newBusId, newElementId, wireIdFromEnds } from '../store/id-allocator';
import { keepPlaces } from '../store/keep-places';
import { withNewSheet, withSheetMoved } from '../store/store';
import { addCircuits, type AddedCircuit, type AddedCircuits, type CircuitRow, type NotAdded } from './add-circuits';
import { branchesOf } from './circuit-branches';
import { barOf, box, meet, obstaclesOf, paperOf, pointOn, sameBar, symbolBox, type Bar, type Box } from './circuit-edit';
import { shownName } from './circuit-list';
import { continuationKey, isContinuation } from './kind-families';

/** The two ways out: the next paper size, or another sheet. */
export type RoomWay = 'larger' | 'sheet';

/** The drawing with room made and everything on it. */
export interface MadeRoom<T> {
  way: RoomWay;
  done: T & { diagram: DiagramFile };
  /** The paper it is on now. `next`: one size up. */
  paper?: { id: PaperId; next: boolean };
  /** Pages, from 1, that the busbar goes on on. `made`: they are new. */
  pages?: { numbers: number[]; made: boolean };
}

/** Adds to a busbar of a drawing, as far as there is room. */
type Put<T> = (d: DiagramFile, m: InternalModel, busId: string) => (T & { diagram: DiagramFile }) | { error: NotAdded };

const sheetOfBar = (d: DiagramFile, m: InternalModel, busId: string): number => {
  const bar = barOf(m, busId);
  return sheetIndexAt(d.sheets, pointOn(bar, (bar.lo + bar.hi) / 2, bar.line));
};

/** Its sheet on larger and larger paper, until all of it fits. The drawing
 *  stays where it is; the sheets beside and below make way. */
export function onLargerPaper<T>(d: DiagramFile, m: InternalModel, busId: string, put: Put<T>): MadeRoom<T> | null {
  if (!m.buses.has(busId)) return null;
  const sheet = d.sheets?.[sheetOfBar(d, m, busId)];
  if (!sheet) return null;
  for (const [i, paper] of largerPapers(sheet.paper).slice(1).entries()) {
    const made = withPaper(d, m, sheet, paper);
    const done = put(made, compile(made), busId);
    if (!('error' in done)) return { way: 'larger', done, paper: { id: paper, next: i === 0 } };
    if (done.error !== 'no-room') return null;
  }
  return null;
}

function withPaper(d: DiagramFile, m: InternalModel, sheet: Sheet, paper: PaperId): DiagramFile {
  const [was, now] = [sheetRect(sheet), sheetRect({ ...sheet, paper })];
  let next = keepPlaces(d, m);
  for (const other of d.sheets ?? []) {
    if (other.id === sheet.id) continue;
    const r = sheetRect(other);
    const by: [number, number] = [r.x >= was.x + was.w - 1 ? Math.ceil(now.w - was.w) : 0, r.y >= was.y + was.h - 1 ? Math.ceil(now.h - was.h) : 0];
    // What stands on it is found by where it was in `d`.
    if (by[0] || by[1]) next = withSheetMoved(next, m, other.id, by);
  }
  return { ...next, sheets: next.sheets!.map((s) => (s.id === sheet.id ? { ...s, paper } : s)) };
}

/** Beyond the end of a busbar, and what a connector needs beside it. */
const STUB = 20;
const LEAD = 60;
/** The busbar that goes on is this long before anything is on it. */
const FIRST_SPAN = 80;

/** `d` with a new sheet after the last and a busbar on it that goes on from
 *  `busId`. Null on a drawing without sheets. */
export function withBarOnNewSheet(d: DiagramFile, m: InternalModel, busId: string): { diagram: DiagramFile; busId: string; page: number } | null {
  const from = d.sheets?.[sheetOfBar(d, m, busId)];
  const last = d.sheets?.at(-1);
  if (!from || !last) return null;
  const right = sheetRect(last);
  const scale = clampSheetScale(from.scale);
  const sheet: Sheet = {
    id: nextSheetId(d.sheets),
    paper: from.paper,
    orientation: from.orientation,
    at: [Math.round(right.x + right.w + SHEET_GAP_MM * UNITS_PER_MM * scale), Math.round(right.y)],
    ...(scale !== 1 ? { scale } : {}),
  };
  let next = withNewSheet(keepPlaces(d, m), sheet);

  const bar = barOf(m, busId);
  const { bus } = m.buses.get(busId)!;
  // At the height it has on its own sheet.
  const [here, there] = [sheetContentArea(from), sheetContentArea(sheet)];
  const grid = (v: number) => Math.round(v / 10) * 10;
  const line = grid(bar.k === 0 ? there.y + bar.line - here.y : there.x + bar.line - here.x);
  const lo = grid((bar.k === 0 ? there.x : there.y) + LEAD);
  const { id: _id, layout: _layout, ...kept } = bus as Bus;
  const id = newBusId(next);
  const goesOn: Bar = { ...bar, id, line, lo, hi: lo + FIRST_SPAN };
  const layout = { ...bus.layout, at: pointOn(goesOn, (goesOn.lo + goesOn.hi) / 2, line), span: FIRST_SPAN };
  next = { ...next, buses: [...(next.buses ?? []), { ...kept, id, layout }] };

  const name = linkName(d, shownName(bus));
  const out = { id: newElementId(next, 'continuation-out'), kind: 'continuation-out', name };
  next = { ...next, elements: [...next.elements, out] };
  const into = { id: newElementId(next, 'continuation-in'), kind: 'continuation-in', name };
  const pin = libraryById['continuation-in'].terminals[0];
  // Before the busbar, in line with it.
  const start = pointOn(goesOn, lo - STUB, line);
  const turned: ResolvedPlacement = { at: [0, 0], rot: bar.k === 0 ? 0 : 90, mirror: false };
  const off = transformPoint([pin.x, pin.y], turned);
  const wire = (a: string, b: string): Wire => ({ id: wireIdFromEnds(a, b), ends: [a, b] });
  const place = outPlace(d, m, bar);
  return {
    busId: id,
    page: next.sheets!.length,
    diagram: {
      ...next,
      elements: [...next.elements, into],
      wires: [...(next.wires ?? []), wire(busId, `${out.id}.${libraryById['continuation-out'].terminals[0].id}`), wire(`${into.id}.${pin.id}`, id)],
      layout: {
        ...next.layout,
        [out.id]: { at: place.at, ...(place.rot ? { rot: place.rot } : {}) },
        [into.id]: { at: [start[0] - off[0], start[1] - off[1]], ...(turned.rot ? { rot: turned.rot } : {}) },
      },
    },
  };
}

/** What the pair is called: like the busbar where that is short, else a
 *  letter. Two of one name would be one conductor with these. */
function linkName(d: DiagramFile, bar: string): string {
  const taken = new Set(d.elements.flatMap((e: Element) => (isContinuation(e.kind) ? (continuationKey(e.name) ?? []) : [])));
  const free = (s: string) => !taken.has(continuationKey(s)!);
  if (bar.trim() && [...bar].length <= 10 && free(bar)) return bar;
  for (let n = 0; ; n++) {
    const name = String.fromCharCode(65 + (n % 26)) + (n < 26 ? '' : Math.floor(n / 26));
    if (free(name)) return name;
  }
}

/** Where the connector stands on the full sheet: in line behind the end of the
 *  busbar, else over it or under it where there is room, from the end on. */
function outPlace(d: DiagramFile, m: InternalModel, bar: Bar): ResolvedPlacement {
  const lib = libraryById['continuation-out'];
  const pin = lib.terminals[0];
  const at = (rot: 0 | 90 | 180 | 270, along: number, across: number): ResolvedPlacement => {
    const off = transformPoint([pin.x, pin.y], { at: [0, 0], rot, mirror: false });
    const p = pointOn(bar, along, bar.line + across);
    return { at: [p[0] - off[0], p[1] - off[1]], rot, mirror: false };
  };
  const { things, texts } = obstaclesOf(d, m);
  const others = things.filter((o) => o.bus !== bar.id);
  const paper = paperOf(d, bar);
  const fits = (p: ResolvedPlacement, from: [number, number], strict: boolean) => {
    const s = symbolBox(lib, p);
    // With its name and the page beside it.
    const all: Box[] = [strict ? { x1: s.x1 - 12, x2: s.x2 + 32, y1: s.y1 - 22, y2: s.y2 + 4 } : s, box(from, transformPoint([pin.x, pin.y], p), 1)];
    return all.every((b) => (!paper || (b.x1 >= paper.x1 && b.x2 <= paper.x2 && b.y1 >= paper.y1 && b.y2 <= paper.y2)) && ![...others, ...texts].some((o) => meet(b, o)));
  };
  const [ahead, before, after] = bar.k === 0 ? ([0, 270, 90] as const) : ([90, 180, 0] as const);
  for (const strict of [true, false]) {
    const inLine = at(ahead, bar.hi + STUB, 0);
    if (fits(inLine, pointOn(bar, bar.hi + 4, bar.line), strict)) return inLine;
    for (let along = bar.hi - 10; along >= bar.lo + 10; along -= 10) {
      for (const [rot, way] of [[before, -1], [after, 1]] as const) {
        const p = at(rot, along, way * 1.5 * STUB);
        if (fits(p, pointOn(bar, along, bar.line + way * 4), strict)) return p;
      }
    }
  }
  return at(before, bar.hi - 10, -1.5 * STUB);
}

/** The circuits of `rows`: as many as fit where they are to go, the others on
 *  the sheets the busbar goes on on, and on new ones after that. */
export function onNextSheets(d: DiagramFile, m: InternalModel, busId: string, rows: readonly CircuitRow[], opts: Parameters<typeof addCircuits>[4] = {}): MadeRoom<AddedCircuits> | null {
  if (!m.buses.has(busId) || sheetOfBar(d, m, busId) < 0) return null;
  const added: AddedCircuit[] = [];
  const pages: number[] = [];
  let [now, model, bus, made] = [d, m, busId, false];
  let left = rows.map((_, i) => i);
  const seen = new Set<string>();
  // A sheet none of them fits on ends it.
  for (let empty = false; ; ) {
    seen.add(bus);
    const { finish } = opts;
    const own = left;
    const plan = addCircuits(now, model, bus, own.map((i) => rows[i]), {
      ...opts,
      untilFull: true,
      ...(finish ? { finish: (x: DiagramFile, a: readonly AddedCircuit[]) => finish(x, a.map((c) => ({ ...c, row: own[c.row] }))) } : {}),
    });
    if (plan.failed.some((f) => f.why !== 'no-room') || (empty && !plan.added.length)) return null;
    if (plan.added.length) {
      added.push(...plan.added.map((a) => ({ ...a, row: own[a.row] })));
      if (bus !== busId) pages.push(sheetOfBar(plan.diagram, model, bus) + 1);
      now = plan.diagram;
      model = compile(now);
    }
    left = plan.failed.map((f) => own[f.row]);
    if (!left.length) break;
    const on = sameBar(now, model, bus).find((id) => !seen.has(id) && branchesOf(now, model).has(id));
    if (on) {
      bus = on;
      continue;
    }
    const next = withBarOnNewSheet(now, model, bus);
    if (!next) return null;
    ({ diagram: now, busId: bus } = next);
    model = compile(now);
    made = empty = true;
  }
  return { way: 'sheet', done: { diagram: now, added, failed: [] }, pages: { numbers: pages, made } };
}
