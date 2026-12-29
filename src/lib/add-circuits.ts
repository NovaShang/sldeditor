/**
 * Circuits added to a board from data: one that was picked or typed, or the
 * rows of a table. Each is placed, numbered, wired and sized as the ones before
 * it leave room and phases; one document comes out, for one `dispatch`.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile, Element, ParamValue } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { resizeAuto } from './auto-size';
import { isFeedingBus } from './circuit-branches';
import { circuitBoard, planOn, sameBar, settle } from './circuit-edit';
import { ampsOf } from './load-calc';
import type { LoadText } from './load-text';
import { lineLoad, lineOf, phaseNames, phaseOf, type LineLoad } from './phases';
import { drawnKva, phasesOf, supplyIndex, voltsFor, type SupplyIndex } from './supply-graph';
import { mainSwitchOf } from './supply';
import { coveredAbove, usualResidual } from './residual';

/** What is known of a new circuit. Whatever is left out is worked out where the
 *  tables can, and stays open where they cannot. */
export interface CircuitRow {
  /** Library id of the load, one of `CIRCUIT_LOADS`. Absent: a load in general. */
  kind?: string;
  /** Of the load, as it is to stand on the drawing. */
  name?: string;
  kw?: number;
  /** A motor given in horsepower. */
  hp?: number;
  metres?: number;
  phases?: 1 | 3;
  /** "L2", or as the busbar names it. Absent: the least loaded, where the
   *  phases of the others are known. */
  phase?: string;
  /** 2: between two lines, or line and neutral both switched. 4: the neutral
   *  as well. Otherwise as many as phases. */
  poles?: number;
  /** Nobody knows the phases: nothing is taken for them. */
  openPhases?: true;
  /** Entered by hand; these are not worked out. */
  breaker?: number;
  tripCurve?: string;
  size?: string;
  cableType?: string;
  /** Residual current protection. Beside plain breakers the circuit gets one
   *  that has it. Empty: it is open. Absent: as the circuit beside it. */
  rcd?: { mA?: number; type?: string; /** By the list it has none. */ none?: true };
}

export interface AddedCircuit {
  /** Index in `rows`. */
  row: number;
  deviceId: string;
  loadId: string;
  wireId: string;
  phases?: 1 | 3;
  phase?: string;
  /** Its breaker has a residual current because the row gives one; those beside
   *  it have none. */
  rcbo?: true;
  /** The end of the busbar had no room: it stands before this device. */
  before?: string;
  /** It got the usual residual current of sockets or chargers (`residual.ts`). */
  usual?: { mA: number; type: string };
}

export type NotAdded =
  /** There is no busbar circuits could leave from. */
  | 'no-bus'
  /** The sheet, or the busbar between its neighbours, has no place left. */
  | 'no-room'
  | 'circuit-diagram';

export interface AddedCircuits {
  diagram: DiagramFile;
  added: AddedCircuit[];
  /** Rows that are not on the drawing. Never left out silently. */
  failed: { row: number; why: NotAdded }[];
}

/** The kind of supply a busbar has. */
export interface BoardSupply {
  kv?: number;
  phases?: 1 | 3;
  /** Above 1 kV nothing is sized. */
  high: boolean;
  /** Solar strings and batteries: the tables are for alternating current. */
  dc: boolean;
}

const DC_KINDS = new Set(['pv', 'dc-combiner', 'dc-disconnector', 'mppt', 'battery', 'dc-motor']);

export function boardSupply(ix: SupplyIndex, busId: string): BoardSupply {
  const { m, d } = ix;
  const bus = m.buses.get(busId)?.bus;
  const kv = ix.kvAt(busId);
  // Wired to it directly, or the DC pin of a converter is.
  const dcPin = (ix.edges.get(busId) ?? []).some((e) => {
    const [id, pin] = e.to.split('.');
    return pin === 't_dc' || pin === 't_pv' || pin === 't_bat' || DC_KINDS.has(m.elements.get(id)?.element.kind ?? '');
  });
  const dc = dcPin || /(?<!\p{L})dc(?!\p{L})|直流/iu.test(bus?.name ?? '');
  const main = mainSwitchOf(d, m, busId);
  const given = phasesOf(main ? m.elements.get(main)?.element : undefined);
  // 230 V is one phase of a 400 V system; 208 V never is.
  const phases = given ?? (!kv ? undefined : kv >= 0.3 || Math.abs(kv - 0.208) < 0.001 ? 3 : 1);
  return { ...(kv ? { kv } : {}), ...(phases ? { phases } : {}), high: (kv ?? 0) > 1, dc };
}

/** Largest single-phase load that is usual on a three-phase board: 20 A. */
const ONE_PHASE_KW = 4.6;
/** A charger or a string of sockets may take 32 A of one phase. */
const ONE_PHASE_KW_32 = 7.4;

/** One or three phases for a load, and the poles that go with it. Undefined
 *  where the row does not give enough to tell: it is not guessed. */
