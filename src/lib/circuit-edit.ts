/**
 * Edits to whole circuits of a busbar: one more at its end, drawn like its
 * neighbours, and two neighbours changing places. Both return a document for
 * one `dispatch`, or null / an error when there is nothing to do.
 */

import type { InternalModel, ResolvedPlacement } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import type { DiagramFile, Element, LibraryEntry, LibraryTerminal, Orientation, Placement, Wire } from '../model';
import { wireParams } from '../model/wire-params';
import { endOwner } from '../store/group-move';
import { newElementId, wireIdFromEnds } from '../store/id-allocator';
import { keepPlaces } from '../store/keep-places';
import { libraryById } from '../element-library';
import { annotationBBox } from './annotation-geom';
import { branchesOf, isConsumer, isFeedingBus, type Branch, type Pt } from './circuit-branches';
import { deviceOf, shownName } from './circuit-list';
import { convertPower } from './power-units';

/** Loads offered for a new circuit, by library id. */
export const CIRCUIT_LOADS = ['luminaire', 'socket-outlet', 'async-motor', 'heater', 'ev-charger', 'load', 'panelboard'] as const;

const powerField = (kind: string) => libraryById[kind]?.params?.find((f) => f.name === 'P');

/** Whether a kind of load has a power rating to fill in. A panelboard has not. */
export const takesPower = (kind: string): boolean => !!powerField(kind);

export interface NewCircuit {
  /** Default: the longest bus. */
  busId?: string;
  loadKind: string;
  name: string;
  powerKw?: number;
  lengthM?: number;
}

export interface PlannedCircuit {
  diagram: DiagramFile;
  /** The new device and load. */
  ids: string[];
  busId: string;
  /** What was asked for and has no place in the document. */
  dropped: ('powerKw' | 'lengthM')[];
}

/** From the bus to the first pin, and between the devices, on an empty bus. */
const TAP_GAP = 30;
const CABLE_GAP = 60;
const PITCH = 80;
/** Bus left over beyond its last tap. */
const BUS_END = 20;

interface Box { x1: number; y1: number; x2: number; y2: number }

const box = (a: Pt, b: Pt, pad = 0): Box => ({
  x1: Math.min(a[0], b[0]) - pad,
  y1: Math.min(a[1], b[1]) - pad,
  x2: Math.max(a[0], b[0]) + pad,
  y2: Math.max(a[1], b[1]) + pad,
});
const meet = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

function symbolBox(lib: LibraryEntry, place: ResolvedPlacement): Box {
  const [x, y, w, h] = lib.viewBox.trim().split(/[\s,]+/).map(Number);
  return box(transformPoint([x, y], place), transformPoint([x + w, y + h], place));
}

/** A bus and the directions that go with it. */
interface Bar {
  id: string;
  /** Along it, and across: indexes into a point. */
  k: 0 | 1;
  c: 0 | 1;
  /** Where it is, across. */
  line: number;
  lo: number;
  hi: number;
}

function barOf(m: InternalModel, id: string): Bar {
  const { at, span, axis } = m.buses.get(id)!.geometry;
  const k = axis === 'x' ? 0 : 1;
  return { id, k, c: k === 0 ? 1 : 0, line: at[k === 0 ? 1 : 0], lo: at[k] - span / 2, hi: at[k] + span / 2 };
}
const pointOn = (bar: Bar, along: number, across: number): Pt => (bar.k === 0 ? [along, across] : [across, along]);

/** `d` with a bus drawn from `lo` to `hi`. */
function withBusSpan(d: DiagramFile, bar: Bar, lo: number, hi: number): DiagramFile {
  if (lo === bar.lo && hi === bar.hi) return d;
  return {
    ...d,
    buses: d.buses!.map((b) =>
      b.id === bar.id ? { ...b, layout: { ...b.layout!, at: pointOn(bar, (lo + hi) / 2, bar.line), span: hi - lo } } : b,
    ),
  };
}

