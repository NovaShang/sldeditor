/**
 * Automatic breaker and cable of a circuit on the drawing: what is marked
 * automatic (`autoParams`) follows the load, the length and what the other one
 * was set to by hand. Nothing else is ever written, so a document without
 * marks stays as it is.
 *
 * On the device: `In` and `tripCurve`. On the wires of the circuit: `size`.
 */

import type { InternalModel } from '../compiler/internal-model';
import { num } from '../health/graph';
import type { DiagramFile, Element, ParamValue, Wire } from '../model';
import { withSizeUnit } from '../model/wire-params';
import { autoParamsOf, markAuto } from './auto-params';
import { lengthOfCircuit } from './cable-runs';
import type { Circuit } from './circuit-list';
import { givenParam } from './param-labels';
import { hardestLine, linesBehind } from './phases';
import { sizeCircuit, type SizingInput, type SizingResult } from './sizing';
import { behind, devicesAt, entryOf, explore, phasesOf, sizingLoadOf, startsBehind, sumLoads, supplyIndex, voltsFor, weightsFrom, type SupplyIndex } from './supply-graph';

export const FUSES = new Set(['fuse', 'fuse-3p', 'fuse-switch-disconnector']);

/** Whatever has a param the editor keeps, among these elements and wires. */
export const hasAutoParams = (d: DiagramFile): boolean =>
  d.elements.some((e) => autoParamsOf(e).length > 0) || (d.wires ?? []).some((w) => autoParamsOf(w).length > 0);

type Host = Element | Wire;
/** Which params of a device or wire count as automatic. */
type AutoOf = (o: Host | undefined) => readonly string[];

const membersOf = (ix: SupplyIndex, c: Circuit) => ({
  device: c.device && ix.m.elements.get(c.device.id)!.element,
  wires: c.wireIds.flatMap((id) => ix.wires.get(id) ?? []),
});

/** What a circuit gives to size it by. `null`: it is not one of those that
 *  are, for it feeds a transformer or has nothing on it. Values that are
 *  automatic by `autoOf` do not hold the other side; without it all do. */
function inputOf(ix: SupplyIndex, c: Circuit, autoOf: AutoOf = () => []): SizingInput | null {
  const { d, m } = ix;
  if (c.ids.some((id) => m.elements.get(id)?.libraryDef?.category === 'transformer')) return null;
  const { device, wires } = membersOf(ix, c);
  const phases = phasesOf(device) ?? c.loadIds.map((id) => phasesOf(m.elements.get(id)?.element)).find((p) => p);
  const kv = ix.kvAt(c.busId);
  const only = c.loadIds.length === 1 && !ix.standIns.has(c.loadIds[0]) ? m.elements.get(c.loadIds[0])!.element : undefined;
  const base: SizingInput = { standard: d.meta?.symbolStandard, phases, ...(kv ? { volts: phases ? voltsFor(d, kv, phases, device) : kv * 1000 } : {}) };

  const sum = only ? undefined : loadOf(ix, c);
  if (only) Object.assign(base, sizingLoadOf(only));
  else {
    if (!sum || sum.total === 0) return null;
    // One load without a figure: the sum is not what it has to carry.
    if (sum.known === sum.total) {
      // Single-phase circuits that say their phase: by the line that has most.
      const lines = linesBehind(ix, sum.of, kv, phases, sum.weight);
      const hardest = lines && lines !== 'even' ? hardestLine(ix, lines, !!device && FUSES.has(device.kind)) : undefined;
      base.loads = hardest?.loads ?? sum.loads;
    }
  }

  const length = lengthOfCircuit(d, m, { busId: c.busId, wires });
  const type = wires.map((w) => givenParam(w.params, 'cable')).find((v) => v !== undefined);
  const byHand = (o: Element | Wire | undefined, name: string) =>
    o && !autoOf(o).includes(name) ? givenParam(o.params, name) : undefined;
  const breaker = num(byHand(device, 'In'));
  // Any wire that waits for a size gets one; else the one that has it by hand.
  const waits = wires.some((w) => autoOf(w).includes('size'));
  const size = waits ? undefined : wires.map((w) => byHand(w, 'size')).find((v) => v !== undefined);
  return {
    ...base,
    ...(length.meters ? { lengthM: length.meters, ...(length.open ? { lengthOpen: true as const } : {}) } : {}),
    ...(type !== undefined ? { cableType: String(type) } : {}),
    ...(device && FUSES.has(device.kind) ? { fuse: true } : {}),
    fixed: { ...(breaker && breaker > 0 ? { breaker } : {}), ...(size !== undefined ? { size: String(size) } : {}) },
  };
}

/** All loads behind a circuit, on whatever sheet. */
function loadOf(ix: SupplyIndex, c: Circuit) {
  const start = c.ids.find((id) => ix.m.elements.has(id) && (ix.points.get(id)?.length ?? 0) > 0);
  if (!start) return undefined;
  // From its own bar outwards, so that it is known which side is behind.
  const from = explore(ix, [c.busId]);
  const entry = entryOf(ix, from, start);
  if (entry === undefined) return undefined;
  const below = devicesAt(behind(ix, start, entry));
  below.add(start);
  // Fed from the other side as well, the load is not this circuit's alone.
  if (ix.mains.some((x) => below.has(x))) return undefined;
  const weight = weightsFrom(ix, startsBehind(ix, start, entry), below, { dev: start }, c);
  return { ...sumLoads(ix, below, weight), of: below, weight };
}

