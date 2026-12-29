/** One more circuit: on which phase, sized or not and why not, where there is
 *  room, what that does to the main switch, and the drawings that differ. */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { addCircuits, leastLoadedPhase, rowOfText, type CircuitRow } from '../../src/lib/add-circuits';
import { resizeAuto, sizingOf, withAuto } from '../../src/lib/auto-size';
import { withManual } from '../../src/lib/auto-params';
import { checkHealth } from '../../src/health/check';
import { elementLabelBoxes } from '../../src/lib/element-labels';
import { readLoadText } from '../../src/lib/load-text';
import { connect, offerAt, spotsOf } from '../../src/lib/feeder-plan';
import { supplyIndex } from '../../src/lib/supply-graph';
import { mainSwitchCheck, overloadAbove, supplyPath, withRating } from '../../src/lib/supply';
import { factorText, overText } from '../../src/components/feeder/load-said';
import { libraryById } from '../../src/element-library';
import { readFactor } from '../../src/health/graph';
import { t, type LocaleKey } from '../../src/i18n';
import { Drawing } from './supply-drawings';
import { sheetContentArea } from '../../src/model/sheet';
import type { DiagramFile, Element, ParamValue } from '../../src/model';

type F = [kw: number | undefined, poles: number, phase?: string];
/** Grid, main switch, a busbar with these circuits. */
function board(circuits: F[], o: { main?: number; un?: number; bus?: Record<string, ParamValue>; ansi?: boolean; paper?: 'a3' | 'a4'; cable?: Record<string, ParamValue> } = {}): DiagramFile {
  const d = {
    version: '1',
    meta: o.ansi ? { symbolStandard: 'ansi' } : {},
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: o.main ?? 40, poles: 4 } },
    ],
    buses: [{ id: 'B', name: 'L1 L2 L3 N PE', params: { ...(o.un === 0 ? {} : { Un: o.un ?? 0.4 }), ...o.bus }, layout: { at: [400, 200], span: 600 } }],
    wires: [
      { id: 'w0', ends: ['G.t_bottom', 'Q1.t1'], ...(o.cable ? { params: o.cable } : {}) },
      { id: 'w1', ends: ['Q1.t2', 'B'] },
    ],
    layout: { G: { at: [150, 40] }, Q1: { at: [150, 120] } },
  } as unknown as DiagramFile & Required<Pick<DiagramFile, 'wires' | 'layout'>>;
  circuits.forEach(([kw, poles, phase], i) => {
    const [q, l, x] = [`F${i + 1}`, `L${i + 1}`, 220 + i * 80];
    d.elements.push(
      { id: q, kind: 'breaker', name: q, params: { In: 16, poles, ...(phase ? { phase } : {}) } },
      { id: l, kind: 'load', ...(kw ? { params: { P: kw / 1000, cosphi: 1 } } : {}) },
    );
    d.layout[q] = { at: [x, 260] };
    d.layout[l] = { at: [x, 380] };
    d.wires.push({ id: `a${i}`, ends: ['B', `${q}.t1`] }, { id: `b${i}`, ends: [`${q}.t2`, `${l}.t_top`] });
  });
  if (o.paper) d.sheets = [{ id: 's1', paper: o.paper, orientation: 'landscape', at: [0, 0], scale: 0.66 }];
  return d;
}
const add = (d: DiagramFile, ...rows: CircuitRow[]) => addCircuits(d, compile(d), 'B', rows);
const at = (d: DiagramFile, id: string) => d.elements.find((e) => e.id === id)! as Element;
const cable = (d: DiagramFile, id: string) => d.wires!.find((w) => w.id === id)!;
const edit = (d: DiagramFile, id: string, params: Record<string, ParamValue>): DiagramFile => ({
  ...d,
  elements: d.elements.map((e) => (e.id === id ? { ...e, params: { ...e.params, ...params } } : e)),
  wires: d.wires?.map((w) => (w.id === id ? { ...w, params: { ...w.params, ...params } } : w)),
});
const over = (d: DiagramFile) => overloadAbove(d, compile(d), 'B');
/** What the main switch carries, with one so small that it is always said. */
const main = (d: DiagramFile) => mainSwitchCheck(edit(d, 'Q1', { In: 6 }), compile(edit(d, 'Q1', { In: 6 })), 'B')!.level;

const THREE: F[] = [[1, 1, 'L1'], [3, 1, 'L2'], [2, 1, 'L3']];