/** How a symbol of a circuit stands: across the bus from its supply pin, and
 *  that pin's offset along the bus from the tap. */
interface Stand {
  id: string;
  kind: string;
  pin: string;
  across: number;
  along: number;
  facing: Orientation;
  place: ResolvedPlacement;
}

function standOf(m: InternalModel, bar: Bar, b: Branch, id: string | undefined): Stand | undefined {
  const place = id && m.layout.get(id);
  if (!id || !place) return undefined;
  const across = (p: readonly number[]) => b.side * (p[bar.c] - bar.line);
  const [pin] = (m.elementToTerminals.get(id) ?? [])
    .map((r) => m.terminals.get(r)!)
    .filter((t) => !t.role && m.terminalToNode.has(t.ref))
    .sort((p, q) => across(p.world) - across(q.world));
  if (!pin) return undefined;
  return {
    id,
    kind: m.elements.get(id)!.element.kind,
    pin: pin.pin,
    across: across(pin.world),
    along: pin.world[bar.k] - columnOf(m, bar, b),
    facing: pin.orientation,
    place,
  };
}

/** The line a circuit is drawn on: that of its first pin. Its tap is there too,
 *  but for a wire with a corner in it. */
function columnOf(m: InternalModel, bar: Bar, b: Branch): number {
  const id = b.ids[0];
  const pins = (m.elementToTerminals.get(id) ?? [])
    .map((r) => m.terminals.get(r)!)
    .filter((t) => !t.role && m.terminalToNode.get(t.ref) === m.terminalToNode.get(bar.id));
  return (pins[0]?.world ?? m.junctions.get(id)?.world)?.[bar.k] ?? b.pos;
}

const middle = (values: readonly number[]): number | undefined => [...values].sort((a, b) => a - b)[(values.length - 1) >> 1];

/** The supply pin of a symbol: of several in a row, the one in its middle. */
function supplyPin(lib: LibraryEntry): LibraryTerminal {
  const [x, , w] = lib.viewBox.trim().split(/[\s,]+/).map(Number);
  const first = lib.terminals[0];
  const row = lib.terminals.filter((t) => t.orientation === first.orientation && t.y === first.y);
  return row.reduce((a, b) => (Math.abs(b.x - x - w / 2) < Math.abs(a.x - x - w / 2) ? b : a));
}

const TURNS = [0, 90, 180, 270] as const;

/**
 * A new circuit at the end of a bus: protective device, cable and load, on the
 * rows and at the pitch of the circuits beside it. What the device is rated
 * for and which cable it takes stay open: that is the user's to decide.
 */
