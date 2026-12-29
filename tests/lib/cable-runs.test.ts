/**
 * Which wires are one cable, and how long: the same answer in the material
 * list, the list of circuits and the sizing, each case counted by hand.
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { autoInputs, sizingOf } from '../../src/lib/auto-size';
import { sizeCircuit } from '../../src/lib/sizing';
import { supplyIndex } from '../../src/lib/supply-graph';
import { cableRuns } from '../../src/lib/cable-list';
import { cablesAlong, cablesOfCircuit, lengthsFor, metresOf, plainCable, withLengths, type Join } from '../../src/lib/cable-runs';
import { listCircuits } from '../../src/lib/circuit-list';
import type { DiagramFile, Element, ParamValue, Wire, WireEnd } from '../../src/model';
import { supplyPath } from '../../src/lib/supply';
import { checkHealth } from '../../src/health';
import { materialList } from '../../src/lib/material-list';
import { threeLevels } from './supply-drawings';

type P = Record<string, ParamValue>;
const w = (id: string, params?: P, label?: string): Wire => ({ id, ends: ['a', 'b'], ...(params ? { params } : {}), ...(label ? { label } : {}) }) as unknown as Wire;
/** One after the other, with a bend between each two. */
const inRow = (n: number, by: Join['by'] = 'bend') =>
  new Map(Array.from({ length: n }, (_, i) => [`w${i}`, [i - 1, i + 1].filter((x) => x >= 0 && x < n).map((x) => ({ to: `w${x}`, by }))]));
const along = (...params: P[]) => cablesAlong(params.map((p, i) => w(`w${i}`, p)), undefined, inRow(params.length)).map((r) => [r.spec, r.meters, r.wires.length]);

describe('wires one after the other', () => {
  const S = '5G2.5';
  it.each<[string, P[], unknown[]]>([
    ['the same entered twice', [{ size: S, length: 25 }, { size: S, length: 25 }], [[S, 25, 2]]],
    ['a length on one of them', [{ size: S, length: 25 }, { size: S }], [[S, 25, 2]]],
    ['the size on one, the length on the other', [{ size: S }, { length: 25 }], [[S, 25, 2]]],
    ['no length', [{ size: S }, { size: S }], [[S, undefined, 2]]],
    ['two lengths', [{ size: S, length: 20 }, { size: S, length: 5 }], [[S, 20, 1], [S, 5, 1]]],
    ['two sizes', [{ size: '5G10', length: 25 }, { size: S, length: 25 }], [['5G10', 25, 1], [S, 25, 1]]],
  ])('%s', (_, params, out) => expect(along(...params)).toEqual(out));
it('with another between them, the same twice is two', () => expect(along({ size: S, length: 20 }, { size: S, length: 5 }, { size: S, length: 20 })).toHaveLength(3));
  it('without anything between that joins them they are two, and one may lack its length', () => {
    const none = (...p: P[]) => cablesAlong(p.map((x, i) => w(`w${i}`, x)), undefined, new Map()).map((r) => r.meters);
    expect(none({ size: S, length: 25 }, { size: S, length: 25 })).toEqual([25, 25]);
    expect(none({ size: S, length: 25 }, { size: S })).toEqual([25, undefined]);
  });
  it('says where a length stood on both sides of a device', () => {
    const two = (by: Join['by'], b: P) => cablesAlong([w('w0', { size: S, length: 25 }), w('w1', b)], undefined, inRow(2, by))[0].bothSides;
    expect([two('device', { size: S, length: 25 }), two('bend', { size: S, length: 25 }), two('device', { size: S })]).toEqual([true, undefined, undefined]);
  });
});

it.each([['3 g 2,5', '3G2.5'], ['3G2.5 mm²', '3G2.5'], ['3x2,5', '3×2.5'], ['3*2.5mm^2', '3×2.5 mm2'], ['2×(4×95) mm²', '2x(4x95)']])('%s is %s', (a, b) => expect(plainCable(a)).toBe(plainCable(b)));
it('4×95 is not 4G95, nor 3x2.5 a 3x25', () => {
  expect(plainCable('4×95')).not.toBe(plainCable('4G95'));
  expect(plainCable('3x2.5')).not.toBe(plainCable('3x25'));
});
it.each<[ParamValue, number | undefined]>([[12, 12], ['10 m', 10], ['12,5', 12.5], ['12.5m', 12.5], ['1,500', undefined], ['30 ft', undefined], ['about 5', undefined], [0, undefined]])('length %j is %s', (v, m) => expect(metresOf(v)).toBe(m));
it.each([['WL1 3x2.5 25 m', true], ['#12 AWG', true], ['25 mm²', true], ['comm. 5', false], ['L1 L2 L3', false], ['No. 7', false]])('label %s: %s', (label, is) => expect(cablesAlong([w('a', undefined, label)], undefined, new Map()).length > 0).toBe(is));