describe('addCircuits', () => {
  it.each([[{}], [{ ansi: true, un: 0.208 }]])('many at once come out as one after the other %o', (o) => {
    const rows: CircuitRow[] = [
      { kind: 'luminaire', name: 'Lights with quite a long name', kw: 1.2, metres: 20 }, { kind: 'async-motor', name: 'Pump', kw: 7.5 }, { kind: 'socket-outlet', kw: 2 },
      { name: 'Oven', kw: 9, metres: 8 }, { kind: 'heater', kw: 3, phase: 'L2' }, { kind: 'luminaire', kw: 0.4 }, { kind: 'ev-charger', name: 'Charger', kw: 11 }, { kw: 2 },
    ];
    const once = add(board(THREE, o), ...rows);
    const each = rows.reduce((d, r) => add(d, r).diagram, board(THREE, o));
    expect(once.failed).toEqual([]);
    expect(once.diagram).toEqual(each);
  });

  it('places, numbers, wires and sizes, and leaves the others where they are', () => {
    const before = board(THREE);
    const { diagram: d, added, failed } = add(before, { kind: 'ev-charger', name: 'Charger', kw: 11, metres: 15 });
    expect(failed).toEqual([]);
    expect(added).toMatchObject([{ row: 0, phases: 3 }]);
    const { deviceId } = added[0];
    expect(at(d, deviceId)).toMatchObject({ kind: 'gfci-breaker', name: 'F4', params: { In: 20, tripCurve: 'C', poles: 3, IDn: 30, rcdType: 'B' }, autoParams: ['In', 'tripCurve', 'IDn', 'rcdType'] });
    expect(cable(d, added[0].wireId)).toMatchObject({ params: { size: expect.stringContaining('5G2.5'), length: 15 }, autoParams: ['size'] });
    for (const id of Object.keys(before.layout!)) expect(d.layout![id]).toEqual(before.layout![id]);
    expect(d.layout![deviceId].at[0]).toBeGreaterThan(before.layout!.F3.at[0]);
  });

  it('gives a single-phase circuit the least loaded phase, one after the other', () => {
    const { added } = add(board(THREE), { name: 'a', kw: 1.5 }, { name: 'b', kw: 2 }, { name: 'c', kw: 1 });
    expect(added.map((a) => a.phase)).toEqual(['L1', 'L3', 'L1']);
  });

  it('gives none where the others do not say theirs', () => {
    const d = board([[1, 1, 'L1'], [3, 1]]);
    expect(leastLoadedPhase(supplyIndex(d, compile(d)), 'B')).toBeUndefined();
    const { added, diagram } = add(d, { kw: 2 });
    expect(added[0]).not.toHaveProperty('phase');
    expect(at(diagram, added[0].deviceId).params).not.toHaveProperty('phase');
  });

  it('keeps what a row gives, and chooses the rest to go with it', () => {
    const { diagram: d, added } = add(board(THREE), { kw: 9, breaker: 32 });
    expect(at(d, added[0].deviceId).params!.In).toBe(32);
    expect(at(d, added[0].deviceId).autoParams).not.toContain('In');
    expect(String(cable(d, added[0].wireId).params!.size)).toContain('5G6');
  });

  it.each([
    ['no power', board(THREE), { name: 'Pump' }],
    ['no voltage', board(THREE, { un: 0 }), { name: 'Pump', kw: 3 }],
  ])('%s: nothing is chosen, and it is once that is there', (what, d0, row) => {
    const { diagram: d, added } = add(d0, row);
    const [{ deviceId, loadId, wireId }] = added;
    expect(at(d, deviceId).params?.In).toBeUndefined();
    expect(cable(d, wireId).params?.size).toBeUndefined();
    if (what !== 'no power') return;
    const filled = edit(edit(d, loadId, { P: 0.003 }), deviceId, { poles: 1 });
    expect(at(resizeAuto(filled), deviceId).params!.In).toBe(16);
  });

  it('says which rows had no room on the sheet, and changes nothing for them', () => {
    const d = board([[1, 1, 'L1'], [1, 1, 'L2'], [1, 1, 'L3'], [1, 1, 'L1']], { paper: 'a4' });
    const rows = Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, kw: 1 }));
    const { diagram, added, failed } = add(d, ...rows);
    expect(failed.length).toBeGreaterThan(0);
    expect(added.length + failed.length).toBe(rows.length);
    expect(failed.every((f) => f.why === 'no-room')).toBe(true);
    expect(diagram.elements).toHaveLength(d.elements.length + 2 * added.length);
    const area = sheetContentArea(d.sheets![0]);
    const m = compile(diagram);
    const bus = m.buses.get('B')!.geometry;
    expect(bus.at[0] + bus.span / 2).toBeLessThanOrEqual(area.x + area.w);
    expect(m.elements.size).toBe(diagram.elements.length);
  });

  it('takes a free slot when the end has none', () => {
    const full = board([[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]], { paper: 'a4' });
    // The third one is taken out; the sheet ends behind the last.
    const gone = new Set(['F3', 'L3', 'a2', 'b2']);
    const d = { ...full, elements: full.elements.filter((e) => !gone.has(e.id)), wires: full.wires!.filter((w) => !gone.has(w.id)) };
    const { diagram, added } = add(d, { kw: 1 }, { kw: 1 }, { kw: 1 }, { kw: 1 });
    const xs = added.map((a) => diagram.layout![a.deviceId].at[0]);
    expect(xs.some((x) => Math.abs(x - 380) < 15)).toBe(true);
  });

  it('has nothing to do with a control circuit', () => {
    const d = { ...board(THREE), meta: { diagramType: 'circuit' } } as DiagramFile;
    const r = add(d, { kw: 1 });
    expect(r.diagram).toBe(d);
    expect(r.failed).toEqual([{ row: 0, why: 'circuit-diagram' }]);
  });
});