export function planCircuit(diagram: DiagramFile, m: InternalModel, spec: NewCircuit): PlannedCircuit | { error: 'no-bus' } {
  const all = branchesOf(diagram, m);
  const busId =
    spec.busId ??
    [...all.keys()].reduce<string | undefined>(
      (best, id) => (best && m.buses.get(best)!.geometry.span >= m.buses.get(id)!.geometry.span ? best : id),
      undefined,
    );
  if (!busId || !all.has(busId) || !isFeedingBus(m, busId)) return { error: 'no-bus' };
  const d = keepPlaces(diagram, m);
  const bar = barOf(m, busId);
  const branches = all.get(busId)!;
  const below = branches.filter((b) => b.side > 0).length;
  const side = branches.length ? (below * 2 >= branches.length ? 1 : -1) : emptySide(d, m, bar);
  const row = branches.filter((b) => b.side === side);

  // The nearest neighbour that has the same parts shows how to draw them.
  const devices = row.flatMap((b) => standOf(m, bar, b, deviceOf(m, b.ids, true)?.id) ?? []);
  const loads = row.flatMap((b) => standOf(m, bar, b, b.ids.find((id) => isConsumer(m, id))) ?? []);
  const whole = row.filter((b) => b.ids.some((id) => isConsumer(m, id)));
  const like = devices.filter((s) => whole.some((b) => b.ids.includes(s.id))).at(-1) ?? devices.at(-1);
  // Two pins: one in, one out. A multi-pole symbol would need all its poles.
  const deviceKind = like && m.library.get(like.kind)?.terminals.length === 2 ? like.kind : 'breaker';
  const deviceLib = m.library.get(deviceKind)!;
  const loadLib = m.library.get(spec.loadKind);
  if (!loadLib?.terminals.length) throw new Error(`planCircuit: "${spec.loadKind}" is not a load of the library`);

  const toBus: Orientation = bar.k === 0 ? (side > 0 ? 'n' : 's') : side > 0 ? 'w' : 'e';
  const stand = (lib: LibraryEntry, model: Stand | undefined, across: number, facing: Orientation) => {
    const same = model?.kind === lib.id ? model : undefined;
    const pin = lib.terminals.find((t) => t.id === same?.pin) ?? supplyPin(lib);
    const rot = same?.place.rot ?? TURNS.find((r) => transformOrientation(pin.orientation, { at: [0, 0], rot: r, mirror: false }) === facing)!;
    const turn = { at: [0, 0] as Pt, rot, mirror: same?.place.mirror ?? false, ...(same?.place.scale ? { scale: same.place.scale } : {}) };
    const off = transformPoint([pin.x, pin.y], turn);
    // Pins that face sideways are not over the tap.
    const along = facing === toBus ? 0 : (model?.along ?? 0);
    const place = (pos: number): ResolvedPlacement => {
      const p = pointOn(bar, pos + along, bar.line + side * across);
      return { ...turn, at: [p[0] - off[0], p[1] - off[1]] };
    };
    return { lib, pin, place };
  };
  const device = stand(deviceLib, like, middle(devices.map((s) => s.across)) ?? TAP_GAP, like?.facing ?? toBus);
  const out = deviceLib.terminals.find((t) => t.id !== device.pin.id)!;
  const outAcross = side * (transformPoint([out.x, out.y], device.place(0))[bar.c] - bar.line);
  const loadLike = loads.filter((s) => s.kind === spec.loadKind).at(-1) ?? loads.at(-1);
  const loadRow = middle(loads.map((s) => s.across));
  const load = stand(
    loadLib,
    loadLike,
    loadRow !== undefined ? Math.max(loadRow, outAcross + TAP_GAP / 2) : outAcross + CABLE_GAP,
    loadLike?.facing ?? toBus,
  );

  const { pos, lo, hi } = findRoom(d, m, bar, row.map((b) => columnOf(m, bar, b)).sort((a, b) => a - b), (at) => {
    const [p, q] = [device.place(at), load.place(at)];
    const pin = transformPoint([load.pin.x, load.pin.y], q);
    return [symbolBox(device.lib, p), symbolBox(load.lib, q), box(pointOn(bar, at, bar.line + side * 2), pin, 3)];
  });

  const poles = like?.kind === deviceKind ? m.elements.get(like.id)!.element.params?.poles : undefined;
  const label = nextLabel(d, branches.flatMap((b) => deviceOf(m, b.ids, true) ?? []));
  const taken = new Set([...d.elements, ...(d.buses ?? []), ...(d.junctions ?? [])].map((e) => e.id));
  const deviceId = label && !label.named && !taken.has(label.text) ? label.text : newElementId(d, deviceKind);
  const newDevice: Element = {
    id: deviceId,
    kind: deviceKind,
    ...(label && label.text !== deviceId ? { name: label.text } : {}),
    ...(poles !== undefined ? { params: { poles } } : {}),
  };
  const field = powerField(spec.loadKind);
  const kw = spec.powerKw;
  const name = spec.name.trim();
  const newLoad: Element = {
    id: newElementId({ ...d, elements: [...d.elements, newDevice] }, spec.loadKind),
    kind: spec.loadKind,
    ...(name ? { name } : {}),
    ...(field && kw !== undefined ? { params: { P: convertPower(kw, 'kW', field.unit ?? 'kW') } } : {}),
  };
  const length = spec.lengthM !== undefined && wireParams(d.meta?.symbolStandard).some((f) => f.name === 'length') ? spec.lengthM : undefined;
  const wire = (a: string, b: string): Wire => ({ id: wireIdFromEnds(a, b), ends: [a, b] });
  const next = withBusSpan(d, bar, lo, hi);
  return {
    diagram: {
      ...next,
      elements: [...next.elements, newDevice, newLoad],
      wires: [
        ...(next.wires ?? []),
        wire(busId, `${newDevice.id}.${device.pin.id}`),
        { ...wire(`${newDevice.id}.${out.id}`, `${newLoad.id}.${load.pin.id}`), ...(length !== undefined ? { params: { length } } : {}) },
      ],
      layout: { ...next.layout, [newDevice.id]: stored(device.place(pos)), [newLoad.id]: stored(load.place(pos)) },
    },
    ids: [newDevice.id, newLoad.id],
    busId,
    dropped: [
      ...(kw !== undefined && !field ? ['powerKw' as const] : []),
      ...(spec.lengthM !== undefined && length === undefined ? ['lengthM' as const] : []),
    ],
  };
}

