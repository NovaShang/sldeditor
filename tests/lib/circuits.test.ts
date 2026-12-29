/** Circuits of a board: the list, one more, and two changing places. */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health';
import { CIRCUIT_LOADS, circuitOf, listCircuits, moveCircuit, planCircuit, takesPower, type NewCircuit } from '../../src/lib/circuits';
import { libraryById } from '../../src/element-library';
import type { DiagramFile, Element, ParamValue, Wire } from '../../src/model';

const wire = (a: string, b: string, more: Partial<Wire> = {}): Wire => ({ id: `${a}-${b}`, ends: [a, b], ...more });
const list = (d: DiagramFile) => listCircuits(d, compile(d));
const ids = (d: DiagramFile, busId = 'B1') => list(d).filter((c) => c.busId === busId).map((c) => c.id);
const move = (d: DiagramFile, id: string, dir: -1 | 1) => moveCircuit(d, compile(d), id, dir);
const plan = (d: DiagramFile, spec: Partial<NewCircuit> = {}) => {
  const r = planCircuit(d, compile(d), { loadKind: 'luminaire', name: 'Lights', ...spec });
  if ('error' in r) throw new Error(r.error);
  return r;
};
/** What is wired to what, however it is drawn. */
const nets = (d: DiagramFile) => [...compile(d).nodes.values()].map((n) => [...n.terminals].sort().join(' ')).sort();
const warnings = (d: DiagramFile) => checkHealth(d, compile(d)).issues.filter((i) => i.severity !== 'info').map((i) => i.id);

/** Grid, main breaker, and four circuits 80 apart on a level bus. */
function board(): DiagramFile {
  const elements: Element[] = [{ id: 'GRID1', kind: 'grid-source' }, { id: 'QF0', kind: 'breaker', name: 'Main' }];
  const layout: DiagramFile['layout'] = { GRID1: { at: [200, 0] }, QF0: { at: [200, 60] } };
  const wires = [wire('GRID1.t_bottom', 'QF0.t1'), wire('QF0.t2', 'B1')];
  const loads: [string, string, Record<string, ParamValue>, string][] = [
    ['load', 't_top', { P: 0.03 }, 'Chiller'],
    ['async-motor', 't3', { P: 11, In: 21 }, 'Pump'],
    ['load', 't_top', { P: 0.0055 }, 'Oven'],
    ['load', 't_top', {}, 'Spare'],
  ];
  loads.forEach(([kind, pin, params, name], i) => {
    const [q, l, x] = [`QF${i + 1}`, `L${i + 1}`, 80 + i * 80];
    elements.push({ id: q, kind: 'breaker', name: `F${i + 1}`, params: { In: 63, tripCurve: 'C', poles: 3 } }, { id: l, kind, name, params });
    layout[q] = { at: [x, 150] };
    layout[l] = { at: kind === 'load' ? [x, 250] : [x + 30, 310] };
    wires.push(wire('B1', `${q}.t1`), wire(`${q}.t2`, `${l}.${pin}`));
  });
  return {
    version: '1',
    meta: { wireRouting: 'around' },
    elements,
    layout,
    wires,
    buses: [{ id: 'B1', name: 'MDB', params: { Un: 0.4 }, layout: { at: [200, 100], span: 300 } }],
  };
}