describe('automatic values afterwards', () => {
  const { diagram: d, added } = add(board(THREE), { name: 'Oven', kw: 9, metres: 15 });
  const [{ deviceId, wireId }] = added;
  const size = (x: DiagramFile) => String(cable(x, wireId).params!.size);

  it('a longer cable gets thicker', () => {
    expect(size(d)).toContain('5G2.5');
    expect(size(resizeAuto(edit(d, wireId, { length: 120 })))).not.toContain('5G2.5');
  });
  it('what was set by hand stays, and Auto brings it back', () => {
    const hand = withManual(edit(d, deviceId, { In: 32 }), deviceId, ['In']);
    const longer = resizeAuto(edit(hand, wireId, { length: 60 }));
    expect(at(longer, deviceId).params!.In).toBe(32);
    const fixed = resizeAuto(withManual(edit(longer, wireId, { size: '5G2.5' }), wireId, ['size']));
    expect(size(fixed)).toBe('5G2.5');
    const r = sizingOf(fixed, compile(fixed), deviceId);
    expect(r?.status === 'sized' && r.warnings).toContain('cable-below-device');
    expect(at(withAuto(fixed, compile(fixed), deviceId, ['In']), deviceId).params!.In).toBe(16);
  });
});

describe('the main switch', () => {
  it('is checked on the phase that carries most when all say theirs', () => {
    const c = main(board([[2, 1, 'L1'], [6.9, 1, 'L2'], [11, 3]]));
    expect(c).toMatchObject({ spread: 'lines', line: 'L2' });
    expect(c.amps).toBeCloseTo(15.9 + 30, 0);
  });
  it('and spread evenly when one does not', () => {
    const c = main(board([[2, 1, 'L1'], [6.9, 1], [11, 3]]));
    expect(c.spread).toBe('even');
    expect(c.amps).toBeCloseTo((19.9 / 0.4 / Math.sqrt(3)), 0);
  });
  it('is named when it is not enough, until it is', () => {
    const d = board([[9, 3], [9, 3]], { cable: { size: '5G10' } });
    expect(over(d)).toBeNull();
    const more = add(d, { kind: 'ev-charger', kw: 11 }).diagram;
    const o = over(more)!;
    expect(o).toMatchObject({ switchId: 'Q1', rating: 40, next: 50, cable: 'small' });
    const changed = withRating(more, 'Q1', o.next!);
    expect(over(changed)).toBeNull();
    // More again: still not enough.
    expect(over(add(changed, { kind: 'ev-charger', kw: 11 }).diagram)).toMatchObject({ rating: 50, next: 80 });
  });
  it('counts the demand factor of the busbar', () => {
    const list: F[] = [[11, 3], [11, 3], [11, 3]];
    expect(over(board(list))).not.toBeNull();
    expect(over(board(list, { bus: { demand: 0.7 } }))).toBeNull();
    expect(main(board(list, { bus: { demand: 0.7 } })).amps).toBeCloseTo(main(board(list)).amps! * 0.7, 3);
  });
});

describe('demand factors', () => {
  const list: F[] = [[9, 3], [9, 3], [9, 3]];
  const eased = (d: DiagramFile) => edit(d, 'L1', { demand: 0.5 });
  it('that of a circuit counts above it, and not for its own breaker and cable', () => {
    const d = add(board(list), { name: 'x', kw: 9, metres: 20 });
    const { deviceId, loadId } = d.added[0];
    const less = edit(d.diagram, loadId, { demand: 0.4 });
    expect(at(resizeAuto(less), deviceId).params).toEqual(at(d.diagram, deviceId).params);
    const [a, b] = [d.diagram, less].map((x) => sizingOf(x, compile(x), deviceId)!);
    expect(b).toEqual(a);
    expect(main(less).amps).toBeCloseTo(main(d.diagram).amps! - (0.6 * 9) / 0.9 / 0.4 / Math.sqrt(3), 3);
  });
  it('multiplies with that of the busbar, and both are named', () => {
    const all = main(board(list)).amps!;
    expect(main(board(list)).factors).toBeUndefined();
    expect(main(eased(board(list)))).toMatchObject({ factors: { loads: true, bars: [] } });
    const both = main(eased(board(list, { bus: { demand: 0.8 } })));
    expect(both.factors).toEqual({ loads: true, bars: [[0.8]] });
    expect(both.amps).toBeCloseTo((all * 2.5 * 0.8) / 3, 3);
  });
  it('a transformer is loaded with the same', () => {
    const d = (x: DiagramFile) => ({
      ...x,
      elements: [...x.elements, { id: 'T', kind: 'transformer-2w', params: { S: 0.1 } }],
      wires: x.wires!.map((w) => (w.id === 'w0' ? { ...w, ends: ['T.t2', 'Q1.t1'] as [string, string] } : w)).concat({ id: 't', ends: ['G.t_bottom', 'T.t1'] }),
      layout: { ...x.layout, T: { at: [150, 80] } },
    }) as DiagramFile;
    const load = (x: DiagramFile) => checkHealth(d(x), compile(d(x))).loads.find((l) => l.targetId === 'T')!.knownKW;
    expect(load(board(list))).toBeCloseTo(27);
    expect(load(eased(board(list)))).toBeCloseTo(22.5);
    expect(load(eased(board(list, { bus: { demand: 0.8 } })))).toBeCloseTo(18);
  });
});

it('the main switch counts a vehicle charger as its own circuit does, and says why it asks for more', () => {
  const d = add(board([], { main: 63 }), ...[1, 2, 3, 4].map(() => ({ kind: 'ev-charger', kw: 11 }))).diagram;
  const o = over(d)!;
  expect(o.amps).toBeCloseTo(44 / 0.4 / Math.sqrt(3), 1);
  // 63.5 A, and hours of it: not the 80 that comes next.
  expect(o.next).toBe(80);
  expect(o.because).toBeUndefined();
  const five = over(add(d, { kind: 'ev-charger', kw: 11 }).diagram)!;
  expect(five).toMatchObject({ next: 100, because: 'charger' });
});