/** B1 → F1 → KM1 → M1. */
function motor(first: P, second: P): DiagramFile {
  const elements: Element[] = [
    { id: 'G', kind: 'grid-source' }, { id: 'F1', kind: 'breaker', name: 'F1', params: { In: 16, poles: 3 } },
    { id: 'K', kind: 'contactor', name: 'KM1' }, { id: 'M', kind: 'async-motor', name: 'M1', params: { P: 3 } },
  ];
  return {
    version: '1', elements,
    buses: [{ id: 'B', params: { Un: 0.4 }, layout: { at: [0, 100], span: 300 } }],
    layout: { G: { at: [0, 0] }, F1: { at: [0, 200] }, K: { at: [0, 300] }, M: { at: [0, 480] } },
    wires: ([['G.t_bottom', 'B'], ['B', 'F1.t1'], ['F1.t2', 'K.t1', first], ['K.t2', 'M.t2', second]] as [WireEnd, WireEnd, P?][]).map(([a, b, params], i) => ({ id: `w${i}`, ends: [a, b], ...(params ? { params } : {}) })),
  };
}
const of = (d: DiagramFile) => {
  const m = compile(d);
  return { d, m, c: listCircuits(d, m)[0], runs: cableRuns(d, m).map((r) => [r.spec, r.meters]) };
};
/** And along the way to the motor. */
const dropOnWay = (d: DiagramFile) => supplyPath(d, compile(d), 'M').routes[0].drop?.percent;
const drop = (d: DiagramFile) => {
  const r = sizingOf(d, compile(d), 'F1');
  return r?.status === 'sized' ? r.drop?.percent : undefined;
};

describe('a circuit through a contactor', () => {
  const S = { size: '4G2.5' };
  it('entered on both halves is one cable everywhere', () => {
    const twice = motor({ ...S, length: 25 }, { ...S, length: 25 });
    const once = motor({ ...S, length: 25 }, S);
    expect(of(twice).runs).toEqual([['4G2.5', 25]]);
    // With a length on one half only, the other is a cable that lacks it.
    expect(of(once).runs).toEqual([['4G2.5', 25], ['4G2.5', undefined]]);
    for (const d of [twice, once]) expect(of(d).c.length).toBe(25);
    // And its drop is not known.
    expect([of(twice).c.lengthOpen, of(once).c.lengthOpen]).toEqual([undefined, true]);
    expect(drop(twice)).toBeGreaterThan(0);
    expect(drop(once)).toBeUndefined();
    expect(supplyPath(once, compile(once), 'M').routes[0].drop?.open).toBe(true);
    expect(supplyPath(twice, compile(twice), 'M').routes[0].drop?.open).toBeUndefined();
    expect(dropOnWay(twice)).toBeGreaterThan(0);
  });
  it('of two lengths is two, and the drop is that of both', () => {
    const d = motor({ ...S, length: 20 }, { ...S, length: 30 });
    expect(of(d).runs).toEqual([['4G2.5', 20], ['4G2.5', 30]]);
    expect(of(d).c.length).toBe(50);
    expect(drop(d)! / drop(motor({ ...S, length: 25 }, { ...S, length: 25 }))!).toBeCloseTo(2);
  });
  it('a new length is put on every wire that has the old one', () => {
    const put = (d: DiagramFile, v: number | undefined) => {
      const { m, c } = of(d);
      const lengths = lengthsFor(d, m, c, 'w2', v);
      return lengths && of(withLengths(d, lengths)).c.length;
    };
    expect(put(motor({ ...S, length: 25 }, { ...S, length: 25 }), 30)).toBe(30);
    expect(put(motor({ ...S, length: 20 }, { ...S, length: 30 }), 60)).toBe(60);
    expect(put(motor({ ...S, length: 20 }, { ...S, length: 30 }), 15)).toBeNull();
    expect(put(motor(S, S), 12)).toBe(12);
    expect(put(motor(S, {}), 12)).toBe(12);
    expect(put(motor({ ...S, length: 25 }, { ...S, length: 25 }), undefined)).toBeUndefined();
  });
});