describe('listCircuits', () => {
  it('lists the feeders along the bus, without the supply', () => {
    const d = board();
    d.wires = d.wires!.map((w) => (w.id === 'QF1.t2-L1.t_top' ? { ...w, params: { cable: 'YJV', size: '5×10 mm²' } } : w));
    const all = list(d);
    expect(all.map((c) => c.id)).toEqual(['QF1', 'QF2', 'QF3', 'QF4']);
    expect(all[0]).toEqual({
      id: 'QF1',
      busId: 'B1',
      busName: 'MDB',
      ids: ['QF1', 'L1'],
      wireIds: ['B1-QF1.t1', 'QF1.t2-L1.t_top'],
      device: { id: 'QF1', name: 'F1', rating: 'C63 3P' },
      load: 'Chiller',
      loadIds: ['L1'],
      power: { kw: 30, text: '30kW' },
      current: { amps: 43.3, computed: true },
      cable: 'YJV 5×10 mm²',
      phases: 3,
      problem: false,
      issueIds: [],
    });
    expect(all[1].current).toEqual({ amps: 21, computed: false });
    expect(all[3].power).toBeUndefined();
    expect(all[3].current).toBeUndefined();
  });

  it('counts a fork as one circuit', () => {
    const d = board();
    d.elements.push({ id: 'L9', kind: 'load', name: 'Fan', params: { P: 0.002 } });
    d.layout!.L9 = { at: [340, 250] };
    d.junctions = [{ id: 'J1', layout: { at: [320, 200] } }];
    d.elements.find((e) => e.id === 'L4')!.params = { P: 0.001 };
    d.wires = [...d.wires!.filter((w) => w.id !== 'QF4.t2-L4.t_top'), wire('QF4.t2', 'J1'), wire('J1', 'L4.t_top'), wire('J1', 'L9.t_top')];
    const c = list(d)[3];
    expect(c.ids).toEqual(['QF4', 'J1', 'L4', 'L9']);
    expect(c.load).toBe('Spare, Fan');
    expect(c.power?.kw).toBe(3);
    expect(c.current).toBeUndefined();
    expect(list(d)).toHaveLength(4);
  });

  it('ends at a bus further down, which has its own', () => {
    const d = board();
    d.elements = d.elements.filter((e) => e.id !== 'L4').concat({ id: 'QF9', kind: 'breaker' });
    d.layout = { ...d.layout, QF9: { at: [320, 450] } };
    delete d.layout.L4;
    d.buses!.push({ id: 'B2', name: 'Sub', layout: { at: [320, 400], span: 100 } });
    d.wires = [...d.wires!.filter((w) => !w.id.endsWith('L4.t_top')), wire('QF4.t2', 'B2'), wire('B2', 'QF9.t1')];
    expect(list(d).map((c) => [c.busId, c.id, c.load])).toEqual([
      ['B1', 'QF1', 'Chiller'],
      ['B1', 'QF2', 'Pump'],
      ['B1', 'QF3', 'Oven'],
      ['B1', 'QF4', 'Sub'],
      ['B2', 'QF9', undefined],
    ]);
  });

  it('leaves the incoming switch out when no supply is drawn', () => {
    const d = board();
    d.elements = d.elements.filter((e) => e.id !== 'GRID1');
    d.wires = d.wires!.slice(1);
    delete d.layout!.GRID1;
    expect(ids(d)).toEqual(['QF1', 'QF2', 'QF3', 'QF4']);
  });

  it('leaves out earth and neutral bars, and circuit diagrams', () => {
    const d = board();
    d.buses!.push({ id: 'PE', name: 'PE', layout: { at: [200, 400], span: 300 } });
    d.wires!.push(wire('L2.t1', 'PE'));
    expect(ids(d)).toEqual(['QF1', 'QF2', 'QF3', 'QF4']);
    expect(ids(d, 'PE')).toEqual([]);
    d.meta = { ...d.meta, diagramType: 'circuit' };
    expect(list(d)).toEqual([]);
  });

  it('marks circuits the drawing check has something to say about', () => {
    const d = board();
    d.elements.find((e) => e.id === 'QF1')!.params = { In: 16 };
    const m = compile(d);
    const { issues } = checkHealth(d, m);
    const all = listCircuits(d, m, issues);
    expect(all.map((c) => c.problem)).toEqual([true, false, false, false]);
    expect(all[0].issueIds).toEqual(['rating-below-load:QF1']);
  });

  it('gives the page', () => {
    const d = board();
    d.sheets = [{ id: 'S1', paper: 'a4', orientation: 'landscape', at: [-50, -50] }];
    expect(list(d)[0].sheetIndex).toBe(0);
  });
});

/** Two sections with a coupler between them. */
function sections(): DiagramFile {
  const elements: Element[] = [];
  const layout: DiagramFile['layout'] = {};
  const wires: Wire[] = [];
  for (const [bus, x] of [['B1', 0], ['B2', 400]] as const) {
    elements.push({ id: `G${bus}`, kind: 'grid-source' });
    layout[`G${bus}`] = { at: [x + 100, 40] };
    wires.push(wire(`G${bus}.t_bottom`, bus));
    for (const i of [1, 2]) {
      const [q, l] = [`Q${bus}${i}`, `L${bus}${i}`];
      elements.push({ id: q, kind: 'breaker' }, { id: l, kind: 'load' });
      layout[q] = { at: [x + 40 + i * 60, 150] };
      layout[l] = { at: [x + 40 + i * 60, 250] };
      wires.push(wire(bus, `${q}.t1`), wire(`${q}.t2`, `${l}.t_top`));
    }
  }
  elements.push({ id: 'QC', kind: 'breaker', name: 'Coupler' });
  layout.QC = { at: [300, 100], rot: 270 };
  wires.push(wire('B1', 'QC.t1'), wire('QC.t2', 'B2'));
  return {
    version: '1',
    meta: { wireRouting: 'around' },
    elements,
    layout,
    wires,
    buses: [
      { id: 'B1', layout: { at: [100, 100], span: 200 } },
      { id: 'B2', layout: { at: [500, 100], span: 200 } },
    ],
  };
}