it('what is typed goes on the drawing', () => {
  const said = (text: string, d = board(THREE)) => {
    const { diagram, added } = add(d, rowOfText(readLoadText(text)));
    return { device: at(diagram, added[0].deviceId), cable: cable(diagram, added[0].wireId), added: added[0] };
  };
  const r = said('Heater 2 kW L2 C20 3G4 15m');
  expect(r.device.params).toMatchObject({ In: 20, tripCurve: 'C', poles: 1, phase: 'L2' });
  expect(r.cable.params).toMatchObject({ size: '3G4 mm²', length: 15 });
  expect(r.cable.autoParams).toBeUndefined();
  const abc = board(THREE.map(([a, b, c]) => [a, b, 'ABC'[Number(c![1]) - 1]]));
  abc.buses![0].name = 'A B C N';
  expect(said('Heater 2 kW L2', abc).added.phase).toBe('B');
  // One phase is all this board has.
  expect(said('Heater 6 kW 3ph', edit(board([], { un: 0.23 }), 'Q1', { poles: 2 })).added.phases).toBe(1);
});

it('without a voltage the phases stay open, whatever the neighbour has', () => {
  const d = board(THREE, { un: 0 });
  const { diagram, added } = add(d, { name: 'x', kw: 3 });
  expect(at(diagram, added[0].deviceId).params?.poles).toBeUndefined();
  expect(at(diagram, added[0].deviceId).params?.phase).toBeUndefined();
  expect(added[0].phases).toBeUndefined();
});

describe('where it goes', () => {
  const spot = (d: DiagramFile) => spotsOf(d, compile(d)).find((s) => s.id === 'B')!;
  const comes = (d: DiagramFile) => {
    const { diagram, added } = add(d, { kw: 1 });
    return compile(diagram).terminals.get(`${added[0].deviceId}.t1` as never)!.world[0];
  };
  it('the plus is where the circuit comes: at the end, and in a gap', () => {
    const d = board(THREE);
    expect(spot(d).at[0]).toBe(comes(d));
    const full = board([[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]], { paper: 'a4' });
    const gone = new Set(['F3', 'L3', 'a2', 'b2']);
    let gap: DiagramFile = { ...full, elements: full.elements.filter((e) => !gone.has(e.id)), wires: full.wires!.filter((w) => !gone.has(w.id)) };
    let inside = 0;
    for (let i = 0; i < 4 && 'ids' in connect(gap, compile(gap), 'B', { type: 'load', row: { kw: 1 } }); i++) {
      const s = spot(gap);
      expect(s.at[0]).toBeCloseTo(comes(gap), 0);
      if (s.inside) inside++;
      gap = add(gap, { kw: 1 }).diagram;
    }
    expect(inside).toBeGreaterThan(0);
  });
  it('clear of the names of its neighbours', () => {
    const d = board(THREE);
    const long = { ...d, elements: d.elements.map((e) => (e.id === 'L3' ? { ...e, name: 'Rooftop air handling unit, north side' } : e)) };
    expect(comes(long)).toBeGreaterThan(comes(d) + 50);
    const { diagram, added } = add(long, { name: 'Water heater', kw: 3 });
    const all = elementLabelBoxes(compile(diagram));
    const mine = [added[0].deviceId, added[0].loadId].map((id) => all.get(id)!);
    for (const [id, b] of all) {
      if ([added[0].deviceId, added[0].loadId].includes(id)) continue;
      for (const a of mine) expect(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2).toBe(false);
    }
  });
});