export function phasesForLoad(row: CircuitRow, supply: BoardSupply, ansi: boolean): { phases: 1 | 3; poles: number } | undefined {
  const one = (): { phases: 1; poles: number } => {
    // 120 V up to a 20 A circuit, then between two lines. On 480 V one line is
    // 277 V, for lighting.
    const low = (supply.kv ?? 0.24) < 0.3;
    return { phases: 1, poles: ansi && !row.phase && (low ? (row.kw ?? 0) > 1.9 : row.kind !== 'luminaire') ? 2 : 1 };
  };
  if (row.openPhases) return undefined;
  if (row.poles === 2 || (row.poles === 1 && ansi)) return { phases: 1, poles: row.poles };
  if (supply.phases === 1) return one();
  if (row.poles === 4) return { phases: 3, poles: 4 };
  if (row.phases) return row.phases === 3 ? { phases: 3, poles: 3 } : one();
  if (row.phase && lineOf(row.phase) !== undefined) return one();
  // Its neighbours do not tell: without a voltage nobody knows what they are.
  if (!supply.phases || !supply.kv) return undefined;
  // The symbol is that of a three-phase motor.
  if (row.kind === 'async-motor') return { phases: 3, poles: 3 };
  const wide = row.kind === 'luminaire' || row.kind === 'socket-outlet' || row.kind === 'ev-charger';
  if (row.kw === undefined) return row.kind === 'luminaire' || row.kind === 'socket-outlet' ? one() : undefined;
  return row.kw <= (wide ? ONE_PHASE_KW_32 : ONE_PHASE_KW) ? one() : { phases: 3, poles: 3 };
}

/** The least loaded phase of a board; undefined when some of its single-phase
 *  circuits do not say theirs, for then nobody knows. */
export function leastLoadedPhase(ix: SupplyIndex, busId: string): string | undefined {
  const kv = ix.kvAt(busId);
  if (!kv) return undefined;
  const loads = ix.circuits.filter((c) => c.busId === busId).flatMap((c) => c.loadIds);
  const { names, amps, unknown } = lineLoad(ix, loads, kv, ix.m.buses.get(busId)?.bus);
  return unknown ? undefined : names[amps.indexOf(Math.min(...amps))];
}

/** A phase by the names this board has: "L2" is B where they are A, B, C. */
function onThisBoard(ix: SupplyIndex, busId: string, phase: string): string {
  const line = lineOf(phase);
  if (line === undefined) return phase;
  const used = ix.circuits.flatMap((c) => (c.busId === busId && c.device ? phaseOf(ix.m.elements.get(c.device.id)?.element) : []));
  return phaseNames(ix.d, ix.m.buses.get(busId)?.bus, used)[line];
}

/** What a typed line says, as a row. */
export function rowOfText(text: LoadText): CircuitRow {
  return {
    ...(text.kind ? { kind: text.kind } : {}),
    ...(text.name ? { name: text.name } : {}),
    ...(text.kw !== undefined ? { kw: text.kw } : {}),
    ...(text.hp !== undefined ? { hp: text.hp } : {}),
    ...(text.phases ? { phases: text.phases } : {}),
    ...(text.metres !== undefined ? { metres: text.metres } : {}),
    ...(text.phase ? { phase: text.phase } : {}),
    ...(text.breaker !== undefined ? { breaker: text.breaker } : {}),
    ...(text.tripCurve ? { tripCurve: text.tripCurve } : {}),
    ...(text.size ? { size: text.size } : {}),
  };
}

/**
 * `d` with a circuit for every row, in their order, at the end of `busId` or
 * where one has been taken out. Those there already stay where they are. The
 * result is sized; a rating or a cross-section the row gives is kept.
 */
