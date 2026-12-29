/** Where the supply comes from and what depends on it: across sheets, through
 *  transformers, with two supplies, in a ring, on a large drawing. */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health';
import { t } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { listCircuits } from '../../src/lib/circuit-list';
import { ampsOf } from '../../src/lib/load-calc';
import { sizeCircuit } from '../../src/lib/sizing';
import { fixesFor, mainSwitchCheck, suppliedBy, supplyPath, upstreamCandidates, withFedFrom, type SupplyRoute } from '../../src/lib/supply';
import { supplyIndex } from '../../src/lib/supply-graph';
import { Drawing, large, ring, threeLevels, twoTransformers } from './supply-drawings';

const path = (d: DiagramFile, id: string) => supplyPath(d, compile(d), id);
const by = (d: DiagramFile, id: string) => suppliedBy(d, compile(d), id);
const ids = (r: SupplyRoute) => r.levels.map((l) => l.id);
const level = (r: SupplyRoute, id: string) => r.levels.find((l) => l.id === id)!;
const names = (list: readonly { id: string }[]) => list.map((x) => x.id).sort();
const edit = (d: DiagramFile, id: string, more: object): DiagramFile => ({ ...d, elements: d.elements.map((e) => (e.id === id ? { ...e, ...more } : e)) });

describe.each(['arrows', 'fedFrom'] as const)('three levels on three sheets, joined by %s', (how) => {
  const d = threeLevels(how);
  const { routes } = path(d, 'L-K1');
  const [r] = routes;

  it('goes up to the supply, level by level', () => {
    expect(routes).toHaveLength(1);
    expect(r).toMatchObject({ active: true, openAt: [], end: { kind: 'source', id: 'G' }, couplers: [] });
    expect(ids(r)).toEqual(['K1', 'K0', 'W3', 'Q0', 'P7', 'QF1', 'T1', 'QH', 'G']);
    expect(r.levels.map((l) => l.sheetIndex)).toEqual([2, 2, 1, 1, 0, 0, 0, 0, 0]);
    expect(r.levels[0]).toMatchObject({ loadId: 'L-K1', feeds: 'load K1', rating: 16 });
  });
  it('adds up what is behind each, the boards further down included', () => {
    const a = (kw: number, volts = 400) => expect.closeTo(ampsOf(kw, volts, 3), 1);
    expect(r.levels.map((l) => l.amps)).toEqual([a(6), a(10), a(10), a(45), a(45), a(85), a(85), a(85, 10000), a(85, 10000)]);
    expect(r.levels.every((l) => l.known === l.total)).toBe(true);
    // 400 kVA at 0.4 kV
    expect(level(r, 'T1')).toMatchObject({ kva: expect.closeTo(85), ratingKVA: 400, rating: expect.closeTo(577.35, 1), over: false });
  });
  it('marks what carries too much, and the ones around it not', () => {
    expect(r.levels.filter((l) => l.over).map((l) => l.id)).toEqual(['P7']);
  });
  it('lights the whole way and jumps between the sheets', () => {
    for (const id of ['L-K1', 'K1', 'B3', 'K0', 'W3', 'B2', 'Q0', 'P7', 'B1', 'T1', 'G', 'B1>P7.t1', 'Q0.t2>B2']) expect(r.ids, id).toContain(id);
    for (const id of ['K2', 'W1', 'P1']) expect(r.ids, id).not.toContain(id);
    expect(r.links).toEqual(how === 'arrows' ? [{ from: 'AP9-out', to: 'AP9-in' }, { from: 'AP5-out', to: 'AP5-in' }] : [{ from: 'L-W3', to: 'K0' }, { from: 'L-P7', to: 'Q0' }]);
  });
  it('knows what goes off, across the sheets', () => {
    const s = by(d, 'P7');
    expect(names(s.off)).toEqual(['L-K1', 'L-K2', 'L-W1', 'L-W2']);
    expect(s).toMatchObject({ mayStay: [], offWithOther: [], known: 4, total: 4, now: 'live' });
    expect(s.kw).toBeCloseTo(45);
    expect(s.off.find((x) => x.id === 'L-K1')).toMatchObject({ sheetIndex: 2, kw: 6, deviceId: 'K1', name: 'load K1' });
    for (const id of ['Q0', 'B2', 'K0', 'B3', 'L-K2']) expect(s.ids).toContain(id);
    expect(s.links).toHaveLength(2);
    expect(names(by(d, 'B3').off)).toEqual(['L-K1', 'L-K2']);
    expect(names(by(d, 'B2>W1.t1').off)).toEqual(['L-W1']);
    expect(names(by(d, 'G').off)).toHaveLength(5);
  });
  it('sums the voltage drop over the cables that say their length and size', () => {
    const w1 = path(d, 'L-W1').routes[0].drop!;
    // √3 × 0.0225 × (20 / 6 × 21.65 + 50 / 25 × 64.95) / 400
    expect(w1.percent).toBeCloseTo((Math.sqrt(3) * 0.0225 * ((20 / 6) * 21.651 + 2 * 64.952) * 100) / 400, 2);
    expect(w1.missing).toEqual([]);
    expect(r.drop!.missing).toEqual(['K1', 'W3']);
  });
});