describe('a piece without a length', () => {
  const S = { size: '4G2.5' };
  const put = (d: DiagramFile, v: number | undefined) => {
    const { m, c } = of(d);
    const lengths = lengthsFor(d, m, c, 'w2', v);
    return lengths && Object.fromEntries(lengths);
  };
  it('a total goes on it as far as the others leave it', () => {
    const d = motor({ ...S, length: 3 }, S);
    expect(put(d, 20)).toEqual({ w3: 17 });
    expect(put(motor(S, { ...S, length: 3 }), 20)).toEqual({ w2: 17 });
    // Not less than there is, and nothing is guessed at what is there.
    for (const v of [3, 2]) expect(put(d, v)).toBeNull();
    expect(put(motor({ ...S, length: 3 }, { ...S, length: '150 ft' }), 20)).toBeNull();
    expect(put(d, undefined)).toEqual({ w2: undefined });
    // The same on both sides of the contactor would count once.
    expect(put(d, 6)).toBeNull();
  });
  it('the first length on a line of two pieces is that of both', () => expect(put(motor(S, S), 12)).toEqual({ w2: 12, w3: 12 }));
  it('of too much already: at least so much', () => {
    const far = (length: number) => sizingOf(motor({ ...S, length }, S), compile(motor({ ...S, length }, S)), 'F1');
    const r = far(400);
    expect(r).toMatchObject({ warnings: ['drop-above-limit'], drop: { atLeast: true, limit: 5 }, assumptions: { unknown: ['length'], lengthOpen: true } });
    expect(far(40)).toMatchObject({ warnings: [], assumptions: { lengthOpen: true } });
    expect(far(40)).not.toHaveProperty('drop');
  });
  it('the cable is chosen as it was, and one on an older drawing stays', () => {
    const base = { standard: undefined, kw: 9, volts: 400, phases: 3 as const, lengthM: 90 };
    const [whole, part] = [sizeCircuit(base), sizeCircuit({ ...base, lengthOpen: true })];
    expect(whole).toMatchObject({ drop: { limit: 5 } });
    expect(part).not.toHaveProperty('drop');
    expect(part).toMatchObject({ cable: (whole as { cable: object }).cable, breaker: (whole as { breaker: object }).breaker });
    const auto = (length: P) => {
      const d = motor({ ...S, length: 30 }, length);
      return { ...d, wires: d.wires!.map((x) => (x.id === 'w2' ? { ...x, autoParams: ['size'] } : x)) };
    };
    // A shorter piece on a branch changes only whether all of it is known.
    const input = (d: DiagramFile) => [...autoInputs(supplyIndex(d, compile(d))).values()];
    expect(input(auto(S))).toHaveLength(1);
    expect(input(auto(S))[0]).not.toContain('lengthOpen');
  });
  it('the neutral from a load to its bar is not one', () => {
    const d = motor({ ...S, length: 20 }, { ...S, length: 20 });
    d.buses!.push({ id: 'N', name: 'N', layout: { at: [0, 700], span: 300 } });
    d.wires!.push({ id: 'n', ends: ['M.t2', 'N'], params: { size: '2.5' } });
    expect(of(d).c.lengthOpen).toBeUndefined();
  });
});

it('branches to two loads are two cables, however alike', () => {
  const wires = [
    { id: 'a', ends: ['B', 'F.t1'] }, { id: 'b', ends: ['F.t2', 'J'], params: { size: '3G1.5', length: 20 } },
    { id: 'c', ends: ['J', 'L1.t_top'], params: { size: '3G1.5', length: 5 } }, { id: 'd', ends: ['J', 'L2.t_top'], params: { size: '3G1.5', length: 5 } },
  ] as Wire[];
  const d: DiagramFile = {
    version: '1', wires, junctions: [{ id: 'J', layout: { at: [0, 200] } }],
    elements: [{ id: 'F', kind: 'breaker', name: 'F' }, { id: 'L1', kind: 'luminaire' }, { id: 'L2', kind: 'luminaire' }],
    buses: [{ id: 'B', layout: { at: [0, 0], span: 100 } }], layout: { F: { at: [0, 100] }, L1: { at: [0, 300] }, L2: { at: [80, 300] } },
  };
  const m = compile(d);
  expect(cableRuns(d, m).map((r) => r.meters)).toEqual([20, 5, 5]);
  // What the lamp at the end has before it.
  expect(cablesOfCircuit(d, m, { busId: 'B', wires }).meters).toBe(25);
});