describe('two sections and a coupler', () => {
  it('does not list the coupler', () => {
    expect(list(sections()).map((c) => c.id)).toEqual(['QB11', 'QB12', 'QB21', 'QB22']);
  });

  it('nor when only one of them has a supply', () => {
    const d = sections();
    d.elements = d.elements.filter((e) => e.id !== 'GB2');
    d.wires = d.wires!.filter((w) => !w.id.startsWith('GB2'));
    delete d.layout!.GB2;
    expect(list(d).map((c) => c.id)).toEqual(['QB11', 'QB12', 'QB21', 'QB22']);
  });

  it('adds to the first at its free end, not through the coupler', () => {
    const { diagram, ids: added } = plan(sections(), { busId: 'B1' });
    expect(diagram.layout![added[0]].at[0]).toBeLessThan(100);
    expect(ids(diagram)).toHaveLength(3);
    expect(ids(diagram, 'B2')).toHaveLength(2);
    expect(warnings(diagram)).toEqual([]);
  });
});

describe('planCircuit', () => {
  it('goes on with the row', () => {
    const before = board();
    const { diagram, ids: added, busId, dropped } = plan(before, { powerKw: 1.2 });
    const [q, l] = added.map((id) => diagram.elements.find((e) => e.id === id)!);
    expect(busId).toBe('B1');
    expect(dropped).toEqual([]);
    expect(q).toEqual({ id: 'QF5', kind: 'breaker', name: 'F5', params: { poles: 3 } });
    expect(l).toMatchObject({ kind: 'luminaire', name: 'Lights', params: { P: 1.2 } });
    expect(diagram.layout![q.id].at).toEqual([400, 150]);
    // Its pin on the row of the other loads' pins.
    expect(diagram.layout![l.id].at).toEqual([400, 230]);
    expect(diagram.buses![0].layout).toEqual({ at: [240, 100], span: 380 });
    expect(ids(diagram)).toEqual(['QF1', 'QF2', 'QF3', 'QF4', 'QF5']);
    const net = nets(before).map((n) => (n.startsWith('B1 ') ? `${n} QF5.t1`.split(' ').sort().join(' ') : n));
    expect(nets(diagram)).toEqual([...net, `${l.id}.t_top QF5.t2`].sort());
    expect(warnings(diagram)).toEqual([]);
  });

  it('stores power in the unit of the load, and says what has no place', () => {
    const a = plan(board(), { loadKind: 'load', powerKw: 45, lengthM: 30 });
    expect(a.diagram.elements.at(-1)!.params).toEqual({ P: 0.045 });
    expect(a.dropped).toEqual([]);
    expect(a.diagram.wires!.filter((w) => w.params?.length === 30)).toHaveLength(1);
    expect(plan(board(), { loadKind: 'panelboard', powerKw: 45 }).dropped).toEqual(['powerKw']);
  });

  it('copies the kind of device', () => {
    const d = board();
    for (const e of d.elements) if (/^QF[1-4]$/.test(e.id)) Object.assign(e, { kind: 'fuse', params: {} });
    const { diagram, ids: [q] } = plan(d);
    expect(diagram.elements.find((e) => e.id === q)!.kind).toBe('fuse');
  });

  it('steps past what is there', () => {
    const d = board();
    d.annotations = [{ id: 'a1', at: [390, 180], text: 'Notes' }];
    const { diagram, ids: [q] } = plan(d);
    expect(diagram.layout![q].at[0]).toBeGreaterThan(400);
    expect(warnings(diagram)).toEqual([]);
  });

  it('does not take ratings for numbers', () => {
    const d = board();
    ['C10', 'C16', 'C20', 'C32'].forEach((name, i) => { d.elements.find((e) => e.id === `QF${i + 1}`)!.name = name; });
    const { diagram, ids: [q] } = plan(d);
    // A name of its own all the same: checks and lists go by it.
    expect(diagram.elements.find((e) => e.id === q)).toMatchObject({ id: 'F1', name: 'F1' });
  });

  it('starts on an empty bus', () => {
    const d: DiagramFile = { version: '1', elements: [], buses: [{ id: 'B1', layout: { at: [200, 100], span: 300 } }] };
    let { diagram } = plan(d);
    expect(warnings(diagram)).toEqual([]);
    expect(list(diagram)).toHaveLength(1);
    expect(diagram.buses![0].layout).toEqual({ at: [200, 100], span: 300 });
    diagram = plan(diagram).diagram;
    expect(list(diagram).map((c) => c.device?.name)).toEqual(['F1', 'F2']);
    expect(diagram.elements.filter((e) => e.kind === 'breaker').map((e) => e.name)).toEqual(['F1', 'F2']);
    expect(warnings(diagram)).toEqual([]);
  });

  it('has nothing to hang one on without a bus', () => {
    const d: DiagramFile = { version: '1', elements: [] };
    expect(planCircuit(d, compile(d), { loadKind: 'load', name: '' })).toEqual({ error: 'no-bus' });
    expect(planCircuit(board(), compile(board()), { busId: 'QF1', loadKind: 'load', name: '' })).toEqual({ error: 'no-bus' });
  });

  it('draws every load it offers with its supply pin over the tap', () => {
    for (const loadKind of CIRCUIT_LOADS) {
      expect(libraryById[loadKind], loadKind).toBeDefined();
      const { diagram } = plan(board(), { loadKind });
      expect(warnings(diagram), loadKind).toEqual([]);
      const cable = compile(diagram).wireRenders.get(diagram.wires!.at(-1)!.id)!.path;
      expect(new Set(cable.map((p) => p[0])).size, loadKind).toBe(1);
    }
    expect(CIRCUIT_LOADS.filter((k) => !takesPower(k))).toEqual(['panelboard']);
  });
});