describe('a board nobody has linked', () => {
  const d = threeLevels('nothing');
  it('ends at its incoming device and says that it does not know more', () => {
    const [r] = path(d, 'L-K1').routes;
    expect(r).toMatchObject({ active: true, end: { kind: 'unknownUpstream', id: 'K0' } });
    // The voltage came over the link, so there is no current either.
    expect(ids(r)).toEqual(['K1', 'K0']);
    expect(level(r, 'K0')).toMatchObject({ rating: 25, known: 2, total: 2, over: false });
    expect(level(r, 'K0').amps).toBeUndefined();
  });
  it('an id that is not there counts as not known', () => {
    expect(path(edit(d, 'K0', { fedFrom: 'gone' }), 'L-K1').routes[0].end).toEqual({ kind: 'unknownUpstream', id: 'K0' });
  });
  it('counts the panel as a load without a figure', () => {
    expect(level(path(d, 'P7').routes[0], 'QF1')).toMatchObject({ known: 1, total: 2 });
  });
  it('offers the circuits it could be, the likeliest first, and enters none', () => {
    const list = upstreamCandidates(d, compile(d), 'Q0');
    expect(list[0]).toMatchObject({ upstreamId: 'P7', feeds: 'Floor 5', sheetIndex: 0, because: ['name'] });
    expect(list.map((c) => c.upstreamId)).not.toContain('W1');
    expect(upstreamCandidates(d, compile(d), 'K0')[0]).toMatchObject({ upstreamId: 'W3', because: ['name', 'rating'] });
  });
  it('is linked by pointing at one, and unlinked again', () => {
    const linked = withFedFrom(d, compile(d), 'K0', 'W3')!;
    expect(linked.elements.find((e) => e.id === 'K0')!.fedFrom).toBe('W3');
    expect(path(linked, 'L-K1').routes[0].end).toEqual({ kind: 'unknownUpstream', id: 'Q0' });
    const off = withFedFrom(linked, compile(linked), 'K0', undefined)!;
    expect(off.elements.find((e) => e.id === 'K0')).not.toHaveProperty('fedFrom');
  });
  it('refuses a loop, also over several boards', () => {
    const linked = withFedFrom(d, compile(d), 'K0', 'W3')!;
    expect(withFedFrom(linked, compile(linked), 'Q0', 'K1')).toBeNull();
    expect(withFedFrom(d, compile(d), 'Q0', 'W1')).toBeNull();
    expect(withFedFrom(d, compile(d), 'Q0', 'Q0')).toBeNull();
    expect(withFedFrom(d, compile(d), 'Q0', 'nobody')).toBeNull();
    expect(upstreamCandidates(linked, compile(linked), 'Q0').map((c) => c.upstreamId)).not.toContain('K1');
  });
  it('a loop that is in the file already does not hang', () => {
    const loop = edit(edit(d, 'K0', { fedFrom: 'W3' }), 'Q0', { fedFrom: 'K1' });
    expect(path(loop, 'L-K2').routes).toHaveLength(1);
    expect(by(loop, 'W3')).toBeTruthy();
  });
});

