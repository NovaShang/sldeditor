/**
 * What can be connected at a spot of the drawing, and what the drawing is once
 * it is: circuits with their loads on a low-voltage busbar, panels like those
 * beside them on a high-voltage one, strings on a DC side. All pure.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile } from '../model';
import { addCircuits, boardSupply, type AddedCircuit, type BoardSupply, type CircuitRow, type NotAdded } from './add-circuits';
import { DC_SOURCES, dcInputs, panelChoices, planDcSource, planPanel, type DcSource } from './copy-branch';
import { onLargerPaper, onNextSheets, type MadeRoom } from './more-room';
import { feederSpots, planCircuit, type FeederSpot } from './circuit-edit';
import { supplyIndex } from './supply-graph';

/** Everyday loads with the power they usually have. The power is on the list
 *  before one is picked. */
export interface LoadPreset {
  id: 'light' | 'socket' | 'aircon' | 'fridge' | 'oven' | 'water' | 'ev' | 'motor' | 'board' | 'other';
  kind: string;
  kw?: number;
}
/** An air conditioner and a refrigerator are given in the power they take from
 *  the line, and are single-phase: not the symbol of a three-phase motor. */
export const LOAD_PRESETS: readonly LoadPreset[] = [
  { id: 'aircon', kind: 'load', kw: 2.5 },
  { id: 'light', kind: 'luminaire', kw: 0.9 },
  { id: 'socket', kind: 'socket-outlet', kw: 3 },
  { id: 'fridge', kind: 'load', kw: 2 },
  { id: 'oven', kind: 'heater', kw: 9 },
  { id: 'water', kind: 'heater', kw: 3 },
  { id: 'ev', kind: 'ev-charger', kw: 11 },
  { id: 'motor', kind: 'async-motor', kw: 4 },
  { id: 'board', kind: 'panelboard' },
  { id: 'other', kind: 'load' },
];
/** The same in North America, where they run on 120 and 240 V. */
const ANSI_KW: Partial<Record<LoadPreset['id'], number>> = { light: 1.2, socket: 1.5, fridge: 1, oven: 8, water: 4.5, ev: 7.7, motor: 3.7 };
export const presetsFor = (ansi: boolean): readonly LoadPreset[] =>
  ansi ? LOAD_PRESETS.map((p) => ({ ...p, ...(ANSI_KW[p.id] ? { kw: ANSI_KW[p.id] } : {}) })) : LOAD_PRESETS;

/** Something to connect. */
export type Pick =
  | { type: 'load'; row: CircuitRow }
  /** Like the panel beside it; `end` as in `PanelChoice`. */
  | { type: 'panel'; end: string | null; name?: string }
  | { type: 'dc'; source: DcSource };

export interface Connected {
  diagram: DiagramFile;
  /** The new devices and loads. */
  ids: string[];
  circuit?: AddedCircuit;
  /** Its ratings are those of the one beside it. */
  copied?: true;
}

/** Whether a spot is a DC input; else it is a busbar. */
export const isInput = (spot: string): boolean => spot.includes('.');

/** All spots of a drawing: its busbars, and the DC inputs of converters. */
export function spotsOf(d: DiagramFile, m: InternalModel): FeederSpot[] {
  const inputs = dcInputs(d, m).map((x): FeederSpot => {
    const out: FeederSpot['out'] = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[x.facing] as FeederSpot['out'];
    // Beside the string that is there already, where the next one comes.
    const taken = (d.wires ?? []).some((w) => w.ends.includes(x.pin));
    const like = DC_SOURCES.find((s) => x.like.some((id) => m.elements.get(id)?.element.kind === s));
    const plan = taken && like ? planDcSource(d, m, x, like) : undefined;
    const [dx, dy] = (plan && 'by' in plan && plan.by) || (!taken ? [0, 0] : out[0] === 0 ? [60, 0] : [0, 60]);
    return { id: x.pin, from: x.at, at: [x.at[0] + dx, x.at[1] + dy], out };
  });
  return [...feederSpots(d, m), ...inputs];
}