const stored = ({ at, rot, mirror, scale }: ResolvedPlacement): Placement => ({
  at,
  ...(rot ? { rot } : {}),
  ...(mirror ? { mirror } : {}),
  ...(scale && scale !== 1 ? { scale } : {}),
});

/** Below or to the right, unless that is where the supply comes from. */
function emptySide(d: DiagramFile, m: InternalModel, bar: Bar): 1 | -1 {
  const sides = (d.wires ?? []).flatMap((w) => {
    const i = w.ends.indexOf(bar.id);
    const pin = i < 0 ? undefined : m.terminals.get(w.ends[1 - i] as never);
    return pin ? [Math.sign(pin.world[bar.c] - bar.line)] : [];
  });
  return sides.includes(1) && !sides.includes(-1) ? -1 : 1;
}

/**
 * Where on the bus there is room, and how far the bus has to reach for it:
 * beyond the last circuit, a step at a time. Where the bus cannot grow, for
 * the next section or a coupler is there, before the first one, then between.
 */
function findRoom(
  d: DiagramFile,
  m: InternalModel,
  bar: Bar,
  taps: readonly number[],
  boxesAt: (pos: number) => Box[],
): { pos: number; lo: number; hi: number } {
  const gaps = taps.slice(1).map((p, i) => p - taps[i]).filter((g) => g >= BUS_END);
  // Two circuits far apart are not a row with room for one between each.
  const pitch = gaps.length > 1 ? middle(gaps)! : Math.min(gaps[0] ?? PITCH, 2 * PITCH);
  const step = Math.max(BUS_END, Math.round(pitch / 20) * 10);
  const obstacles = obstaclesOf(d, m, bar);
  const isFree = (boxes: Box[]) => !boxes.some((b) => obstacles.some((o) => meet(b, o)));
  const [first, last] = taps.length ? [taps[0], taps[taps.length - 1]] : [undefined, undefined];
  // As much bus beyond the new tap as beyond the last one now.
  const margin = (left: number) => Math.min(Math.max(left, BUS_END), Math.max(BUS_END, pitch / 2));
  const up = (pos: number) => Math.max(bar.hi, pos + margin(last === undefined ? 0 : bar.hi - last));
  const down = (pos: number) => Math.min(bar.lo, pos - margin(first === undefined ? 0 : first - bar.lo));
  const strip = (a: number, b: number) => box(pointOn(bar, a, bar.line), pointOn(bar, b, bar.line), 3);

  const start = last === undefined ? Math.min(bar.lo + Math.max(BUS_END, pitch / 2), (bar.lo + bar.hi) / 2) : last + pitch;
  for (let i = 0; i < 60; i++) {
    const pos = start + i * step;
    const hi = up(pos);
    if (hi > bar.hi && !isFree([strip(bar.hi + 5, hi + 10)])) break;
    if (isFree(boxesAt(pos))) return { pos, lo: bar.lo, hi };
  }
  for (let i = 0; i < 60 && first !== undefined; i++) {
    const pos = first - pitch - i * step;
    const lo = down(pos);
    if (lo < bar.lo && !isFree([strip(lo - 10, bar.lo - 5)])) break;
    if (isFree(boxesAt(pos))) return { pos, lo, hi: bar.hi };
  }
  for (let pos = bar.hi - BUS_END; pos >= bar.lo + BUS_END; pos -= 10) {
    if (taps.every((t) => Math.abs(t - pos) >= pitch / 2) && isFree(boxesAt(pos))) return { pos, lo: bar.lo, hi: bar.hi };
  }
  return { pos: start, lo: bar.lo, hi: up(start) };
}