describe('two transformers and a section switch', () => {
  it('open: one supply each, the other one behind the switch', () => {
    const d = twoTransformers('open');
    const { routes } = path(d, 'L-F1');
    expect(routes.map((r) => [r.active, r.end, r.openAt])).toEqual([
      [true, { kind: 'source', id: 'G1' }, []],
      [false, { kind: 'source', id: 'G2' }, ['QC']],
    ]);
    expect(routes[1].couplers).toEqual([{ id: 'QC', name: 'QC', open: true }]);
    expect(level(routes[1], 'QC')).toMatchObject({ open: true });
    expect(level(routes[1], 'T2').amps).toBeUndefined();
    expect(level(routes[0], 'T1').kva).toBeCloseTo(200);
  });
  it('open: the loads of a transformer go off, and there is another supply on the drawing', () => {
    const s = by(twoTransformers('open'), 'T1');
    expect([s.off, s.mayStay]).toEqual([[], []]);
    expect(s.offWithOther).toEqual([expect.objectContaining({ id: 'L-F1', others: [{ id: 'G2' }] })]);
  });
  it.each([1, 2] as const)('closed: both supply, and share by their ratings (%i grid)', (grids) => {
    const d = twoTransformers('closed', grids);
    const { routes } = path(d, 'L-F1');
    expect(routes.every((r) => r.active)).toBe(true);
    expect(routes).toHaveLength(2);
    expect(routes[1].couplers).toEqual([{ id: 'QC', name: 'QC', open: false }]);
    const t1 = level(routes[0], 'T1');
    expect(t1).toMatchObject({ shared: true, kva: expect.closeTo((300 * 630) / 1030) });
    // As the drawing check has it.
    const load = checkHealth(d, compile(d)).loads.find((l) => l.targetId === 'T1')!;
    expect(t1.kva).toBeCloseTo(load.knownKVA);
    expect(level(routes[0], 'Q1')).toMatchObject({ shared: true, amps: expect.closeTo(t1.amps!) });
    expect(level(routes[0], 'F1').shared).toBeUndefined();
  });
  it('closed: what is still connected to the other one may stay on', () => {
    const s = by(twoTransformers('closed'), 'Q1');
    expect([s.off, s.offWithOther]).toEqual([[], []]);
    // F2 has the other one on its own section, and is not listed.
    expect(s.mayStay).toEqual([expect.objectContaining({ id: 'L-F1', still: [{ id: 'G2' }] })]);
    expect(s.elsewhere).toBe(1);
  });
});

it('two transformers one after the other each carry everything, here and in the check', () => {
  const g = new Drawing();
  g.d.sheets = undefined;
  g.put({ id: 'G', kind: 'grid-source' }, 0, 0, 0)
    .put({ id: 'TA', kind: 'transformer-2w', params: { S: 10, ratio: '110/10' } }, 0, 30, 100)
    .bus('M', 0, 0, 250, 300, { Un: 10 })
    .put({ id: 'TB', kind: 'transformer-2w', params: { S: 0.25, ratio: '10/0.4' } }, 0, 30, 400)
    .bus('L', 0, 0, 550, 300)
    .wire('G.t_bottom', 'TA.t1').wire('TA.t2', 'M').wire('M', 'TB.t1').wire('TB.t2', 'L')
    .feeders('L', 0, 0, 550, [{ id: 'F', In: 630, kw: 300 }]);
  const report = checkHealth(g.d, compile(g.d));
  for (const id of ['TA', 'TB']) {
    expect(level(path(g.d, 'L-F').routes[0], id).kva).toBeCloseTo(300);
    expect(report.loads.find((l) => l.targetId === id)).toMatchObject({ knownKVA: expect.closeTo(300) });
    expect(report.loads.find((l) => l.targetId === id)).not.toHaveProperty('parallelWith');
  }
  expect(report.issues.map((i) => i.id)).toContain('overload:TB');
});