describe('a cable to another sheet, entered at both ends', () => {
  const total = (d: DiagramFile) => cableRuns(d, compile(d)).filter((r) => /5G25/.test(r.spec)).map((r) => r.meters);
  it('over arrows', () => {
    const d = threeLevels('arrows');
    d.wires = d.wires!.map((x) => (x.ends[0] === 'AP5-in.t1' ? { ...x, params: { size: '5G25 mm²', length: 50 } } : x));
    expect(total(d)).toEqual([50]);
  });
  it('over `fedFrom`', () => {
    const d = threeLevels('fedFrom');
    d.elements.push({ id: 'G2', kind: 'grid-source', name: 'from P7' });
    d.layout!.G2 = { at: [1500, 100] };
    d.wires!.push({ id: 'in', ends: ['G2.t_bottom', 'Q0.t1'], params: { size: '5G25 mm²', length: 50 } });
    expect(total(d)).toEqual([50]);
    d.wires = d.wires!.map((x) => (x.id === 'in' ? { ...x, params: { ...x.params, length: 8 } } : x));
    expect(total(d)).toEqual([50, 8]);
  });
});

it('the cores of a cable on a circuit diagram are one', () => {
  const params = { size: '4G2.5', length: 12 };
  const d: DiagramFile = {
    version: '1', meta: { diagramType: 'circuit' },
    elements: [{ id: 'Q', kind: 'breaker-3p', name: '-Q1' }, { id: 'M', kind: 'motor-3ph', name: '-M1' }, { id: 'N', kind: 'motor-3ph', name: '-M2' }],
    layout: { Q: { at: [0, 0] }, M: { at: [0, 300] }, N: { at: [300, 300] } },
    wires: (['u', 'v', 'w'].flatMap((x, i) => [['Q.t' + (2 * i + 2), `M.${x}`], ['Q.t' + (2 * i + 2), `N.${x}`]]) as [WireEnd, WireEnd][]).map((ends, i) => ({ id: `w${i}`, ends, params })),
  };
  const m = compile(d);
  const pins = m.library.get('motor-3ph')!.terminals.map((t) => t.id);
  d.wires = d.wires!.map((x, i) => ({ ...x, ends: [x.ends[0], `${x.ends[1].split('.')[0]}.${pins[Math.floor(i / 2)]}` as WireEnd] }));
  expect(cableRuns(d, compile(d)).map((r) => [r.meters, r.wires.length])).toEqual([[12, 3], [12, 3]]);
});