describe('other boards', () => {
  /** Panels on 10 kV: breaker, current transformer, transformer. */
  const high = (): DiagramFile => {
    const d = {
      version: '1',
      elements: [] as Element[],
      buses: [{ id: 'B', name: '10 kV', params: { Un: 10 }, layout: { at: [300, 100], span: 400 } }],
      wires: [{ id: 'w0', ends: ['G.t_bottom', 'B'] }],
      layout: { G: { at: [130, 40] } },
    } as unknown as DiagramFile & Required<Pick<DiagramFile, 'wires' | 'layout'>>;
    d.elements.push({ id: 'G', kind: 'grid-source' });
    [2, 3].forEach((n, i) => {
      const x = 220 + i * 120;
      d.elements.push(
        { id: `AH${n}`, kind: 'breaker', name: `AH${n}`, params: { In: 630 } },
        { id: `T${n}`, kind: 'transformer-2w', name: `No. ${n} transformer`, params: { S: 1, ratio: '10/0.4' } },
      );
      d.layout[`AH${n}`] = { at: [x, 170] };
      d.layout[`T${n}`] = { at: [x, 300] };
      d.wires.push({ id: `a${n}`, ends: ['B', `AH${n}.t1`] }, { id: `b${n}`, ends: [`AH${n}.t2`, `T${n}.t1`], params: { size: '3×95' } });
    });
    return d;
  };

  it('high voltage: like the panel beside it, without ratings', () => {
    const d = high();
    const m = compile(d);
    const offer = offerAt(d, m, 'B');
    expect(offer.mode).toBe('panel');
    expect(offer.like[0]).toMatch(/^AH/);
    const made = connect(d, m, 'B', offer.picks[0]);
    if ('error' in made) throw new Error(made.error);
    const fresh = made.diagram.elements.filter((e) => !d.elements.some((x) => x.id === e.id));
    expect(fresh.map((e) => e.kind).sort()).toEqual(['breaker', 'transformer-2w']);
    for (const e of fresh) {
      expect(e.params?.In).toBeUndefined();
      expect(e.params?.S).toBeUndefined();
      expect(e.autoParams).toBeUndefined();
    }
    const wires = made.diagram.wires!.filter((w) => !d.wires!.some((x) => x.id === w.id));
    expect(wires.length).toBeGreaterThan(0);
    expect(wires.every((w) => w.params?.size === undefined && !w.autoParams)).toBe(true);
  });

  it('a string from the input of an inverter', () => {
    const d: DiagramFile = { version: '1', elements: [{ id: 'INV', kind: 'inverter' }], layout: { INV: { at: [300, 300] } } };
    const m = compile(d);
    const spot = spotsOf(d, m).find((s) => s.id.startsWith('INV.'))!;
    expect(offerAt(d, m, spot.id).mode).toBe('dc');
    const made = connect(d, m, spot.id, { type: 'dc', source: 'pv' });
    if ('error' in made) throw new Error(made.error);
    expect(made.diagram.elements.some((e) => e.kind === 'pv')).toBe(true);
    const after = compile(made.diagram);
    const pv = made.diagram.elements.find((e) => e.kind === 'pv')!;
    expect([...after.nodes.values()].some((n) => n.terminals.some((t) => t.startsWith(`${pv.id}.`)))).toBe(true);
    expect(made.diagram.elements.every((e) => !e.autoParams)).toBe(true);
  });

  it('a string like the one there: says so, with a name of its own, clear of the other', () => {
    const d: DiagramFile = {
      version: '1',
      elements: [
        { id: 'INV', kind: 'inverter' },
        { id: 'S1', kind: 'dc-disconnector', name: 'DC Disconnect' },
        { id: 'PV1', kind: 'pv', name: 'Rooftop PV 6.5 kWp', params: { P: 6.5 } },
      ],
      wires: [{ id: 'a', ends: ['INV.t_dc', 'S1.t2'] }, { id: 'b', ends: ['S1.t1', 'PV1.t_dc'] }],
      layout: { INV: { at: [400, 400] }, S1: { at: [400, 300] }, PV1: { at: [400, 200] } },
    };
    const m = compile(d);
    const spot = spotsOf(d, m).find((s) => s.id.startsWith('INV.'))!;
    const made = connect(d, m, spot.id, { type: 'dc', source: 'pv' });
    if ('error' in made) throw new Error(made.error);
    expect(made.copied).toBe(true);
    const fresh = made.diagram.elements.filter((e) => made.ids.includes(e.id));
    expect(fresh.map((e) => e.name).sort()).toEqual(['DC Disconnect 2', 'Rooftop PV 2 6.5 kWp']);
    const labels = elementLabelBoxes(compile(made.diagram));
    for (const id of made.ids) for (const other of ['S1', 'PV1']) {
      const [a, b] = [labels.get(id)!, labels.get(other)!];
      expect(a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2).toBe(false);
    }
  });

  it('American: 120 V on one pole, 240 V on two, three phases', () => {
    const d = board([[1, 1, 'L1']], { un: 0.208, ansi: true });
    const { added, diagram } = add(d, { kind: 'luminaire', kw: 1.2 }, { kind: 'heater', kw: 4.5 }, { kind: 'load', kw: 15 });
    expect(added.map((a) => Number(at(diagram, a.deviceId).params!.poles))).toEqual([1, 2, 3]);
    expect(added.map((a) => at(diagram, a.deviceId).params!.In)).toEqual([15, 30, expect.any(Number)]);
  });
});

it('an old drawing stays as it is, and prints nothing new', () => {
  const d = board([[1, 1], [3, 1], [9, 3]]);
  expect(resizeAuto(d)).toBe(d);
  expect(main(d).spread).toBe('even');
  expect(JSON.stringify(compile(d).buses.get('B'))).not.toContain('Ks');
});