/** What the tables say about a circuit as it is on the drawing: for its card
 *  and the table. Values that are there are taken as they are. Null when the
 *  id is in no circuit, or in one these tables are not for. */
export function sizingOf(d: DiagramFile, m: InternalModel, id: string): SizingResult | null {
  const ix = supplyIndex(d, m);
  const c = ix.circuitOf.get(id);
  const input = c && inputOf(ix, c);
  return input ? sizeCircuit(input) : null;
}

type Values = Record<string, ParamValue | undefined>;
/** Automatic values by device and by wire; undefined: cannot be worked out. */
export interface WorkedOut {
  devices: Map<string, Values>;
  cables: Map<string, Values>;
}

const autoHosts = (ix: SupplyIndex, c: Circuit, autoOf: AutoOf) => {
  const { device, wires } = membersOf(ix, c);
  return {
    device,
    onDevice: autoOf(device).filter((n) => n === 'In' || n === 'tripCurve'),
    autoWires: wires.filter((w) => autoOf(w).includes('size')),
  };
};

/** The automatic values of the circuits `wanted` picks. */
export function workOut(ix: SupplyIndex, wanted: (c: Circuit) => boolean, autoOf: AutoOf = autoParamsOf): WorkedOut {
  const out: WorkedOut = { devices: new Map(), cables: new Map() };
  for (const c of ix.circuits) {
    if (!wanted(c)) continue;
    const { device, onDevice, autoWires } = autoHosts(ix, c, autoOf);
    if (!onDevice.length && !autoWires.length) continue;
    const input = inputOf(ix, c, autoOf);
    if (!input) continue;
    const r = sizeCircuit(input);
    if (r.status === 'notSized') continue;
    const breaker = r.status === 'missing' ? undefined : r.breaker;
    const fields = device && ix.m.elements.get(device.id)?.libraryDef?.params;
    if (onDevice.length) {
      out.devices.set(device!.id, {
        ...(onDevice.includes('In') ? { In: breaker?.amps } : {}),
        ...(onDevice.includes('tripCurve') ? { tripCurve: fields?.some((f) => f.name === 'tripCurve') ? breaker?.curve : undefined } : {}),
      });
    }
    const size = r.status === 'sized' && r.cable ? withSizeUnit(r.cable.text, ix.d.meta?.symbolStandard) : undefined;
    for (const w of autoWires) out.cables.set(w.id, { size });
  }
  return out;
}

/** All that the automatic values of each circuit are worked out from: a
 *  circuit whose text here is the same after an edit is left as it is. */
export function autoInputs(ix: SupplyIndex): Map<Circuit, string> {
  const out = new Map<Circuit, string>();
  for (const c of ix.circuits) {
    const { device, onDevice, autoWires } = autoHosts(ix, c, autoParamsOf);
    if (!onDevice.length && !autoWires.length) continue;
    const input = inputOf(ix, c, autoParamsOf);
    // No size depends on `lengthOpen`, so none changes with it.
    out.set(c, JSON.stringify([device?.id, device?.kind, onDevice, autoWires.map((w) => w.id), input && { ...input, lengthOpen: undefined }]));
  }
  return out;
}

/** `d` with these values written into it. */
export function withValues(d: DiagramFile, { devices, cables }: WorkedOut): DiagramFile {
  let changed = false;
  const put = (values: Map<string, Values>) => <O extends Element | Wire>(o: O): O => {
    const v = values.get(o.id);
    if (!v || Object.entries(v).every(([name, x]) => givenParam(o.params, name) === x)) return o;
    changed = true;
    const params = { ...o.params };
    for (const [name, x] of Object.entries(v)) {
      if (x === undefined) delete params[name];
      else params[name] = x;
    }
    return { ...o, params: Object.keys(params).length ? params : undefined };
  };
  const elements = d.elements.map(put(devices));
  const wires = d.wires?.map(put(cables));
  return changed ? { ...d, elements, ...(wires ? { wires } : {}) } : d;
}

/**
 * `d` with the automatic params worked out again: of the circuits these
 * elements and wires are in, or of all. What cannot be worked out is taken
 * off rather than left at an old value; only a circuit that has lost its load
 * keeps what it had. `m` may be the model of an older version of `d`.
 */
export function resizeAuto(d: DiagramFile, m?: InternalModel, ids?: readonly string[]): DiagramFile {
  if (!hasAutoParams(d)) return d;
  const wanted = ids && new Set(ids);
  const ix = supplyIndex(d, m);
  return withValues(d, workOut(ix, (c) => !wanted || [...c.ids, ...c.wireIds].some((id) => wanted.has(id))));
}

/** Back to automatic: marks the params and works them out. */
export function withAuto(d: DiagramFile, m: InternalModel, id: string, names: readonly string[]): DiagramFile {
  const marked = markAuto(d, id, names);
  return resizeAuto(marked, m, [id]);
}