/** What a new circuit must not be drawn over. Frames are drawn round things
 *  and may be. */
function obstaclesOf(d: DiagramFile, m: InternalModel, bar: Bar): Box[] {
  const out: Box[] = [];
  for (const [id, re] of m.elements) {
    const place = m.layout.get(id);
    if (re.libraryDef && place) out.push(symbolBox(re.libraryDef, place));
  }
  for (const id of m.buses.keys()) {
    if (id === bar.id) continue;
    const o = barOf(m, id);
    out.push(box(pointOn(o, o.lo, o.line), pointOn(o, o.hi, o.line), 3));
  }
  for (const { path } of m.wireRenders.values()) {
    for (let i = 1; i < path.length; i++) out.push(box(path[i - 1], path[i], 1));
  }
  for (const a of d.annotations ?? []) {
    if (a.type && a.type !== 'text' && a.type !== 'table') continue;
    const b = annotationBBox(a);
    out.push({ x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.maxY });
  }
  return out;
}

const RATINGS: ReadonlySet<number> = new Set([6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125]);

/** The next in "F1, F2 … F6". Undefined unless most of the devices are numbered
 *  one way. */
function nextLabel(d: DiagramFile, devices: readonly Element[]): { text: string; named: boolean } | undefined {
  // "QF4", "Q1.4", "Feeder 4", "QF4 – pumps"
  const read = (e: Element) => /^(.*?)(\d+)$/.exec(shownName(e)) ?? /^([^\s\d]\S*?)(\d+)(?=\s)/.exec(shownName(e));
  const groups = new Map<string, RegExpExecArray[]>();
  for (const e of devices) {
    const r = read(e);
    if (r) groups.set(r[1], [...(groups.get(r[1]) ?? []), r]);
  }
  const [best] = [...groups].sort((a, b) => b[1].length - a[1].length);
  if (!best || best[1].length * 2 <= devices.length) return undefined;
  const [prefix, found] = best;
  const numbers = found.map((r) => Number(r[2]));
  // The same number twice, or "C10, C16, C20": ratings.
  if (new Set(numbers).size < numbers.length || (/^[BCDKZ]$/.test(prefix) && numbers.every((n) => RATINGS.has(n)))) return undefined;
  const digits = found.some((r) => r[2].startsWith('0')) ? found[0][2].length : 0;
  const shown = new Set(d.elements.flatMap((e) => [shownName(e), shownName(e).split(' ')[0]]));
  let n = Math.max(...numbers) + 1;
  const text = () => prefix + String(n).padStart(digits, '0');
  while (shown.has(text())) n++;
  return { text: text(), named: devices.some((e) => !!e.name?.trim()) };
}

/**
 * The circuit `elementId` is part of and its neighbour on the same side of the
 * bus change places: 1 towards the right or the bottom, -1 the other way.
 * Notes that stand beside a circuit go with it; a sub-board stays where it is
 * and its feeder is wired to it as before. Null when there is no neighbour, or
 * when the circuit hangs on two buses.
 */