describe('a sub-board, its feeder and its busbar factor', () => {
  interface Sub { loads: Element[]; devices?: Record<string, ParamValue>[]; ks?: number; ansi?: boolean; main?: number; dy?: number; by?: 'arrows' | 'fedFrom'; mainKs?: number; beside?: number }
  /** B on one sheet, feeder P with an automatic breaker and cable, S on the
   *  next sheet, `dy` lower than B. */
  const sub = ({ loads, devices = [], ks, ansi, main = 400, dy = 0, by = 'fedFrom', mainKs, beside }: Sub): DiagramFile => {
    const g = new Drawing();
    const [a, b] = [g.sheet('Main'), g.sheet('Sub')];
    g.d.meta = ansi ? { symbolStandard: 'ansi' } : {};
    const Un = ansi ? 0.48 : 0.4;
    g.put({ id: 'G', kind: 'grid-source' }, a, 100, 0)
      .put({ id: 'Q0', kind: 'breaker', params: { In: main, poles: 3 } }, a, 100, 100)
      .bus('B', a, 300, 200, 400, { Un, ...(mainKs ? { demand: mainKs } : {}) })
      .wire('G.t_bottom', 'Q0.t1').wire('Q0.t2', 'B')
      .put({ id: 'P', kind: 'breaker', params: { poles: 3 }, autoParams: ['In'] }, a, 200, 300)
      .wire('B', 'P.t1');
    if (beside) g.feeders('B', a, 350, 200, [{ id: 'X', In: 100, kw: beside }]);
    g.put({ id: 'M', kind: 'load-switch', params: { poles: 3 }, ...(by === 'fedFrom' ? { fedFrom: 'P' } : {}) }, b, 200, 100)
      .bus('S', b, 300, 200 + dy, 400, ks ? { demand: ks } : {})
      .wire('M.t2', 'S');
    if (by === 'arrows') {
      g.put({ id: 'OUT', kind: 'continuation-out', name: 'S' }, a, 200, 400).wire('P.t2', 'OUT.t1');
      g.put({ id: 'IN', kind: 'continuation-in', name: 'S' }, b, 200, 40).wire('IN.t1', 'M.t1');
    }
    g.feeders('S', b, 100, 200 + dy, loads.map((load, i) => ({ id: `K${i}`, load, device: { params: devices[i] ?? { poles: 3 } } })));
    return g.d;
  };
  const load = (kw: number, more: Record<string, ParamValue> = {}): Element => ({ id: '', kind: 'load', params: { P: kw / 1000, cosphi: 1, ...more } });
  const strip = (list: Element[]) => list.map(({ id: _id, ...e }) => e as Element);
  const level = (d: DiagramFile, of: string, id: string) => supplyPath(d, compile(d), of).routes[0].levels.find((l) => l.id === id)!;
  const feeder = (d: DiagramFile) => at(resizeAuto(d), 'P').params!.In;
  const one = (phase: string) => ({ poles: 1, phase });

  it('is sized by its heaviest line', () => {
    const d = sub({ loads: strip([load(7), load(7), load(7), load(2)]), devices: [one('L1'), one('L1'), one('L1'), one('L2')] });
    // 3 × 7 kW / 230 V = 91.3 A on L1; evenly spread it would be 33.2 A.
    expect(feeder(d)).toBe(100);
    const sized = resizeAuto(d);
    expect(sizingOf(sized, compile(sized), 'P')).toMatchObject({ amps: expect.closeTo(91.3, 1), designAmps: expect.closeTo(91.3, 1), warnings: [] });
    expect(level(sized, 'L-K0', 'P')).toMatchObject({ amps: expect.closeTo(91.3, 1), line: 'L1', over: false });
    // One of them does not say its phase: an even spread is all there is.
    const { phase: _phase, ...open } = one('L1');
    expect(feeder(sub({ loads: strip([load(7), load(7), load(7), load(2)]), devices: [one('L1'), one('L1'), open, one('L2')] }))).toBe(40);
  });
  it('a three-phase motor beside single-phase heaters: each with its own margin, on the line', () => {
    const motor = { kind: 'async-motor', params: { P: 7.5 } } as unknown as Element;
    const d = sub({ loads: [motor, ...strip([load(4)])], devices: [{ poles: 3 }, one('L2')] });
    // 7.5 kW / 0.9 × 1.25 / (√3 × 400 V) = 15.04 A, and 4 kW / 230 V = 17.39 A.
    expect(sizingOf(d, compile(d), 'P')).toMatchObject({ amps: expect.closeTo(29.42, 1), designAmps: expect.closeTo(32.43, 1) });
    expect(feeder(d)).toBe(40);
  });
  it('its factor and that of the main busbar both count, wherever it is drawn', () => {
    for (const by of ['arrows', 'fedFrom'] as const) for (const dy of [0, 60, 300]) {
      const d = sub({ loads: strip([load(20), load(20)]), ks: 0.8, mainKs: 0.9, beside: 40, dy, by });
      // (40 × 0.8 + 40) × 0.9 = 64.8 kW
      expect(level(d, 'L-K0', 'Q0').amps, `${by} ${dy}`).toBeCloseTo(64.8 / 0.4 / Math.sqrt(3), 2);
      expect(level(d, 'L-K0', 'Q0').factors).toEqual({ loads: false, bars: [[0.9, 0.8]] });
      expect(level(d, 'L-K0', 'P').amps).toBeCloseTo(32 / 0.4 / Math.sqrt(3), 2);
    }
  });
  it('never carries less than its largest load', () => {
    // Together 24 kW × 0.5 = 12 kW, and one of them takes 20.
    const d = sub({ loads: strip([load(20), load(4)]), ks: 0.5, mainKs: 0.5 });
    const full = 20 / 0.4 / Math.sqrt(3);
    expect(level(d, 'L-K0', 'P').amps).toBeCloseTo(full, 2);
    // Nor a level further up, where only this board hangs.
    expect(level(d, 'L-K0', 'Q0').amps).toBeCloseTo(full, 2);
    expect(feeder(d)).toBe(32);
    // One load has nothing to be simultaneous with, and no factor is named.
    const single = sub({ loads: strip([load(20)]), ks: 0.5 });
    expect(level(single, 'L-K0', 'P')).toMatchObject({ amps: expect.closeTo(full, 2) });
    expect(level(single, 'L-K0', 'P').factors).toBeUndefined();
    // On a line: 2 × 3 kW × 0.4 is less than one of 3 kW, 13.04 A.
    const lines = sub({ loads: strip([load(3), load(3), load(3)]), devices: [one('L1'), one('L1'), one('L2')], ks: 0.4 });
    expect(level(lines, 'L-K0', 'P').amps).toBeCloseTo(3000 / 230, 1);
  });
  it('a load with a factor of its own keeps it in the current, and the feeder still carries that load in full', () => {
    const d = sub({ loads: strip([load(30, { demand: 0.5 })]) });
    // 15 kW flow, 21.7 A; 30 kW may, 43.3 A.
    expect(level(d, 'L-K0', 'P')).toMatchObject({ amps: expect.closeTo(21.65, 1), factors: { loads: true, bars: [] } });
    expect(feeder(d)).toBe(50);
    expect(sizingOf(d, compile(d), 'P')).toMatchObject({ amps: expect.closeTo(21.65, 1), designAmps: expect.closeTo(43.3, 1) });
  });
  it('health, trace and drawing give one number', () => {
    for (const by of ['arrows', 'fedFrom'] as const) {
      const d = sub({ loads: strip([load(20), load(20)]), ks: 0.8, mainKs: 0.9, beside: 40, by });
      d.elements.push({ id: 'T', kind: 'transformer-2w', params: { S: 0.1 } });
      d.layout!.T = { at: [100, 50] };
      d.wires = d.wires!.flatMap((w) => (w.id === 'G.t_bottom>Q0.t1' ? [{ id: 't1', ends: ['G.t_bottom', 'T.t1'] as [string, string] }, { id: 't2', ends: ['T.t2', 'Q0.t1'] as [string, string] }] : [w]));
      const kw = Object.fromEntries(checkHealth(d, compile(d)).loads.map((l) => [l.targetId, Number(l.knownKW.toFixed(3))]));
      expect(kw, by).toEqual({ B: 64.8, S: 32, T: 64.8 });
      expect(level(d, 'L-K0', 'T').kva).toBeCloseTo(64.8, 3);
    }
  });
  it('without factors and links the drawing check counts as it always did', () => {
    const d = board([[10, 3], [10, 3]]);
    d.elements.push({ id: 'Q9', kind: 'breaker', state: { open: true }, params: { poles: 3 } }, { id: 'L9', kind: 'load', params: { P: 0.005, cosphi: 1 } });
    d.wires!.push({ id: 'a9', ends: ['B', 'Q9.t1'] }, { id: 'b9', ends: ['Q9.t2', 'L9.t_top'] });
    Object.assign(d.layout!, { Q9: { at: [500, 260] }, L9: { at: [500, 380] } });
    const kw = (x: DiagramFile) => checkHealth(x, compile(x)).loads.find((l) => l.targetId === 'B')!.knownKW;
    // Through the open switch as well: old files keep their figures.
    expect(kw(d)).toBeCloseTo(25);
    // With a factor the check goes by the switches, like the trace.
    expect(kw({ ...d, buses: d.buses!.map((b) => ({ ...b, params: { ...b.params, demand: 0.9 } })) })).toBeCloseTo(18);
  });
});