/** An upright bus with circuits to the right. */
const upright = (side: 1 | -1 = 1): DiagramFile => ({
  version: '1',
  meta: { wireRouting: 'around' },
  elements: [1, 2, 3].flatMap((i) => [{ id: `QF${i}`, kind: 'breaker' }, { id: `L${i}`, kind: 'load' }]),
  buses: [{ id: 'B1', layout: { at: [100, 200], span: 200, rot: 90 } }],
  layout: Object.fromEntries(
    [1, 2, 3].flatMap((i) => [
      [`QF${i}`, { at: [100 + side * 50, 60 + i * 60], rot: side > 0 ? 270 : 90 }],
      [`L${i}`, { at: [100 + side * 150, 60 + i * 60], rot: side > 0 ? 270 : 90 }],
    ]),
  ),
  wires: [1, 2, 3].flatMap((i) => [wire('B1', `QF${i}.t1`), wire(`QF${i}.t2`, `L${i}.t_top`)]),
});

describe('an upright bus', () => {
  it.each([1, -1] as const)('adds below, on side %i', (side) => {
    const { diagram, ids: [q, l] } = plan(upright(side));
    expect(diagram.layout![q]).toEqual({ at: [100 + side * 50, 300], rot: side > 0 ? 270 : 90 });
    expect(diagram.layout![l].at[1]).toBe(300);
    expect(ids(diagram)).toEqual(['QF1', 'QF2', 'QF3', q]);
    expect(diagram.buses![0].layout!.rot).toBe(90);
    expect(warnings(diagram)).toEqual([]);
  });

  it('swaps', () => {
    const d = move(upright(), 'L1', 1)!;
    expect(ids(d)).toEqual(['QF2', 'QF1', 'QF3']);
    expect(d.layout!.QF1.at).toEqual([150, 180]);
    expect(nets(d)).toEqual(nets(upright()));
  });

  it('draws the first one sideways when the bus is empty', () => {
    const { diagram } = plan({ version: '1', elements: [], buses: [{ id: 'B1', layout: { at: [100, 200], span: 200, rot: 90 } }] });
    const { path } = compile(diagram).wireRenders.get(diagram.wires![1].id)!;
    expect(path[0][1]).toBe(path[1][1]);
    expect(warnings(diagram)).toEqual([]);
  });
});