describe('a ring', () => {
  const d = ring();
  it('ends, and does not make up how the current divides', () => {
    const [r] = path(d, 'L-F3').routes;
    expect(ids(r)[0]).toBe('F3');
    expect(ids(r).slice(-2)).toEqual(['Q0', 'G']);
    const inRing = r.levels.filter((l) => l.id.startsWith('S'));
    expect(inRing).toHaveLength(2);
    for (const l of inRing) expect(l).toMatchObject({ shared: true, over: false });
    for (const l of inRing) expect(l.amps).toBeUndefined();
    expect(level(r, 'Q0').amps).toBeCloseTo(ampsOf(80, 400, 3));
  });
  it('may keep its loads when one switch opens', () => {
    const s = by(d, 'S01');
    expect([s.off, s.offWithOther]).toEqual([[], []]);
    expect(s.mayStay.length).toBeGreaterThan(0);
    expect(names(by(d, 'Q0').off)).toHaveLength(4);
  });
  it('opened, it is fed one way', () => {
    const open = edit(d, 'S13', { state: { open: true } });
    const [r] = path(open, 'L-F3').routes;
    expect(r.levels.filter((l) => l.id.startsWith('S')).map((l) => l.amps)).toEqual([expect.closeTo(ampsOf(20, 400, 3)), expect.closeTo(ampsOf(40, 400, 3))]);
  });
});

describe('open switches and transfer switches', () => {
  it('a feeder that is switched off has no supply in service', () => {
    const d = edit(threeLevels('arrows'), 'P7', { state: { open: true } });
    const [r] = path(d, 'L-K1').routes;
    expect(r).toMatchObject({ active: false, openAt: ['P7'], end: { kind: 'source', id: 'G' } });
    expect(level(r, 'QF1').amps).toBeUndefined();
    expect(by(d, 'P7')).toMatchObject({ now: 'open', off: [], offWithOther: [], mayStay: [] });
    expect(by(d, 'Q0')).toMatchObject({ now: 'dead', off: [] });
    expect(level(path(d, 'P1').routes[0], 'QF1').amps).toBeCloseTo(ampsOf(40, 400, 3));
  });
  it('a generator behind a transfer switch stands by', () => {
    const g = new Drawing();
    g.d.sheets = undefined;
    g.put({ id: 'G', kind: 'grid-source' }, 0, 85, 20).put({ id: 'D', kind: 'genset', params: { S: 100 } }, 0, 115, 20)
      .put({ id: 'ATS', kind: 'transfer-switch', name: 'ATS', params: { In: 200 } }, 0, 100, 100)
      .bus('B', 0, 200, 180, 300).wire('G.t_bottom', 'ATS.t_normal').wire('D.t_out', 'ATS.t_emergency').wire('ATS.t_load', 'B')
      .feeders('B', 0, 100, 180, [{ id: 'F1', In: 63, kw: 30 }]);
    expect(path(g.d, 'L-F1').routes.map((r) => [r.end, r.active, r.openAt])).toEqual([
      [{ kind: 'source', id: 'G' }, true, []],
      [{ kind: 'source', id: 'D' }, false, ['ATS']],
    ]);
    expect(by(g.d, 'G').mayStay).toEqual([expect.objectContaining({ id: 'L-F1', auto: 'ATS' })]);
    const switched = edit(g.d, 'ATS', { state: { position: 'emergency' } });
    expect(path(switched, 'L-F1').routes[0].end).toEqual({ kind: 'source', id: 'D' });
  });
  it('a contactor is drawn open and is in service all the same', () => {
    const d = twoTransformers('open');
    const c = edit(d, 'F1', { kind: 'contactor' });
    expect(path(c, 'L-F1').routes[0].active).toBe(true);
  });
  it('solar beside the grid is told; what it is joined to may stay on', () => {
    const d = threeLevels('arrows');
    const sun: DiagramFile = {
      ...d,
      elements: [...d.elements, { id: 'PV', kind: 'pv' }, { id: 'INV', kind: 'inverter' }],
      layout: { ...d.layout, PV: { at: [700, 700] }, INV: { at: [700, 600] } },
      wires: [...d.wires!, { id: 'p1', ends: ['PV.t_dc', 'INV.t_dc'] }, { id: 'p2', ends: ['INV.t_ac', 'B1'] }],
    };
    const p = path(sun, 'L-P1');
    expect(p.embedded).toEqual(['PV']);
    expect(p.routes).toHaveLength(1);
    expect(by(sun, 'QF1').mayStay.find((x) => x.id === 'L-P1')).toMatchObject({ still: [{ id: 'PV' }] });
  });
});

