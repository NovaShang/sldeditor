/**
 * Edits to whole circuits of a busbar: one more at its end, drawn like its
 * neighbours, and two neighbours changing places. Both return a document for
 * one `dispatch`, or null / an error when there is nothing to do.
 */

import type { InternalModel, ResolvedElement, ResolvedPlacement } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { sheetContentArea, sheetIndexAt, type DiagramFile, type Element, type LibraryEntry, type LibraryTerminal, type Orientation, type ParamValue, type Placement, type Wire } from '../model';
import { wireParams } from '../model/wire-params';
import { endOwner } from '../store/group-move';
import { newElementId, wireIdFromEnds } from '../store/id-allocator';
import { keepPlaces } from '../store/keep-places';
import { libraryById } from '../element-library';
import { annotationBBox } from './annotation-geom';
import { branchesOf, isConsumer, isFeedingBus, sameName, type Branch, type Pt } from './circuit-branches';
import { autoParamsOf } from './auto-params';
import { deviceOf, shownName } from './circuit-list';
import { continuationKey, isContinuation } from './kind-families';
import { givenParam } from './param-labels';
import { convertPower } from './power-units';
import { elementLabelBoxes, labelTextWidth, resolveLabelFontSize } from './element-labels';
import { placeWireTexts, wireTextBox } from './wire-labels';
import { phasesOf } from './supply-graph';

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
  /** Poles of the device. Absent: as the circuit beside it. */
  phases?: 1 | 3;
  /** Not as the circuit beside it either: how many phases there are is open. */
  openPoles?: boolean;
  /** Phase of a single-phase circuit, by the names of the busbar. */
  phase?: string;
  /** Ratings of the device and params of the cable that are given. */
  device?: Record<string, ParamValue>;
  cable?: Record<string, ParamValue>;
  /** Residual current protection that is given: beside a plain breaker it is a
   *  breaker that has it. Empty: it is open, and not as the one beside it. */
  rcd?: { mA?: number; type?: string; /** It has none: a plain breaker. */ none?: true; /** Nobody chose it: the usual one. */ auto?: true };
  /** What is not given of rating and cross-section is worked out, and goes on
   *  being so (`autoParams`). */
  auto?: boolean;
}

export interface PlannedCircuit {
  diagram: DiagramFile;
  /** The new device and load. */
  ids: string[];
  /** Its cable. */
  wireId: string;
  busId: string;
  /** What was asked for and has no place in the document. */
  dropped: ('powerKw' | 'lengthM')[];
  /** The device has a residual current of its own: `rcbo` where it is a breaker
   *  with one for that reason only. */
  rcd?: 'own' | 'rcbo';
  /** Its end had no room: it stands between others, before this device. */
  before?: string;
}

/** From the bus to the first pin, and between the devices, on an empty bus. */
const TAP_GAP = 30;
const CABLE_GAP = 60;
const PITCH = 80;
/** Bus left over beyond its last tap. */
const BUS_END = 20;
const LABEL_ROOM = 30;

export interface Box { x1: number; y1: number; x2: number; y2: number }

export const box = (a: Pt, b: Pt, pad = 0): Box => ({
  x1: Math.min(a[0], b[0]) - pad,
  y1: Math.min(a[1], b[1]) - pad,
  x2: Math.max(a[0], b[0]) + pad,
  y2: Math.max(a[1], b[1]) + pad,
});
export const meet = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

export function symbolBox(lib: LibraryEntry, place: ResolvedPlacement): Box {
  const [x, y, w, h] = lib.viewBox.trim().split(/[\s,]+/).map(Number);
  return box(transformPoint([x, y], place), transformPoint([x + w, y + h], place));
}

/** A bus and the directions that go with it. */
export interface Bar {
  id: string;
  /** Along it, and across: indexes into a point. */
  k: 0 | 1;
  c: 0 | 1;
  /** Where it is, across. */
  line: number;
  lo: number;
  hi: number;
}