it('adds upwards where the circuits hang upwards', () => {
  const d = board();
  d.elements = d.elements.filter((e) => e.id !== 'GRID1' && e.id !== 'QF0' && e.id !== 'QF2' && e.id !== 'L2');
  d.wires = d.wires!.filter((w) => !/GRID1|QF0|QF2/.test(w.id));
  d.layout = Object.fromEntries(
    Object.entries(d.layout!).filter(([id]) => d.elements.some((e) => e.id === id)).map(([id, p]) => [id, { at: [p.at[0], 200 - p.at[1]], rot: 180 }]),
  );
  const { diagram, ids: [q] } = plan(d);
  expect(diagram.layout![q].at[1]).toBe(50);
  expect(diagram.layout![q].rot).toBe(180);
  expect(ids(diagram)).toHaveLength(4);
  expect(warnings(diagram)).toEqual([]);
});

describe('moveCircuit', () => {
  it('swaps two neighbours and keeps every connection', () => {
    const before = board();
    const d = move(before, 'L3', 1)!;
    expect(ids(d)).toEqual(['QF1', 'QF2', 'QF4', 'QF3']);
    expect(d.layout!.QF3.at).toEqual([320, 150]);
    expect(d.layout!.QF4.at).toEqual([240, 150]);
    expect(nets(d)).toEqual(nets(before));
    expect(move(d, 'QF3', -1)!.layout).toEqual(before.layout);
  });

  it('has nowhere to go at the ends, or for what is in no circuit', () => {
    expect(move(board(), 'QF1', -1)).toBeNull();
    expect(move(board(), 'QF4', 1)).toBeNull();
    expect(move(board(), 'QF0', 1)).toBeNull();
    expect(move(board(), 'B1', 1)).toBeNull();
  });

  it('takes along hand-drawn routes, joints and the notes beside it', () => {
    const d = board();
    d.junctions = [{ id: 'J1', layout: { at: [80, 200] } }];
    d.wires = [
      ...d.wires!.filter((w) => !/^QF1.t2/.test(w.id) && w.id !== 'B1-QF1.t1'),
      wire('B1', 'QF1.t1', { path: [[70, 100], [70, 115], [80, 115], [80, 130]] }),
      wire('QF1.t2', 'J1'),
      wire('J1', 'L1.t_top'),
    ];
    d.annotations = [
      { id: 'a1', at: [90, 270], text: 'Roof' },
      { id: 'a2', type: 'rect', at: [0, 80], size: [400, 300] },
    ];
    const next = move(d, 'J1', 1)!;
    expect(next.junctions![0].layout!.at).toEqual([160, 200]);
    expect(next.annotations!.map((a) => a.at)).toEqual([[170, 270], [0, 80]]);
    const path = compile(next).wireRenders.get('B1-QF1.t1')!.path;
    expect(path).toEqual([[150, 100], [150, 115], [160, 115], [160, 130]]);
    expect(nets(next)).toEqual(nets(d));
  });

  it('writes down places that auto-layout chose', () => {
    const { layout: _layout, ...d } = board();
    d.buses = [{ id: 'B1' }];
    const next = move(d, 'QF1', 1)!;
    expect(ids(next).slice(0, 2)).toEqual([ids(d)[1], ids(d)[0]]);
    expect(nets(next)).toEqual(nets(d));
  });

  it('gives a wide circuit the room it needs', () => {
    const d = board();
    // L1 and a second load 60 to its left.
    d.elements.push({ id: 'L9', kind: 'load' });
    d.junctions = [{ id: 'J1', layout: { at: [80, 200] } }];
    d.layout!.L9 = { at: [10, 250] };
    d.wires = [...d.wires!.filter((w) => !/^QF1.t2/.test(w.id)), wire('QF1.t2', 'J1'), wire('J1', 'L1.t_top'), wire('J1', 'L9.t_top')];
    const next = move(d, 'QF1', 1)!;
    expect(ids(next)).toEqual(['QF2', 'QF1', 'QF3', 'QF4']);
    expect(next.layout!.L9.at[0]).toBeGreaterThan(next.layout!.QF2.at[0] + 20);
    expect(nets(next)).toEqual(nets(d));
  });
});

it('finds the circuit of a load, a wire, and none for the supply', () => {
  const d = board();
  const m = compile(d);
  expect(circuitOf(d, m, 'L2')?.id).toBe('QF2');
  expect(circuitOf(d, m, 'B1-QF2.t1')?.id).toBe('QF2');
  expect(circuitOf(d, m, 'GRID1')).toBeNull();
});