export function addCircuits(
  d: DiagramFile,
  m: InternalModel,
  busId: string | undefined,
  rows: readonly CircuitRow[],
  { finish, unsized, untilFull }: {
    /** What else there is to write, before breakers and cables are chosen. */
    finish?: (d: DiagramFile, added: readonly AddedCircuit[]) => DiagramFile;
    /** It goes through a `dispatch`, which chooses them. */
    unsized?: boolean;
    /** The first one without a place ends it, so that the rest stay together. */
    untilFull?: boolean;
  } = {},
): AddedCircuits {
  const out: AddedCircuits = { diagram: d, added: [], failed: [] };
  if (isCircuitDiagram(d)) return { ...out, failed: rows.map((_, row) => ({ row, why: 'circuit-diagram' })) };
  const ansi = d.meta?.symbolStandard === 'ansi';
  const board = circuitBoard(d, m, busId ?? longestBus(m));
  if ('error' in board) return { ...out, failed: rows.map((_, row) => ({ row, why: 'no-bus' })) };
  const ix = supplyIndex(d, m);
  const target = board.busId;
  const supply = boardSupply(ix, target);
  // One busbar on two sheets has one supply, and its phases carry both.
  const bars = sameBar(d, m, target);
  const sized = !supply.high && !supply.dc;
  const lines = supply.kv ? lineLoad(ix, ix.circuits.filter((c) => bars.includes(c.busId)).flatMap((c) => c.loadIds), supply.kv, m.buses.get(target)?.bus) : undefined;
  const covered = !!coveredAbove(ix, target);
  rows.forEach((given, row) => {
    if (untilFull && out.failed.length) return void out.failed.push({ row, why: 'no-room' });
    const kind = given.kind ?? 'load';
    // Empty, it was given and could not be read: nothing is guessed then.
    const usual = given.rcd || covered || !sized ? undefined : usualResidual(kind, supply, ansi, { kw: given.kw, breaker: given.breaker });
    const r: CircuitRow = usual ? { ...given, rcd: usual } : given;
    const fit = sized ? phasesForLoad({ ...r, kind }, supply, ansi) : undefined;
    const phase =
      fit?.phases !== 1 || (fit.poles !== 1 && (ansi || !r.phase)) || supply.phases === 1
        ? undefined
        : r.phase
          ? onThisBoard(ix, target, r.phase)
          : supply.phases && lines && !lines.unknown
            ? lines.names[lines.amps.indexOf(Math.min(...lines.amps))]
            : undefined;
    const plan = planOn(board, {
      busId: target,
      loadKind: kind,
      name: r.name ?? '',
      powerKw: r.kw,
      lengthM: r.metres,
      ...(fit ? { phases: fit.phases } : {}),
      ...(phase ? { phase } : {}),
      ...((sized && !supply.kv) || r.openPhases ? { openPoles: true } : {}),
      device: {
        // Also one pole of an American board, beside a neighbour with two.
        ...(fit && (ansi || r.poles === 1 || fit.poles === 2 || fit.poles === 4) ? { poles: fit.poles } : {}),
        ...(r.breaker !== undefined ? { In: r.breaker } : {}),
        ...(r.tripCurve && !ansi ? { tripCurve: r.tripCurve } : {}),
      },
      cable: { ...(r.size ? { size: r.size } : {}), ...(r.cableType ? { cable: r.cableType } : {}) },
      ...(r.rcd ? { rcd: { ...r.rcd, ...(usual ? { auto: true as const } : {}) } } : {}),
      auto: sized,
    });
    if ('error' in plan) {
      out.failed.push({ row, why: plan.error });
      return;
    }
    const [deviceId, loadId] = plan.ids;
    if (r.hp !== undefined && ansi && kind.endsWith('-motor')) plan.diagram = withHorsepower(plan.diagram, loadId, r.hp);
    settle(board, plan);
    if (lines) carry(lines, board.added.get(deviceId)!, board.added.get(loadId)!, supply.kv!, d);
    out.added.push({ row, deviceId, loadId, wireId: plan.wireId, ...(fit ? { phases: fit.phases } : {}), ...(phase ? { phase } : {}), ...(plan.rcd === 'rcbo' && !usual ? { rcbo: true as const } : {}), ...(usual && board.added.get(deviceId)!.params?.IDn !== undefined ? { usual } : {}), ...(plan.before ? { before: plan.before } : {}) });
  });
  if (!out.added.length) return out;
  const drawn = finish ? finish(board.d, out.added) : board.d;
  out.diagram = unsized ? drawn : resizeAuto(drawn, undefined, out.added.map((a) => a.deviceId));
  return out;
}

/** One more circuit on the lines of a board. */
function carry(lines: LineLoad, device: Element, load: Element, kv: number, d: DiagramFile): void {
  const [phases, line] = [phasesOf(device) ?? phasesOf(load), lineOf(phaseOf(device))];
  const kva = drawnKva(load) ?? 0;
  if (phases === 3) lines.amps = lines.amps.map((a) => a + ampsOf(kva, kv * 1000, 3)) as LineLoad['amps'];
  else if (line === undefined || !phases || (d.meta?.symbolStandard === 'ansi' && /^\s*2/.test(String(device.params?.poles ?? '')))) lines.unknown++;
  else lines.amps[line] += ampsOf(kva, voltsFor(d, kv, 1), 1);
}

/** An American motor has its horsepower on the drawing, not kilowatts. */
function withHorsepower(d: DiagramFile, id: string, hp: number): DiagramFile {
  return {
    ...d,
    elements: d.elements.map((e): Element => {
      if (e.id !== id) return e;
      const { P: _kw, ...params } = e.params ?? {};
      return { ...e, params: { ...params, hp } as Record<string, ParamValue>, labelParams: [...(e.labelParams ?? []), 'hp'] };
    }),
  };
}

const longestBus = (m: InternalModel): string | undefined =>
  [...m.buses].filter(([id]) => isFeedingBus(m, id)).reduce<[string, number] | undefined>((best, [id, b]) => (best && best[1] >= b.geometry.span ? best : [id, b.geometry.span]), undefined)?.[0];