export function barOf(m: InternalModel, id: string): Bar {
  const { at, span, axis } = m.buses.get(id)!.geometry;
  const k = axis === 'x' ? 0 : 1;
  return { id, k, c: k === 0 ? 1 : 0, line: at[k === 0 ? 1 : 0], lo: at[k] - span / 2, hi: at[k] + span / 2 };
}
export const pointOn = (bar: Bar, along: number, across: number): Pt => (bar.k === 0 ? [along, across] : [across, along]);

/** `d` with a bus drawn from `lo` to `hi`. */
export function withBusSpan(d: DiagramFile, bar: Bar, lo: number, hi: number): DiagramFile {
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
export function columnOf(m: InternalModel, bar: Bar, b: Branch): number {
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

type Spec = Pick<NewCircuit, 'busId' | 'loadKind' | 'name' | 'auto' | 'rcd'>;

interface Row {
  pos: number;
  device?: Stand;
  load?: Stand;
  whole: boolean;
}

/** The busbars that are one with it: of its name, and joined to it over
 *  off-page connectors and nothing else, on whatever sheet. Itself is the first. */
export function sameBar(d: DiagramFile, m: InternalModel, busId: string): string[] {
  const keyOf = (end: string) => {
    const e = m.elements.get(endOwner(end))?.element;
    return e && isContinuation(e.kind) ? continuationKey(e.name) : null;
  };
  const arrows = (d.wires ?? []).flatMap(({ ends: [a, b] }) => {
    const [bus, key] = m.buses.has(a) ? [a, keyOf(b)] : [b, keyOf(a)];
    return key && m.buses.has(bus) ? [{ bus, key }] : [];
  });
  const out = [busId];
  for (const id of out) {
    const keys = arrows.filter((x) => x.bus === id).map((x) => x.key);
    for (const x of arrows) if (keys.includes(x.key) && !out.includes(x.bus) && sameName(m, busId, x.bus)) out.push(x.bus);
  }
  return out;
}

/** A busbar with what hangs on it, read once: circuits added one after another
 *  are noted here instead of in a new model of the whole drawing. */
export interface CircuitBoard {
  /** The drawing so far. */
  d: DiagramFile;
  m: InternalModel;
  bar: Bar;
  busId: string;
  side: 1 | -1;
  /** On the side new ones go to, by their place. */
  row: Row[];
  /** Those a new one is drawn like: of the busbar this one goes on from, where
   *  it has none itself, or one, which does not show how far apart. */
  model: Row[];
  /** Its cables are not printed, as those there are not. */
  quiet: boolean;
  /** Protective devices on both sides, for the next number. */
  devices: Element[];
  added: Map<string, Element>;
  /** Those whose residual current was given or is the usual one: the next one does not
   *  go by them. */
  apart: Set<string>;
  obstacles?: Obstacles;
}

export function circuitBoard(diagram: DiagramFile, m: InternalModel, on?: string): CircuitBoard | { error: 'no-bus' } {
  const all = branchesOf(diagram, m);
  const busId =
    on ??
    [...all.keys()].reduce<string | undefined>(
      (best, id) => (best && m.buses.get(best)!.geometry.span >= m.buses.get(id)!.geometry.span ? best : id),
      undefined,
    );
  if (!busId || !all.has(busId) || !isFeedingBus(m, busId)) return { error: 'no-bus' };
  const bar = barOf(m, busId);
  const branches = all.get(busId)!;
  const others = sameBar(diagram, m, busId).slice(1).filter((id) => all.has(id) && barOf(m, id).k === bar.k);
  const before = branches.length > 1 ? undefined : others.find((id) => all.get(id)!.length);
  const side = sideOf(diagram, m, before ? barOf(m, before) : bar);
  const rowOf = (on: Bar): Row[] =>
    all.get(on.id)!.filter((b) => b.side === side).map((b) => {
      const consumer = b.ids.find((id) => isConsumer(m, id));
      return { pos: columnOf(m, on, b), device: standOf(m, on, b, deviceOf(m, b.ids, true)?.id), load: standOf(m, on, b, consumer), whole: consumer !== undefined };
    });
  const row = rowOf(bar);
  const near = before ? all.get(before)! : branches;
  // The numbers go on over all of it.
  const devices = [...branches, ...others.flatMap((id) => all.get(id)!)].flatMap((b) => deviceOf(m, b.ids, true) ?? []);
  return {
    d: keepPlaces(diagram, m),
    m,
    bar,
    busId,
    side,
    row,
    model: before ? rowOf(barOf(m, before)) : row,
    quiet: hidesCables(diagram, near),
    devices,
    added: new Map(),
    apart: new Set(devices.flatMap((e) => (autoParamsOf(e).includes('IDn') ? [e.id] : []))),
  };
}

/** Whether most of the cables that are entered on these circuits are not
 *  printed: those of an older file are not (`unlistedParams`). */
function hidesCables(d: DiagramFile, branches: readonly Branch[]): boolean {
  const on = new Set(branches.flatMap((b) => b.wireIds));
  const sized = (d.wires ?? []).filter((w) => on.has(w.id) && givenParam(w.params, 'size') !== undefined);
  // One that was just sized is printed as soon as it is on the drawing.
  const hidden = (w: Wire) => (w.labelParams ? !w.labelParams.includes('size') : !autoParamsOf(w).includes('size'));
  return sized.filter(hidden).length * 2 > sized.length;
}

/** Where a new circuit goes and how it stands there: nothing is made yet. */
const PLAIN_BREAKERS: ReadonlySet<string> = new Set(['breaker', 'mcb-1pn']);

function layOut(board: CircuitBoard, spec: Spec) {
  const { d, m, bar, side, row } = board;
  // The nearest neighbour that has the same parts shows how to draw them.
  const rows = row.length ? row : board.model;
  const devices = rows.flatMap((c) => c.device ?? []);
  const loads = rows.flatMap((c) => c.load ?? []);
  const plain = (s: Stand | undefined) => !!s && !board.apart.has(s.id);
  const model = rows.filter((c) => c.whole && plain(c.device)).at(-1)?.device ?? devices.filter(plain).at(-1);
  const like = model ?? devices.at(-1);
  // Two pins: one in, one out. A multi-pole symbol would need all its poles.
  const beside = model && m.library.get(model.kind)?.terminals.length === 2 ? model.kind : 'breaker';
  const rcbo = !!spec.auto && PLAIN_BREAKERS.has(beside) && (spec.rcd?.mA !== undefined || spec.rcd?.type !== undefined);
  const without = spec.rcd?.none && m.library.get(beside)?.params?.some((f) => f.name === 'IDn');
  const deviceKind = rcbo ? 'gfci-breaker' : without ? 'breaker' : beside;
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
  const least = outAcross + TAP_GAP / 2;
  const usual = loadRow !== undefined ? Math.max(loadRow, least) : outAcross + CABLE_GAP;
  const taps = row.map((c) => c.pos).sort((a, b) => a - b);
  const spaced = (row.length > 1 ? row : board.model).map((c) => c.pos).sort((a, b) => a - b);
  // A symbol taller than those beside it may reach into the title block or
  // over the edge: it stands a little nearer to its device then.
  let load = stand(loadLib, loadLike, usual, loadLike?.facing ?? toBus);
  // "30mA A" is wider than a rating.
  const leak = residual(deviceLib, spec.rcd, like?.kind === deviceKind ? (board.added.get(like.id) ?? m.elements.get(like.id)?.element) : undefined);
  const says = printed(d, leak, false);
  let room: ReturnType<typeof findRoom> = null;
  for (let across = usual; ; across = Math.max(least, across - 10)) {
    load = stand(loadLib, loadLike, across, loadLike?.facing ?? toBus);
    room = findRoom(d, m, bar, taps, (at) => {
      const [p, q] = [device.place(at), load.place(at)];
      const pin = transformPoint([load.pin.x, load.pin.y], q);
      return [
        symbolBox(device.lib, p),
        symbolBox(load.lib, q),
        box(pointOn(bar, at, bar.line + side * 2), pin, 3),
        ...namesOf(d, [
          { lib: device.lib, place: p, element: { id: 'a', kind: deviceKind, name: 'F10', params: { In: 100, tripCurve: 'C', ...(says.labelParams ? leak : {}) }, ...says } },
          { lib: load.lib, place: q, element: { id: 'b', kind: spec.loadKind, name: spec.name.trim(), params: { P: 10 } } },
        ]),
      ];
    }, board.obstacles, spaced);
    if (room || across <= least) break;
  }
  if (!room) return { error: 'no-room' as const };
  return { side, like, deviceKind, deviceLib, device, out, load, room, rcbo };
}

/** Where the names and ratings of these are going to be printed. */
function namesOf(d: DiagramFile, parts: { lib: LibraryEntry; place: ResolvedPlacement; element: Element }[]): Box[] {
  const elements = new Map(parts.map((p) => [p.element.id, { element: p.element, libraryDef: p.lib } as unknown as ResolvedElement]));
  const layout = new Map(parts.map((p) => [p.element.id, p.place]));
  return [...elementLabelBoxes({ elements, layout }, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize }).values()];
}

/**
 * A new circuit at the end of a bus: protective device, cable and load, on the
 * rows and at the pitch of the circuits beside it. Without `auto` the rating of
 * the device and the cable stay open: that is the user's to decide. On a sheet
 * it stays on the sheet, and where that has no room left nothing is planned.
 */
export function planCircuit(diagram: DiagramFile, m: InternalModel, spec: NewCircuit): PlannedCircuit | { error: 'no-bus' | 'no-room' } {
  const board = circuitBoard(diagram, m, spec.busId);
  return 'error' in board ? board : planOn(board, spec);
}

/** The same for one after another on a busbar; `settle` before the next. */
export function planOn(board: CircuitBoard, spec: NewCircuit): PlannedCircuit | { error: 'no-room' } {
  const { d, m, bar, busId } = board;
  const laid = layOut(board, spec);
  if (laid.error) return { error: laid.error };
  const { like, deviceKind, deviceLib, device, out, load, rcbo } = laid;
  const { pos, lo, hi } = laid.room;
  const next = board.row.filter((c) => c.pos > pos).sort((a, b) => a.pos - b.pos).find((c) => c.device);

  const likePoles = like && like.kind === deviceKind ? (board.added.get(like.id) ?? m.elements.get(like.id)!.element) : undefined;
  const poles =
    spec.phases === undefined || (likePoles && phasesOf(likePoles) === spec.phases && spec.device?.poles === undefined)
      ? spec.openPoles && spec.phases === undefined
        ? undefined
        : likePoles?.params?.poles
      : (spec.device?.poles ?? spec.phases);
  const deviceParams: Record<string, ParamValue> = {
    ...residual(deviceLib, spec.rcd, likePoles),
    ...spec.device,
    ...(poles !== undefined ? { poles } : {}),
    ...(spec.phase && spec.phases === 1 ? { phase: spec.phase } : {}),
  };
  const isOpen = (name: string) => !!deviceLib.params?.some((f) => f.name === name) && deviceParams[name] === undefined;
  const autoDevice = spec.auto ? [...(isOpen('In') ? ['In'] : []), ...(isOpen('tripCurve') && d.meta?.symbolStandard !== 'ansi' ? ['tripCurve'] : [])] : [];
  const label = nextLabel(d, board.devices) ?? firstLabel(d, m);
  const taken = new Set([...d.elements, ...(d.buses ?? []), ...(d.junctions ?? [])].map((e) => e.id));
  const deviceId = !label.named && !taken.has(label.text) ? label.text : newElementId(d, deviceKind);
  const usual = spec.rcd?.auto && deviceParams.IDn !== undefined ? ['IDn', 'rcdType'] : [];
  const newDevice: Element = {
    id: deviceId,
    kind: deviceKind,
    // Written out, also where it is the id: checks and lists go by the name.
    name: label.text,
    ...(Object.keys(deviceParams).length ? { params: deviceParams } : {}),
    // As a plain breaker shows them.
    ...printed(d, deviceParams, rcbo),
    ...(autoDevice.length || usual.length ? { autoParams: [...autoDevice, ...usual] } : {}),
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
  const cable: Record<string, ParamValue> = { ...spec.cable, ...(length !== undefined ? { length } : {}) };
  const cableWire: Wire = {
    ...wire(`${newDevice.id}.${out.id}`, `${newLoad.id}.${load.pin.id}`),
    ...(Object.keys(cable).length ? { params: cable } : {}),
    ...(spec.auto && cable.size === undefined ? { autoParams: ['size'] } : {}),
    // Said, and not left out: what is entered anew is printed.
    ...(board.quiet ? { labelParams: [] } : {}),
  };
  const longer = withBusSpan(d, bar, lo, hi);
  return {
    diagram: {
      ...longer,
      elements: [...longer.elements, newDevice, newLoad],
      wires: [
        ...(longer.wires ?? []),
        wire(busId, `${newDevice.id}.${device.pin.id}`),
        cableWire,
      ],
      layout: { ...longer.layout, [newDevice.id]: stored(device.place(pos)), [newLoad.id]: stored(load.place(pos)) },
    },
    ids: [newDevice.id, newLoad.id],
    wireId: cableWire.id,
    busId,
    dropped: [
      ...(kw !== undefined && !field ? ['powerKw' as const] : []),
      ...(spec.lengthM !== undefined && length === undefined ? ['lengthM' as const] : []),
    ],
    ...(spec.rcd && (!spec.rcd.auto || usual.length) ? { rcd: rcbo ? 'rcbo' as const : 'own' as const } : {}),
    ...(next ? { before: next.device!.id } : {}),
  };
}

/** The type belongs to the residual current; UL has none, so an American
 *  drawing says it only when somebody fills it in. */
function printed(d: DiagramFile, params: Record<string, ParamValue>, rcbo: boolean): { labelParams?: string[] } {
  const names = [
    ...(rcbo && params.poles !== undefined ? ['poles'] : []),
    ...(params.rcdType !== undefined && d.meta?.symbolStandard !== 'ansi' ? ['rcdType'] : []),
  ];
  return names.length ? { labelParams: names } : {};
}

/** What is given of the residual current, and the rest of it as beside it. */
function residual(lib: LibraryEntry, given: NewCircuit['rcd'], like: Element | undefined): Record<string, ParamValue> {
  if (given && given.mA === undefined && given.type === undefined) return {};
  const has = (name: string) => lib.params?.some((f) => f.name === name);
  const IDn = given?.mA ?? like?.params?.IDn;
  const rcdType = given?.type ?? like?.params?.rcdType;
  return { ...(IDn !== undefined && has('IDn') ? { IDn } : {}), ...(rcdType && has('rcdType') ? { rcdType } : {}) };
}

/** The planned circuit is on the board. */
export function settle(board: CircuitBoard, plan: PlannedCircuit): void {
  const { m, bar, side } = board;
  const { things, texts } = board.obstacles ?? obstaclesOf(board.d, m);
  const [device, load] = plan.ids.map((id) => plan.diagram.elements.find((e) => e.id === id)!);
  const [tap, cable] = plan.diagram.wires!.slice(-2);
  const place = (id: string): ResolvedPlacement => ({ rot: 0, mirror: false, ...plan.diagram.layout![id] }) as ResolvedPlacement;
  const pinOf = (end: string) => {
    const id = endOwner(end);
    const lib = m.library.get(id === device.id ? device.kind : load.kind)!;
    const pin = lib.terminals.find((t) => t.id === end.slice(id.length + 1))!;
    return { world: transformPoint([pin.x, pin.y], place(id)), facing: transformOrientation(pin.orientation, place(id)) };
  };
  const [entry, exit, supply] = [pinOf(tap.ends[1]), pinOf(cable.ends[0]), pinOf(cable.ends[1])];
  const layout = plan.diagram.buses!.find((b) => b.id === bar.id)!.layout!;
  board.bar = { ...bar, lo: layout.at[bar.k] - layout.span / 2, hi: layout.at[bar.k] + layout.span / 2 };
  const pos = entry.world[bar.k];
  const stand = (e: Element, end: string, pin: typeof entry): Stand => ({
    id: e.id,
    kind: e.kind,
    pin: end.slice(e.id.length + 1),
    across: side * (pin.world[bar.c] - bar.line),
    along: pin.world[bar.k] - pos,
    facing: pin.facing,
    place: place(e.id),
  });
  board.d = plan.diagram;
  board.row.push({ pos, device: stand(device, tap.ends[1], entry), load: stand(load, cable.ends[1], supply), whole: true });
  board.row.sort((a, b) => a.pos - b.pos);
  board.devices.push(device);
  board.added.set(device.id, device).set(load.id, load);
  if (plan.rcd) board.apart.add(device.id);
  const libs = [device, load].map((e) => ({ lib: m.library.get(e.kind)!, place: place(e.id), element: e }));
  const texted = [cable.params?.cable, cable.params?.size, cable.params?.length !== undefined ? `${cable.params.length} m` : undefined].filter(Boolean).join(' ');
  const middleOf: Pt = [(exit.world[0] + supply.world[0]) / 2, (exit.world[1] + supply.world[1]) / 2];
  const size = resolveLabelFontSize(board.d.meta?.labelFontSize);
  board.obstacles = {
    things: [
      ...things,
      ...libs.map((x) => symbolBox(x.lib, x.place)),
      box(pointOn(bar, pos, bar.line), entry.world, 1),
      box(exit.world, supply.world, 1),
    ],
    texts: [
      ...texts,
      ...namesOf(board.d, libs),
      ...(texted && !board.quiet && bar.k === 0 && board.d.meta?.labelMode !== 'off' ? [{ x1: middleOf[0] + 4, x2: middleOf[0] + 4 + labelTextWidth([texted], size), y1: middleOf[1] - size, y2: middleOf[1] + size }] : []),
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
 * the next section or a coupler is there, before the first one, then where one
 * has been taken out between two. Null where there is no room. On a sheet it
 * ends at the border, with the title block left free.
 */
export function findRoom(
  d: DiagramFile,
  m: InternalModel,
  bar: Bar,
  taps: readonly number[],
  boxesAt: (pos: number) => Box[],
  known?: Obstacles,
  /** Those that show how far apart they stand. */
  spaced: readonly number[] = taps,
): { pos: number; lo: number; hi: number } | null {
  const gaps = spaced.slice(1).map((p, i) => p - spaced[i]).filter((g) => g >= BUS_END);
  // Two circuits far apart are not a row with room for one between each.
  const pitch = gaps.length > 1 ? middle(gaps)! : Math.min(gaps[0] ?? PITCH, 2 * PITCH);
  const step = Math.max(BUS_END, Math.round(pitch / 20) * 10);
  const { things, texts } = known ?? obstaclesOf(d, m);
  const others = things.filter((o) => o.bus !== bar.id);
  const paper = paperOf(d, bar);
  // Names and ratings stand to the right of the symbols.
  const onPaper = (b: Box) => !paper || (b.x1 >= paper.x1 && b.x2 + LABEL_ROOM <= paper.x2 && b.y1 >= paper.y1 && b.y2 <= paper.y2);
  const isClear = (b: Box) => onPaper(b) && !others.some((o) => meet(b, o));
  const isFree = (boxes: Box[]) => boxes.every((b) => isClear(b) && !texts.some((o) => meet(b, o)));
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
    if (hi > bar.hi && !isClear(strip(bar.hi + 5, hi + 10))) break;
    if (isFree(boxesAt(pos))) return { pos, lo: bar.lo, hi };
  }
  for (let i = 0; i < 60 && first !== undefined; i++) {
    const pos = first - pitch - i * step;
    const lo = down(pos);
    if (lo < bar.lo && !isClear(strip(lo - 10, bar.lo - 5))) break;
    if (isFree(boxesAt(pos))) return { pos, lo, hi: bar.hi };
  }
  for (let pos = bar.hi - BUS_END; pos >= bar.lo + BUS_END; pos -= 10) {
    if (taps.every((t) => Math.abs(t - pos) >= pitch * 0.9) && isFree(boxesAt(pos))) return { pos, lo: bar.lo, hi: bar.hi };
  }
  return null;
}

/** What the sheet a busbar is on leaves for the drawing. Undefined when it is
 *  on none, or sticks out of it already: then the border ends nothing. */
export function paperOf(d: DiagramFile, bar: Bar): Box | undefined {
  const sheet = d.sheets?.[sheetIndexAt(d.sheets, pointOn(bar, (bar.lo + bar.hi) / 2, bar.line))];
  if (!sheet) return undefined;
  const { x, y, w, h } = sheetContentArea(sheet);
  const [a, b] = [pointOn(bar, bar.lo, bar.line), pointOn(bar, bar.hi, bar.line)];
  const inside = Math.min(a[0], b[0]) >= x && Math.max(a[0], b[0]) <= x + w && Math.min(a[1], b[1]) >= y && Math.max(a[1], b[1]) <= y + h;
  return inside ? { x1: x, y1: y, x2: x + w, y2: y + h } : undefined;
}

export interface Obstacles {
  things: (Box & { bus?: string })[];
  /** Names, ratings and cables, as they are printed. */
  texts: Box[];
}
const obstacles = new WeakMap<InternalModel, Obstacles>();

/** What a new circuit must not be drawn over. Frames are drawn round things
 *  and may be. */
export function obstaclesOf(d: DiagramFile, m: InternalModel): Obstacles {
  const known = obstacles.get(m);
  if (known) return known;
  const things: Obstacles['things'] = [];
  for (const [id, re] of m.elements) {
    const place = m.layout.get(id);
    if (re.libraryDef && place) things.push(symbolBox(re.libraryDef, place));
  }
  for (const id of m.buses.keys()) {
    const o = barOf(m, id);
    things.push({ ...box(pointOn(o, o.lo, o.line), pointOn(o, o.hi, o.line), 3), bus: id });
  }
  for (const { path } of m.wireRenders.values()) {
    for (let i = 1; i < path.length; i++) things.push(box(path[i - 1], path[i], 1));
  }
  for (const a of d.annotations ?? []) {
    if (a.type && a.type !== 'text' && a.type !== 'table') continue;
    const b = annotationBBox(a);
    things.push({ x1: b.minX, y1: b.minY, x2: b.maxX, y2: b.maxY });
  }
  const { labelMode, labelFontSize } = d.meta ?? {};
  const size = resolveLabelFontSize(labelFontSize);
  const texts: Box[] = [
    ...elementLabelBoxes(m, { labelMode, labelFontSize, sheets: d.sheets }).values(),
    ...(labelMode === 'off' ? [] : placeWireTexts(m.wireRenders, size).map((p) => wireTextBox(p, size, labelTextWidth))),
  ];
  const all = { things, texts };
  obstacles.set(m, all);
  return all;
}

/** Where one adds to a busbar: its end, the place the next circuit takes, and
 *  the way circuits leave it. */
export interface FeederSpot {
  id: string;
  /** End of the busbar, or a DC input of a converter. */
  from: Pt;
  at: Pt;
  out: Pt;
  /** Between two circuits, on the busbar itself: the end has no room. */
  inside?: true;
  /** No room at all: what can be done about it is asked there. */
  full?: true;
  /** Where the plus stands, where it would be on a text or outside the frame
   *  at `at`. */
  mark?: Pt;
}

/** The next place on every busbar circuits leave from: where a load would go
 *  if it were added now, so that what is pulled out comes where the hand is. A
 *  busbar without one has its spot all the same: what is in the way is said
 *  there. */
export function feederSpots(d: DiagramFile, m: InternalModel): FeederSpot[] {
  return [...branchesOf(d, m).keys()].map((id) => {
    const bar = barOf(m, id);
    const board = circuitBoard(d, m, id);
    const laid = 'error' in board ? board : layOut(board, { busId: id, loadKind: 'load', name: '' });
    const room = 'room' in laid ? laid.room : undefined;
    const pos = room ? room.pos : bar.hi;
    const inside = pos > bar.lo && pos < bar.hi;
    const side = 'side' in laid && laid.side ? laid.side : sideOf(d, m, bar);
    const mark = markOf(d, m, bar, side, room ? pos : undefined);
    return {
      id,
      from: pointOn(bar, pos <= bar.lo ? bar.lo : inside ? pos : bar.hi, bar.line),
      at: pointOn(bar, pos, bar.line),
      out: pointOn(bar, 0, side),
      ...(inside ? { inside } : {}),
      ...(room ? {} : { full: true as const }),
      ...(mark ? { mark } : {}),
    };
  });
}

/** Half the plus in units of the drawing, seen from afar and close by. */
const MARK_HALF = [20, 13] as const;

/** A place for the plus that is clear of texts and symbols and on the paper:
 *  at `pos`, or moved a little out of a text there; without one by the end of
 *  the busbar, or on it between two circuits. Undefined: at `pos` as it is. */
function markOf(d: DiagramFile, m: InternalModel, bar: Bar, side: 1 | -1, pos: number | undefined): Pt | undefined {
  const { things, texts } = obstaclesOf(d, m);
  const others = things.filter((o) => o.bus !== bar.id);
  const paper = paperOf(d, bar);
  const step = 10;
  const tries: [number, number][] =
    pos !== undefined
      ? [0, 1, 2, 3, 4].map((i) => [pos, side * i * step])
      : [
          ...[3, 4, 5].map((i): [number, number] => [bar.hi + i * step, 0]),
          ...Array.from({ length: Math.max(1, Math.floor((bar.hi - bar.lo) / step)) }, (_, i): [number, number] => [bar.hi - i * step, 0]),
          // Over the busbar, where it has a circuit at every step.
          ...Array.from({ length: Math.max(1, Math.floor((bar.hi - bar.lo) / step)) }, (_, i): [number, number] => [bar.hi - i * step, -side * 25]),
        ];
  for (const half of MARK_HALF) {
    for (const [along, across] of tries) {
      const p = pointOn(bar, along, bar.line + across);
      const b = box(p, p, half);
      if (paper && (b.x1 < paper.x1 || b.x2 > paper.x2 || b.y1 < paper.y1 || b.y2 > paper.y2)) continue;
      if (![...others, ...texts].some((o) => meet(b, o))) return along === pos && !across ? undefined : p;
    }
  }
  return pos === undefined ? pointOn(bar, bar.hi, bar.line) : undefined;
}

/** The side of a busbar most of its circuits are on. */
function sideOf(d: DiagramFile, m: InternalModel, bar: Bar): 1 | -1 {
  const branches = branchesOf(d, m).get(bar.id)!;
  return !branches.length ? emptySide(d, m, bar) : branches.filter((b) => b.side > 0).length * 2 >= branches.length ? 1 : -1;
}

const RATINGS: ReadonlySet<number> = new Set([6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125]);

/** The name of the first device of a busbar, or of one beside devices without
 *  a number: as the drawing numbers its other circuits, else F1. */
export function firstLabel(d: DiagramFile, m: InternalModel): { text: string; named: boolean } {
  const devices = [...branchesOf(d, m).values()].flat().flatMap((b) => deviceOf(m, b.ids, true) ?? []);
  const named = devices.filter((e) => e.name?.trim());
  const next = nextLabel(d, named);
  if (next) return next;
  const shown = new Set(d.elements.map((e) => shownName(e)));
  let n = 1;
  while (shown.has(`F${n}`)) n++;
  return { text: `F${n}`, named: false };
}

/** The next in "F1, F2 … F6". Undefined unless most of the devices are numbered
 *  one way. */
export function nextLabel(d: DiagramFile, devices: readonly Element[]): { text: string; named: boolean } | undefined {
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