export function moveCircuit(diagram: DiagramFile, m: InternalModel, elementId: string, dir: -1 | 1): DiagramFile | null {
  const branches = [...branchesOf(diagram, m).values()].flat();
  const own = branches.find((b) => b.ids.includes(elementId));
  if (!own) return null;
  const row = branches.filter((b) => b.busId === own.busId && b.side === own.side);
  const other = row[row.indexOf(own) + dir];
  if (!other || own.shared || other.shared) return null;
  const [a, b] = dir > 0 ? [own, other] : [other, own];
  const d = keepPlaces(diagram, m);
  const bar = barOf(m, own.busId);
  const [da, db] = shifts(m, bar, a, b, row.filter((x) => x !== a && x !== b));
  const notes = notesOf(d, m, bar, row);
  let next = shifted(d, m, bar, [
    [a, da, notes.get(a)],
    [b, db, notes.get(b)],
  ]);
  next = withBusSpan(next, bar, Math.min(bar.lo, b.pos + db - BUS_END / 2), Math.max(bar.hi, a.pos + da + BUS_END / 2));
  return next;
}

/** How far a circuit reaches along the bus. */
function extent(m: InternalModel, bar: Bar, b: Branch): [number, number] {
  const at = [b.pos];
  for (const id of b.here) {
    const joint = m.junctions.get(id);
    if (joint) at.push(joint.world[bar.k]);
    const [lib, place] = [m.elements.get(id)?.libraryDef, m.layout.get(id)];
    if (!lib || !place) continue;
    const r = symbolBox(lib, place);
    at.push(...(bar.k === 0 ? [r.x1, r.x2] : [r.y1, r.y2]));
  }
  return [Math.min(...at), Math.max(...at)];
}

/** Moves for `a` and `b`, `a` being the first along the bus. They swap
 *  columns, which keeps the pitch; where one is too wide for the other's place, they
 *  share the room the two have now. */
function shifts(m: InternalModel, bar: Bar, a: Branch, b: Branch, others: readonly Branch[]): [number, number] {
  const by = columnOf(m, bar, b) - columnOf(m, bar, a);
  const [ea, eb] = [extent(m, bar, a), extent(m, bar, b)];
  const hits = (p: readonly number[], q: readonly number[]) => p[0] < q[1] && q[0] < p[1];
  const move = (p: readonly number[], v: number) => [p[0] + v, p[1] + v];
  if (hits(ea, eb)) return [by, -by];
  const rest = others.map((o) => extent(m, bar, o)).filter((o) => !hits(o, ea) && !hits(o, eb));
  const [na, nb] = [move(ea, by), move(eb, -by)];
  if (!hits(na, nb) && !rest.some((o) => hits(o, na) || hits(o, nb))) return [by, -by];
  const [toRight, toLeft] = [eb[1] - ea[1], ea[0] - eb[0]];
  // On the grid when the gap between the two leaves room for it.
  return eb[0] - ea[1] >= 20 ? [Math.floor(toRight / 10) * 10, Math.ceil(toLeft / 10) * 10] : [toRight, toLeft];
}

interface Notes { annotations: Set<string>; elements: Set<string> }

/** Texts, small frames and unwired symbols beside each circuit: those over its
 *  tap and no other, else those in its column. */