/** Counted by hand on the drawing. */
describe('each piece counts where a cable ends', () => {
  type E = [string, string, P?];
  type Way = [string, string, (string | number)?, number?];
  /** Everything hangs on B: "F" → "F.t1"; an end is a pin or a joint "J…". */
  function board(elements: E[], ways: Way[], more: string[] = []): DiagramFile {
    const joints = [...new Set(ways.flatMap(([a, b]) => [a, b]).filter((x) => /^J/.test(x)))];
    return {
      version: '1',
      elements: [{ id: 'G', kind: 'grid-source' }, ...elements.map(([id, kind, params]) => ({ id, kind, name: id, ...(params ? { params } : {}) }))],
      buses: ['B', ...more].map((id, i) => ({ id, params: { Un: 0.4 }, layout: { at: [0, 100 + i * 1000] as [number, number], span: 900 } })),
      junctions: joints.map((id, i) => ({ id, layout: { at: [200 + i * 150, 330] as [number, number] } })),
      layout: { G: { at: [0, 0] }, ...Object.fromEntries(elements.map(([id], i) => [id, { at: [(i % 4) * 150, 200 + i * 130] as [number, number] }])) },
      wires: [['G.t_bottom', 'B'] as Way, ...ways].map(([a, b, size, length], i) => ({ id: `w${i}`, ends: [a, b] as [WireEnd, WireEnd], ...(size ? { params: { size, ...(length ? { length } : {}) } } : {}) })),
    };
  }
  const cables = (d: DiagramFile) =>
    materialList(d, compile(d)).filter((r) => r.kind === 'cable').map((r) => [r.spec, r.meters, r.noLength, ...(r.bothSides ? ['once'] : [])]);
  const lengths = (d: DiagramFile) => listCircuits(d, compile(d)).map((c) => c.length);
  const S = '3G2.5';
  const F: E = ['F1', 'breaker', { In: 16 }];

  const sockets = () =>
    board([F, ...[0, 1, 2, 3].map((i): E => [`S${i}`, 'socket-outlet', { P: 0.5 }])], [['B', 'F1.t1'], ['F1.t2', 'S0.t1', S, 12], ['S0.t2', 'S1.t1', S, 4], ['S1.t2', 'S2.t1', S, 4], ['S2.t2', 'S3.t1', S, 4]]);
  it('sockets in a chain: 12 + 4 + 4 + 4', () => {
    const d = sockets();
    expect(cables(d)).toEqual([[S, 24, 0]]);
    expect(lengths(d)).toEqual([24]);
  });
  it('and the supply goes on through each of them', () => {
    const d = sockets();
    expect(checkHealth(d, compile(d)).issues.filter((i) => /suppl/.test(i.code))).toEqual([]);
    // The drop is that over all 24 m, with all four taken as at the far end.
    const one = board([F, ['S3', 'socket-outlet', { P: 2 }]], [['B', 'F1.t1'], ['F1.t2', 'S3.t1', S, 24]]);
    const at = (x: DiagramFile) => supplyPath(x, compile(x), 'S3').routes[0].drop!.percent;
    expect(at(d)).toBeCloseTo(at(one), 3);
    // A board behind a heater has none, whichever way it is looked at.
    const behind = board([F, ['H', 'heater', { P: 2 }], ['F2', 'breaker', { In: 16 }], ['M2', 'async-motor', { P: 3 }]], [['B', 'F1.t1'], ['F1.t2', 'H.t1'], ['H.t2', 'B2'], ['B2', 'F2.t1'], ['F2.t2', 'M2.t2']], ['B2']);
    expect(checkHealth(behind, compile(behind)).issues.filter((i) => /suppl/.test(i.code)).flatMap((i) => i.targets)).toEqual(expect.arrayContaining(['F2', 'M2']));
    expect(supplyPath(behind, compile(behind), 'M2').routes).toEqual([]);
    const neutral = board([F, ['H', 'heater', { P: 2 }]], [['B', 'F1.t1'], ['F1.t2', 'H.t1'], ['H.t2', 'N']], ['N']);
    expect(checkHealth(neutral, compile(neutral)).issues.filter((i) => /suppl/.test(i.code))).toEqual([]);
    // Two motors on one line are none of that.
    const motors = board([F, ['M1', 'async-motor'], ['M2', 'async-motor']], [['B', 'F1.t1'], ['F1.t2', 'M1.t1', S, 4], ['M1.t2', 'M2.t1', S, 4]]);
    expect(checkHealth(motors, compile(motors)).issues.some((i) => /suppl/.test(i.code))).toBe(true);
  });
  it('lamps along a line: 20, three spans of 5, three drops of 2', () => {
    const L = '3G1.5';
    const d = board([F, ...[0, 1, 2, 3].map((i): E => [`L${i}`, 'luminaire', { P: 0.05 }])], [
      ['B', 'F1.t1'], ['F1.t2', 'J0', L, 20], ['J0', 'L0.t_top', L, 2], ['J0', 'J1', L, 5], ['J1', 'L1.t_top', L, 2], ['J1', 'J2', L, 5], ['J2', 'L2.t_top', L, 2], ['J2', 'L3.t_top', L, 5],
    ]);
    expect(cables(d)).toEqual([[L, 41, 0]]);
    // To the last lamp: 20 + 5 + 5 + 5.
    expect(lengths(d)).toEqual([35]);
  });
  it('a branch without a length: 20 + 5, and one without', () => {
    const d = board([F, ['S1', 'socket-outlet'], ['S2', 'socket-outlet']], [['B', 'F1.t1'], ['F1.t2', 'J0', S, 20], ['J0', 'S1.t1', S, 5], ['J0', 'S2.t1', S]]);
    expect(cables(d)).toEqual([[S, 25, 1]]);
  });
  it.each<[string, E, string, string, unknown]>([
    ['UPS', ['U', 'ups', { S: 0.03 }], 't_in', 't_out', [S, 20, 0]],
    ['drive', ['U', 'vfd'], 't_in', 't_out', [S, 20, 0]],
    ['meter', ['U', 'energy-meter'], 't1', 't2', [S, 20, 0]],
    ['transformer', ['U', 'transformer-2w'], 't1', 't2', [S, 20, 0]],
    ['isolator', ['U', 'disconnector'], 't1', 't2', [S, 10, 0, 'once']],
    ['contactor', ['U', 'contactor'], 't1', 't2', [S, 10, 0, 'once']],
    ['overload relay', ['U', 'thermal-overload'], 't1', 't2', [S, 10, 0, 'once']],
    ['breaker in series', ['U', 'breaker'], 't1', 't2', [S, 10, 0, 'once']],
    ['current transformer', ['U', 'ct'], 't1', 't2', [S, 10, 0, 'once']],
  ])('10 m on each side of a %s', (_, u, a, b, row) => {
    expect(cables(board([F, u, ['M', 'async-motor', { P: 3 }]], [['B', 'F1.t1'], ['F1.t2', `U.${a}`, S, 10], [`U.${b}`, 'M.t2', S, 10]]))).toEqual([row]);
  });
  it('a bend is one cable, and a third wire on it makes it a branch', () => {
    const bend: Way[] = [['B', 'F1.t1'], ['F1.t2', 'J0', S, 10], ['J0', 'M.t2', S, 10]];
    expect(cables(board([F, ['M', 'async-motor']], bend))).toEqual([[S, 10, 0]]);
    expect(cables(board([F, ['M', 'async-motor'], ['L', 'luminaire']], [...bend, ['J0', 'L.t_top']]))).toEqual([[S, 20, 0]]);
  });
  it('two feeders side by side, and a board between two cables', () => {
    const d = board([F, ['F2', 'breaker'], ['P', 'panelboard']], [['B', 'F1.t1'], ['B', 'F2.t1'], ['F1.t2', 'P.t_in', S, 22], ['F2.t2', 'P.t_in', S, 22]]);
    expect(cables(d)).toEqual([[S, 44, 0]]);
    const bar = board([F, ['F2', 'breaker'], ['M', 'async-motor']], [['B', 'F1.t1'], ['F1.t2', 'B2', S, 10], ['B2', 'F2.t1'], ['F2.t2', 'M.t2', S, 10]], ['B2']);
    expect(cables(bar)).toEqual([[S, 20, 0]]);
  });
  it('a length no way can have is not written', () => {
    // Two branches of 30 and 28 behind 5: the first cannot be made 20.
    const d = board([F, ['S1', 'socket-outlet'], ['S2', 'socket-outlet']], [['B', 'F1.t1'], ['F1.t2', 'J0', S, 5], ['J0', 'S1.t1', S, 30], ['J0', 'S2.t1', S, 28]]);
    const m = compile(d);
    const [c] = listCircuits(d, m);
    expect(c.length).toBe(35);
    expect(lengthsFor(d, m, c, 'w2', 20)).toBeNull();
    expect([...lengthsFor(d, m, c, 'w2', 40)!]).toEqual([['w3', 35]]);
  });
});