describe('the main switch is compared with what it would be chosen for', () => {
  const kind = (d: DiagramFile, to: string): DiagramFile => ({ ...d, elements: d.elements.map((e) => (e.kind === 'load' ? { ...e, kind: to, params: { P: Number(e.params!.P) * 1000 } } : e)), wires: d.wires!.map((w) => ({ ...w, ends: w.ends.map((x) => x.replace('.t_top', '.t1')) as typeof w.ends })) });
  it('motors with their losses, and that it is the margin', () => {
    const d = kind(board([[15, 3], [15, 3], [15, 3], [15, 3]], { main: 100 }), 'async-motor');
    // 4 × 24.06 A = 96.2 A, × 1.25 = 120.3 A.
    const o = over(d)!;
    expect(o).toMatchObject({ next: 125, because: 'motor', amps: expect.closeTo(96.2, 1), level: { withMargin: expect.closeTo(120.3, 1) } });
    const en = ((k: LocaleKey, p?: Record<string, string | number>) => t(k, p)) as never;
    expect(overText(en, ((x: number) => String(x)) as never, o.level, 'Main switch')).toContain('120.3 A');
    expect(over(withRating(d, 'Q1', 125))).toBeNull();
    // The drawing check has no part in it.
    expect(checkHealth(d, compile(d)).issues.filter((i) => i.targets.includes('Q1'))).toEqual([]);
  });
  it('125 % on an American drawing', () => {
    const d = board([[35, 3], [35, 3]], { main: 100, un: 0.48, ansi: true });
    // 70 kW / (√3 × 480 V) = 84.2 A, × 1.25 = 105.2 A.
    expect(over(d)).toMatchObject({ next: 110, because: 'continuous', level: { withMargin: expect.closeTo(105.2, 1) } });
    expect(over(withRating(d, 'Q1', 110))).toBeNull();
  });
  it('says where a rating is enough only by the factors, and which they are', () => {
    const d = board([[11, 3], [11, 3], [11, 3]], { bus: { demand: 0.7 } });
    // 33 kW are 47.6 A, × 0.7 = 33.3 A on 40 A.
    const [route] = supplyPath(d, compile(d), 'L1').routes;
    const l = route.levels.find((x) => x.id === 'Q1')!;
    expect(l).toMatchObject({ over: false, byFactors: true, factors: { loads: false, bars: [[0.7]] } });
    const enough = board([[5, 3], [5, 3]], { bus: { demand: 0.7 } });
    expect(supplyPath(enough, compile(enough), 'L1').routes[0].levels.find((x) => x.id === 'Q1')).not.toHaveProperty('byFactors');
  });
});