function notesOf(d: DiagramFile, m: InternalModel, bar: Bar, row: readonly Branch[]): Map<Branch, Notes> {
  const out = new Map<Branch, Notes>(row.map((b) => [b, { annotations: new Set(), elements: new Set() }]));
  const side = row[0].side;
  const reach = row.map((b) => {
    const far = [...b.here].flatMap((id) => {
      const [lib, place] = [m.elements.get(id)?.libraryDef, m.layout.get(id)];
      if (!lib || !place) return [];
      const r = symbolBox(lib, place);
      return bar.c === 1 ? [side * (r.y1 - bar.line), side * (r.y2 - bar.line)] : [side * (r.x1 - bar.line), side * (r.x2 - bar.line)];
    });
    return Math.max(0, ...far) + 40;
  });
  const column = row.map((b, i): [number, number] => {
    const [p, n] = [row[i - 1]?.pos, row[i + 1]?.pos];
    const half = Math.min(p === undefined ? Infinity : b.pos - p, n === undefined ? Infinity : n - b.pos) / 2;
    return [p === undefined ? b.pos - half : (p + b.pos) / 2, n === undefined ? b.pos + half : (n + b.pos) / 2];
  });
  const ownerOf = (r: Box): Branch | undefined => {
    const [lo, hi, c1, c2] = bar.k === 0 ? [r.x1, r.x2, r.y1, r.y2] : [r.y1, r.y2, r.x1, r.x2];
    const across = side * ((c1 + c2) / 2 - bar.line);
    const over = row.filter((b) => b.pos >= lo && b.pos <= hi);
    if (over.length > 1) return undefined;
    // A text beside a symbol starts there, however long it is.
    const at = lo + Math.min((hi - lo) / 2, 15);
    const i = over.length ? row.indexOf(over[0]) : column.findIndex(([p, q]) => at >= p && at < q);
    return i >= 0 && across > 0 && across <= reach[i] ? row[i] : undefined;
  };
  for (const a of d.annotations ?? []) {
    const b = annotationBBox(a);
    const owner = ownerOf({ x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.maxY });
    if (owner) out.get(owner)!.annotations.add(a.id);
  }
  for (const [id, re] of m.elements) {
    const place = m.layout.get(id);
    if (!re.libraryDef || !place || (m.elementToTerminals.get(id) ?? []).some((r) => m.terminalToNode.has(r))) continue;
    const owner = ownerOf(symbolBox(re.libraryDef, place));
    if (owner) out.get(owner)!.elements.add(id);
  }
  return out;
}

/** `d` (every place written down) with circuits moved along their bus. */
function shifted(d: DiagramFile, m: InternalModel, bar: Bar, moves: readonly [Branch, number, Notes | undefined][]): DiagramFile {
  const by = new Map<string, number>();
  const notes = new Map<string, number>();
  for (const [b, v, more] of moves) {
    for (const id of [...b.here, ...(more?.elements ?? [])]) by.set(id, v);
    for (const id of more?.annotations ?? []) notes.set(id, v);
  }
  const move = (p: readonly [number, number], v: number): Pt => (bar.k === 0 ? [p[0] + v, p[1]] : [p[0], p[1] + v]);
  const layout = { ...d.layout };
  for (const [id, v] of by) if (layout[id]) layout[id] = { ...layout[id], at: move(layout[id].at, v) };
  const wires = d.wires?.map((w): Wire => {
    const owners = w.ends.map(endOwner);
    const v = by.get(owners[0]) ?? by.get(owners[1]);
    if (!w.path || v === undefined) return w;
    const path = w.path.map((p) => move(p, v));
    // A route drawn by hand goes along when its other end does, or slides on
    // its bus. Otherwise it would lead to where the circuit was.
    const follows = w.ends.every((end, i) => {
      if (by.get(owners[i]) === v) return true;
      if (!m.buses.has(end)) return false;
      const o = barOf(m, end);
      const at = path[i === 0 ? 0 : path.length - 1][o.k];
      return end === bar.id || (o.k === bar.k && at >= o.lo && at <= o.hi);
    });
    if (follows) return { ...w, path };
    const { path: _path, cablePlace: _place, ...rest } = w;
    return rest;
  });
  return {
    ...d,
    layout,
    ...(d.junctions
      ? { junctions: d.junctions.map((j) => (by.has(j.id) && j.layout ? { ...j, layout: { at: move(j.layout.at, by.get(j.id)!) } } : j)) }
      : {}),
    ...(wires ? { wires } : {}),
    ...(d.annotations ? { annotations: d.annotations.map((a) => (notes.has(a.id) ? { ...a, at: move(a.at, notes.get(a.id)!) } : a)) } : {}),
  };
}