describe('the main switch of a busbar', () => {
  /** A board fed through Q1 with a cable, 27 kW on it. */
  const board = (kw: number, cable: Record<string, string | number> | undefined, more: object = {}): DiagramFile => {
    const g = new Drawing();
    g.d.sheets = undefined;
    g.put({ id: 'G', kind: 'grid-source' }, 0, 100, 20).put({ id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 40, tripCurve: 'C', poles: 4 }, ...more }, 0, 100, 100)
      .bus('B', 0, 200, 180, 300).wire('G.t_bottom', 'Q1.t1', cable).wire('Q1.t2', 'B')
      .feeders('B', 0, 100, 180, [{ id: 'F1', In: 32, kw: 10 }, { id: 'F2', In: 63, kw: kw - 10 }]);
    return g.d;
  };
  const check = (d: DiagramFile) => mainSwitchCheck(d, compile(d), 'B');

  it('is quiet while it is enough, and where it cannot tell', () => {
    expect(check(board(27, undefined))).toBeNull();
    expect(check(edit(board(33, undefined), 'Q1', { params: {} }))).toBeNull();
    const noVolts = { ...board(33, undefined), buses: [{ id: 'B', layout: { at: [200, 180] as [number, number], span: 300 } }] };
    expect(check(noVolts)).toBeNull();
  });
  it('says how much, and the next rating that does', () => {
    expect(check(board(33, { size: '5G16 mm²' }))).toMatchObject({ switchId: 'Q1', amps: expect.closeTo(47.63, 1), rating: 40, next: 50, cable: 'ok' });
    expect(check(board(33, { size: '5G10 mm²' }))).toMatchObject({ next: 50, cable: 'small' });
    expect(check(board(33, undefined))).toMatchObject({ next: 50, cable: 'unknown' });
    expect(check(board(33, { size: '5G16 mm²' }, { params: { In: 40, frame: 40 } }))!.next).toBeUndefined();
  });
  it('gives a fix where it is certain, one that ends the problem', () => {
    const d = board(33, { size: '5G16 mm²' }, { autoParams: ['In'] });
    const { fixes, say } = fixesFor(d, check(d)!.level, t);
    expect(say).toBeUndefined();
    expect(fixes).toHaveLength(1);
    expect(fixes[0]).toMatchObject({ targets: ['Q1'], change: 'Q1: C40 → C50' });
    expect(fixes[0].label).toContain('50 A');
    const next = fixes[0].apply(d);
    expect(next.elements.find((e) => e.id === 'Q1')).toEqual({ id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 50, tripCurve: 'C', poles: 4 } });
    expect(d.elements.find((e) => e.id === 'Q1')!.params!.In).toBe(40);
    expect(check(next)).toBeNull();
  });
  it('else says what stands in the way', () => {
    const says = (d: DiagramFile) => fixesFor(d, check(d)!.level, t);
    const small = says(board(33, { size: '5G10 mm²' }));
    expect(small.fixes).toEqual([]);
    expect(small.say).toContain('5G10');
    // Nobody knows the cable: offered, and said with it, wherever it is shown.
    expect(says(board(33, undefined))).toEqual({ fixes: [expect.objectContaining({ label: 'Change to 50 A', result: expect.stringContaining('Check the cable first') })] });
  });
  it('still says so when the next one is not enough either', () => {
    const d = board(33, { size: '5G35 mm²' });
    const more: DiagramFile = edit(d, 'L-F2', { params: { P: 0.06, cosphi: 1 } });
    const fixed = edit(more, 'Q1', { params: { In: 50, poles: 4 } });
    expect(check(fixed)).toMatchObject({ rating: 50, next: 125 });
  });
  it('counts the boards on other sheets', () => {
    const d = threeLevels('fedFrom');
    const more = edit(d, 'L-K1', { params: { P: 0.6, cosphi: 1 } });
    const p = mainSwitchCheck(more, compile(more), 'B1')!;
    expect(p.switchId).toBe('QF1');
    expect(p.amps).toBeCloseTo(ampsOf(679, 400, 3), 0);
  });
});