describe('the cores from a terminal strip to a motor', () => {
  const strip = (kind: string, pins: string[], names: (i: number) => string, size = '4G2.5'): DiagramFile => ({
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [...pins.map((_, i) => ({ id: `X${i}`, kind: 'terminal', name: names(i) })), { id: 'M', kind, name: '-M1' }],
    layout: { M: { at: [0, 400] }, ...Object.fromEntries(pins.map((_, i) => [`X${i}`, { at: [i * 20, 0] as [number, number] }])) },
    wires: pins.map((p, i) => ({ id: `w${i}`, ends: [`X${i}.t_bottom`, `M.${p}`], params: { size, length: 12 } })),
  });
  const four = ['t_u', 't_v', 't_w', 't_pe'];
  const count = (d: DiagramFile) => cableRuns(d, compile(d)).map((r) => [r.meters, r.wires.length]);
  it('are one cable, however the terminals are named', () => {
    expect(count(strip('motor-3ph', four, () => '-X1'))).toEqual([[12, 4]]);
    expect(count(strip('motor-3ph', four, (i) => `-X1:${i + 1}`))).toEqual([[12, 4]]);
    // Two strips are two ends.
    expect(count(strip('motor-3ph', four, (i) => (i < 2 ? '-X1:1' : '-X2:1')))).toHaveLength(2);
  });
  it('are two where one cable has not that many', () => {
    const d = strip('motor-3ph-6t', four, () => '-X1');
    const six = compile(d).library.get('motor-3ph-6t')!.terminals.slice(0, 6).map((t) => t.id);
    expect(count(strip('motor-3ph-6t', six, () => '-X1'))).toEqual([[12, 3], [12, 3]]);
    expect(count(strip('motor-3ph-6t', six, () => '-X1', '7G1.5'))).toEqual([[12, 6]]);
  });
});