/** What a spot offers. */
export interface Offer {
  mode: 'load' | 'panel' | 'dc';
  supply: BoardSupply;
  picks: Pick[];
  /** Per pick: the device it is copied from. */
  like: (string | undefined)[];
}

export function offerAt(d: DiagramFile, m: InternalModel, spot: string): Offer {
  if (isInput(spot)) {
    const input = dcInputs(d, m).find((x) => x.pin === spot);
    const combiner = input && m.elements.get(input.converter)?.element.kind === 'dc-combiner';
    const sources = combiner ? DC_SOURCES.filter((s) => s === 'pv') : DC_SOURCES;
    return { mode: 'dc', supply: { high: false, dc: true }, picks: sources.map((source) => ({ type: 'dc', source })), like: [] };
  }
  const supply = boardSupply(supplyIndex(d, m), spot);
  if (!supply.high && !supply.dc) return { mode: 'load', supply, picks: [], like: [] };
  const choices = panelChoices(d, m, spot);
  if (choices.some((c) => c.end !== null)) {
    return { mode: 'panel', supply, picks: choices.map((c) => ({ type: 'panel', end: c.end })), like: choices.map((c) => c.like) };
  }
  // Nothing beside it to go by.
  const kinds = supply.dc ? ['pv', 'battery'] : ['transformer-2w', 'load', 'shunt-capacitor'];
  return { mode: 'panel', supply, picks: kinds.map((end) => ({ type: 'panel', end })), like: [] };
}

/** The drawing with `pick` connected at `spot`. */
export function connect(d: DiagramFile, m: InternalModel, spot: string, pick: Pick): Connected | { error: NotAdded } {
  if (pick.type === 'load') {
    const { diagram, added, failed } = addCircuits(d, m, spot, [pick.row]);
    const [circuit] = added;
    return circuit ? { diagram, ids: [circuit.deviceId, circuit.loadId], circuit } : { error: failed[0].why };
  }
  if (pick.type === 'dc') {
    const input = dcInputs(d, m).find((x) => x.pin === spot);
    return input ? planDcSource(d, m, input, pick.source) : { error: 'no-bus' };
  }
  const choice = panelChoices(d, m, spot).find((c) => c.end === pick.end);
  if (choice) return planPanel(d, m, spot, choice, boardSupply(supplyIndex(d, m), spot).dc);
  const plan = planCircuit(d, m, { busId: spot, loadKind: pick.end ?? 'load', name: pick.name ?? '' });
  return 'error' in plan ? plan : { diagram: plan.diagram, ids: plan.ids };
}

/** What is left where `connect` finds no room: the same on larger paper, or on
 *  a sheet the busbar goes on on. Those that would help, with their outcome. */
export function roomFor(d: DiagramFile, m: InternalModel, spot: string, pick: Pick): MadeRoom<Connected>[] {
  if (isInput(spot)) return [];
  const larger = onLargerPaper(d, m, spot, (x, model, bus) => connect(x, model, bus, pick));
  // A panel is a copy of the one beside it: on a new sheet there is none.
  const next = pick.type === 'load' ? onNextSheets(d, m, spot, [pick.row]) : null;
  const [circuit] = next?.done.added ?? [];
  return [
    ...(larger ? [larger] : []),
    ...(next && circuit ? [{ ...next, done: { diagram: next.done.diagram, ids: [circuit.deviceId, circuit.loadId], circuit } }] : []),
  ];
}

/** The same with an open end in the place of the load: while it is pulled. */
export function withoutLoad(c: Connected, loadId: string, at: readonly [number, number]): Connected {
  const id = '~pull';
  return {
    ids: [...c.ids.filter((x) => x !== loadId), id],
    diagram: {
      ...c.diagram,
      elements: c.diagram.elements.filter((e) => e.id !== loadId),
      junctions: [...(c.diagram.junctions ?? []), { id, layout: { at: [at[0], at[1]] } }],
      wires: c.diagram.wires?.map((w) => (w.ends.some((e) => e.startsWith(`${loadId}.`)) ? { id: w.id, ends: w.ends.map((e) => (e.startsWith(`${loadId}.`) ? id : e)) as typeof w.ends } : w)),
    },
  };
}