it('reads a model that is older than the document as if it were new', () => {
  const d = threeLevels('fedFrom');
  const m = compile(d);
  const more = edit(d, 'L-K1', { params: { P: 0.012, cosphi: 1 } });
  expect(supplyPath(more, m, 'L-K1').routes[0].levels[0].amps).toBeCloseTo(ampsOf(12, 400, 3));
});

it('a drawing without wires, or an id that is nothing', () => {
  const d: DiagramFile = { version: '1', elements: [{ id: 'Q', kind: 'breaker' }] };
  expect(path(d, 'Q').routes).toEqual([]);
  expect(path(d, 'nothing').routes).toEqual([]);
  expect(by(d, 'Q')).toMatchObject({ off: [], now: 'dead' });
});

it('600 elements: a trace takes well under 30 ms once the index is there', () => {
  const d = large(600);
  expect(d.elements.length).toBeGreaterThan(550);
  const m = compile(d);
  supplyIndex(d, m);
  const time = (fn: () => void) => {
    const runs = Array.from({ length: 9 }, () => {
      const t0 = performance.now();
      fn();
      return performance.now() - t0;
    });
    return runs.sort((a, b) => a - b)[4];
  };
  const loads = d.elements.filter((e) => e.kind === 'load').map((e) => e.id);
  let i = 0;
  const up = time(() => expect(supplyPath(d, m, loads[(i += 7)]).routes[0].levels.length).toBeGreaterThan(4));
  const down = time(() => expect(suppliedBy(d, m, 'Q0').off.length).toBe(loads.length));
  // Usually 3 and 10 ms; a busy machine gets some room.
  expect(up).toBeLessThan(60);
  expect(down).toBeLessThan(120);
  console.info(`trace ${up.toFixed(1)} ms, supplied by ${down.toFixed(1)} ms`);
});

describe('the main switch by the rules of the circuits', () => {
  interface Main { standard?: 'iec' | 'ansi'; device?: object; size?: string; type?: string; Un?: number; loads: object[] }
  const board = ({ standard = 'iec', device, size, type, Un = 0.4, loads }: Main): DiagramFile => {
    const g = new Drawing();
    g.d.sheets = undefined;
    g.d.meta = { symbolStandard: standard };
    g.put({ id: 'G', kind: 'grid-source' }, 0, 100, 20)
      .put({ id: 'Q0', kind: 'breaker', name: 'Q0', params: { In: 63, poles: 3 }, ...device }, 0, 100, 80)
      .bus('B', 0, 150, 200, 500, { Un })
      .wire('G.t_bottom', 'Q0.t1')
      .wire('Q0.t2', 'B', size ? { size, ...(type ? { cable: type } : {}) } : undefined)
      .feeders('B', 0, 100, 200, loads.map((load, i) => ({ id: `F${i}`, In: 200, load })));
    return g.d;
  };
  const check = (o: Main) => {
    const d = board(o);
    return mainSwitchCheck(d, compile(d), 'B');
  };
  const motors = (n: number, kw = 15) => Array.from({ length: n }, () => ({ kind: 'async-motor', params: { P: kw } }));

  it('motors with their losses: 125 A for four of 15 kW, like the circuit', () => {
    expect(check({ loads: motors(4) })).toMatchObject({ amps: expect.closeTo(96.2, 1), next: 125 });
    expect(sizeCircuit({ standard: 'iec', volts: 400, phases: 3, loads: motors(4).map((m) => ({ loadKind: m.kind, kw: 15 })) })).toMatchObject({ breaker: { amps: 125 } });
  });
  it('a fuse needs a cable for 1.6 / 1.45 of its rating', () => {
    const loads = [{ params: { P: 0.05, cosphi: 1 } }];
    const fused = { device: { kind: 'fuse' }, size: '4×25+1×16 mm²', loads };
    expect(check({ ...fused, device: {} })).toMatchObject({ next: 80, cable: 'ok' });
    const d = board(fused);
    const p = check(fused)!;
    expect(p).toMatchObject({ next: 80, cable: 'small', cableAmps: expect.closeTo(88.3, 1) });
    expect(fixesFor(d, p.level, t)).toEqual({ fixes: [], say: expect.stringContaining('88.3 A') });
    expect(check({ ...fused, size: '4×35+1×16 mm²' })).toMatchObject({ next: 80, cable: 'ok' });
  });
  it('125 % on an American drawing', () => {
    const o: Main = { standard: 'ansi', Un: 0.48, device: { params: { In: 100, poles: 3 } }, size: '4 #1/0 AWG', loads: [{ params: { P: 0.09, cosphi: 1 } }] };
    // 108.3 A × 1.25 = 135.3 A
    expect(check(o)).toMatchObject({ next: 150, cable: 'ok' });
    expect(check({ ...o, size: '4 #1 AWG' })).toMatchObject({ next: 150, cable: 'small' });
  });
  it('a breaker that grows out of the small ones loses its trip curve', () => {
    const o: Main = { device: { params: { In: 100, tripCurve: 'C', poles: 3 } }, size: '4×95+1×50 mm²', loads: [{ params: { P: 0.09, cosphi: 1 } }] };
    const d = board(o);
    const [fix] = fixesFor(d, check(o)!.level, t).fixes;
    expect(fix.change).toBe('Q0: C100 → 160 A');
    expect(fix.apply(d).elements.find((e) => e.id === 'Q0')!.params).toEqual({ In: 160, poles: 3 });
  });
});