it('factors as they were entered, not their product', () => {
  const en = ((k: LocaleKey, p?: Record<string, string | number>) => t(k, p)) as never;
  const said = (bars: number[][], loads = false) => factorText(en, ((x: number) => String(x)) as never, { factors: { loads, bars } } as never);
  expect(said([[0.9, 0.8]])).toContain('0.9 × 0.8');
  expect(said([[0.9, 0.8], [0.9, 0.7]], true)).toContain('0.9 × 0.8 / 0.9 × 0.7');
});

it('a stored factor is read where it can be only one thing', () => {
  for (const [v, f] of [[0.5, 0.5], ['0.5', 0.5], ['0,5', 0.5], ['50%', 0.5], ['50 %', 0.5], ['.5', 0.5], [1, 1], ['100%', 1]] as const) expect(readFactor(v), String(v)).toBe(f);
  for (const v of [80, '80', 0, -1, 1.5, '1.5', '150%', 'half', '0.5/0.8']) expect(readFactor(v), String(v)).toBeNull();
  for (const v of [undefined, '', ' ']) expect(readFactor(v)).toBeUndefined();
  const d = board([[11, 3], [11, 3]], { bus: { demand: 80 } });
  // Counts as 1.
  expect(main(d).amps).toBeCloseTo(22 / 0.4 / Math.sqrt(3), 2);
});

it('a busbar drawn as a symbol has its factor once', () => {
  const g = new Drawing();
  g.d.sheets = undefined;
  g.put({ id: 'G', kind: 'grid-source' }, 0, 100, 0).put({ id: 'Q0', kind: 'breaker', params: { In: 63, poles: 3 } }, 0, 100, 100)
    .put({ id: 'BB', kind: 'busbar', params: { Un: 0.4, demand: 0.5 } }, 0, 100, 200);
  const pins = libraryById.busbar.terminals.map((x) => `BB.${x.id}`);
  g.wire('G.t_bottom', 'Q0.t1').wire('Q0.t2', pins[0]);
  for (const i of [1, 2]) {
    g.put({ id: `F${i}`, kind: 'breaker', params: { In: 63, poles: 3 } }, 0, 100 * i, 300).put({ id: `L${i}`, kind: 'load', params: { P: 0.02, cosphi: 1 } }, 0, 100 * i, 400);
    g.wire(pins[i % pins.length], `F${i}.t1`).wire(`F${i}.t2`, `L${i}.t_top`);
  }
  // 40 kW × 0.5 = 20 kW, as much as the largest of the two.
  expect(supplyPath(g.d, compile(g.d), 'L1').routes[0].levels.find((l) => l.id === 'Q0')!.amps).toBeCloseTo(20 / 0.4 / Math.sqrt(3), 2);
});

describe('the first circuit of a busbar', () => {
  /** A busbar and nothing else. */
  const empty = (un: number | undefined, ansi = false, name?: string): DiagramFile => ({
    version: '1',
    ...(ansi ? { meta: { symbolStandard: 'ansi' as const } } : {}),
    elements: [],
    buses: [{ id: 'B', ...(name ? { name } : {}), ...(un ? { params: { Un: un } } : {}), layout: { at: [400, 200], span: 300 } }],
  });
  it.each([
    [0.4, false, { In: 20, tripCurve: 'C', poles: 1 }, /2\.5/],
    [0.23, false, { In: 20, tripCurve: 'C', poles: 1 }, /2\.5/],
    [0.208, true, { poles: 2 }, /#1[02]/],
    [0.48, true, { poles: 2 }, /#1[024]/],
  ])('is sized by the voltage of the busbar alone: %s kV', (un, ansi, params, size) => {
    const { diagram, added } = add(empty(un, ansi), { kind: 'load', name: 'Air conditioner', kw: 3.5, metres: 18 }, { kind: 'heater', kw: 9 });
    expect(added).toHaveLength(2);
    for (const a of added) {
      expect(at(diagram, a.deviceId).params!.In).toBeGreaterThan(0);
      expect(cable(diagram, a.wireId).params!.size).toBeTruthy();
    }
    expect(at(diagram, added[0].deviceId)).toMatchObject({ name: 'F1', params });
    expect(at(diagram, added[1].deviceId).name).toBe('F2');
    expect(cable(diagram, added[0].wireId).params!.size).toMatch(size);
    expect(supplyIndex(empty(un, ansi), compile(empty(un, ansi))).kvAt('B')).toBe(un);
  });
  it('a new breaker has a name also where those beside it have none; those stay as they are', () => {
    const d = board([[1, 1], [2, 1]]);
    for (const e of d.elements) delete e.name;
    d.elements = d.elements.map((e) => (e.id.startsWith('F') ? { ...e, id: e.id.replace('F', 'feeder-') } : e));
    const swap = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/^F/, 'feeder-'), v]));
    d.layout = swap(d.layout!) as never;
    d.wires = d.wires!.map((w) => ({ ...w, ends: w.ends.map((e) => e.replace(/^F/, 'feeder-')) as never }));
    const { diagram, added } = add(d, { kind: 'load', kw: 2 });
    expect(at(diagram, added[0].deviceId).name).toBeTruthy();
    expect(diagram.elements.filter((e) => !e.name).map((e) => e.id)).toEqual(expect.arrayContaining(['Q1', 'feeder-1', 'feeder-2']));
  });
});