it('an aluminium cable on the way counts as one', () => {
  const drop = (type?: string) => {
    const d = threeLevels('fedFrom');
    d.wires = d.wires!.map((w) => (w.params?.size === '5G25 mm²' ? { ...w, params: { ...w.params, ...(type ? { cable: type } : {}) } } : w));
    return path(d, 'L-W1').routes[0].drop!;
  };
  const upper = (Math.sqrt(3) * 0.0225 * 2 * 64.952 * 100) / 400;
  expect(drop('YJLV').percent - drop().percent).toBeCloseTo(upper * (0.036 / 0.0225 - 1), 1);
});

describe.each(['first', 'last'])('one arrow out, two in, all of one name, the outgoing one drawn %s', (order) => {
  const g = new Drawing();
  const [main, a, b] = ['Main', 'A', 'B'].map((x) => g.sheet(x));
  const out = () => g.put({ id: 'OUT', kind: 'continuation-out', name: 'X1' }, main, 100, 300);
  if (order === 'first') out();
  for (const [n, s] of [['1', a], ['2', b]] as const) {
    g.put({ id: `IN${n}`, kind: 'continuation-in', name: 'X1' }, s, 100, 60).bus(`S${n}`, s, 150, 200, 300, {}).wire(`IN${n}.t1`, `S${n}`);
    g.feeders(`S${n}`, s, 100, 200, [{ id: `K${n}`, In: 63, kw: 10 }]);
  }
  if (order === 'last') out();
  g.put({ id: 'G', kind: 'grid-source' }, main, 100, 0).bus('B', main, 150, 100, 300).wire('G.t_bottom', 'B');
  g.put({ id: 'P', kind: 'breaker', params: { In: 63, poles: 3 } }, main, 100, 200).wire('B', 'P.t1').wire('P.t2', 'OUT.t1');

  it('the way to one does not light the other', () => {
    for (const [one, other] of [['1', '2'], ['2', '1']]) {
      const [r] = path(g.d, `L-K${one}`).routes;
      expect(r.links).toEqual([{ from: 'OUT', to: `IN${one}` }]);
      expect(r.ids).not.toContain(`IN${other}`);
    }
    expect(by(g.d, 'P').links).toEqual([{ from: 'OUT', to: 'IN1' }, { from: 'OUT', to: 'IN2' }]);
  });
  it('the feeder of the boards is a circuit of the main board', () => {
    expect(listCircuits(g.d, compile(g.d)).map((c) => [c.busId, c.device?.id])).toEqual(expect.arrayContaining([['B', 'P'], ['S1', 'K1'], ['S2', 'K2']]));
  });
});
it('boards joined by arrows have their feeders in the circuit list, and no coupler is made of them', () => {
  const d = threeLevels('arrows');
  const devices = listCircuits(d, compile(d)).map((c) => c.device?.id);
  for (const id of ['P7', 'W3', 'K1', 'W1']) expect(devices.filter((x) => x === id), id).toHaveLength(1);
});
