/** Drawings with cables, each counted by hand: `cables` are [size and type,
 *  metres together, how many of them lack a length]. */
import type { DiagramFile, ParamValue, WireEnd } from '../../src/model';

type P = Record<string, ParamValue>;
type Part = [id: string, kind: string, name?: string, params?: P];
type Way = [from: string, to: string, params?: P];
export interface Counted {
  name: string;
  d: DiagramFile;
  cables: [string, number, number][];
}

/** `B…` and `N` are busbars, `J…` joints; the rest are pins of the parts. */
function draw(parts: Part[], ways: Way[], circuit = false): DiagramFile {
  const ends = [...new Set(ways.flatMap(([a, b]) => [a, b]))].filter((e) => !e.includes('.'));
  const at = (i: number): [number, number] => [(i % 4) * 160, 200 + Math.floor(i / 4) * 160];
  return {
    version: '1',
    ...(circuit ? { meta: { diagramType: 'circuit' as const } } : {}),
    elements: parts.map(([id, kind, name = id, params]) => ({ id, kind, name, ...(params ? { params } : {}) })),
    layout: Object.fromEntries(parts.map(([id], i) => [id, { at: at(i) }])),
    buses: ends.filter((e) => !e.startsWith('J')).map((id, i) => ({ id, name: id, params: { Un: 0.4 }, layout: { at: [300, -100 - i * 600], span: 900 } })),
    junctions: ends.filter((e) => e.startsWith('J')).map((id, i) => ({ id, layout: { at: [80 + i * 160, 330] } })),
    wires: ways.map(([a, b, params], i) => ({ id: `w${i}`, ends: [a, b] as [WireEnd, WireEnd], ...(params ? { params } : {}) })),
  };
}
const S = (size?: string, length?: ParamValue, cable?: string): P => ({ ...(size ? { size } : {}), ...(length !== undefined ? { length } : {}), ...(cable ? { cable } : {}) });
const G: Part = ['G', 'grid-source'];
const F = (id = 'F1'): Part => [id, 'breaker', id, { In: 32 }];
const M = (id = 'M1'): Part => [id, 'async-motor', id, { P: 5.5 }];
const feed: Way[] = [['G.t_bottom', 'B'], ['B', 'F1.t1']];
/** F1, one cable, a device, another cable, M1. */
const through = (kind: string, a: P, b: P, pins = ['t1', 't2']) =>
  draw([G, F(), ['X', kind], M()], [...feed, ['F1.t2', `X.${pins[0]}`, a], [`X.${pins[1]}`, 'M1.t2', b]]);
const six = ['u1', 'v1', 'w1', 'u2', 'v2', 'w2'];
const starDelta = (p: P) => draw([['M', 'motor-3ph-6t', '-M1'], ...six.map((_, i): Part => [`X${i}`, 'terminal', '-X1'])], six.map((x, i): Way => [`X${i}.t_bottom`, `M.t_${x}`, p]), true);
const contactors = (a: number, b: number) =>
  draw([['K1', 'contactor-3p', '-KM1'], ['K2', 'contactor-3p', '-KM2'], ['M', 'motor-3ph-6t', '-M1']], six.map((x, i): Way => [`K${i < 3 ? 1 : 2}.t${(i % 3) * 2 + 2}`, `M.t_${x}`, S('4G4', i < 3 ? a : b)]), true);
/** Two terminal strips with this many wires between them. */
const strips = (n: number, p: P | ((i: number) => P)) =>
  draw(Array.from({ length: n }, (_, i): Part[] => [[`A${i}`, 'terminal', `-X1:${i + 1}`], [`Z${i}`, 'terminal', '-X2']]).flat(), Array.from({ length: n }, (_, i): Way => [`A${i}.t_bottom`, `Z${i}.t_top`, typeof p === 'function' ? p(i) : p]), true);

const L = '3G1.5';
export const COUNTED: Counted[] = [
  { name: 'sockets in a chain', cables: [['3G2.5', 24, 0]], d: draw([G, F(), ...[0, 1, 2, 3].map((i): Part => [`S${i}`, 'socket-outlet'])], [...feed, ['F1.t2', 'S0.t1', S('3G2.5', 12)], ...[0, 1, 2].map((i): Way => [`S${i}.t2`, `S${i + 1}.t1`, S('3G2.5', 4)])]) },
  {
    name: 'lamps along a line',
    cables: [[L, 41, 0]],
    d: draw([G, F(), ...[0, 1, 2, 3].map((i): Part => [`L${i}`, 'luminaire'])], [...feed, ['F1.t2', 'J0', S(L, 20)], ['J0', 'L0.t_top', S(L, 2)], ['J0', 'J1', S(L, 5)], ['J1', 'L1.t_top', S(L, 2)], ['J1', 'J2', S(L, 5)], ['J2', 'L2.t_top', S(L, 2)], ['J2', 'L3.t_top', S(L, 5)]]),
  },
  { name: 'a branch without a length', cables: [['3G2.5', 25, 1]], d: draw([G, F(), ['S1', 'socket-outlet'], ['S2', 'socket-outlet']], [...feed, ['F1.t2', 'J0', S('3G2.5', 20)], ['J0', 'S1.t1', S('3G2.5', 5)], ['J0', 'S2.t1', S('3G2.5')]]) },
  { name: 'UPS', cables: [['5G16', 20, 0]], d: through('ups', S('5G16', 10), S('5G16', 10), ['t_in', 't_out']) },
  { name: 'drive', cables: [['4G2.5', 30, 0]], d: through('vfd', S('4G2.5', 15), S('4G2.5', 15), ['t_in', 't_out']) },
  { name: 'meter', cables: [['4x95', 20, 0]], d: through('energy-meter', S('4x95', 10), S('4x95', 10)) },
  { name: 'transformer', cables: [['3x95', 40, 0]], d: through('transformer-2w', S('3x95', 20), S('3x95', 20)) },
  { name: 'isolator, the same on both sides', cables: [['5G6', 20, 0]], d: through('disconnector', S('5G6', 20), S('5G6', 20)) },
  { name: 'isolator, no length before it', cables: [['4G2.5', 3, 1]], d: through('disconnector', S('4G2.5'), S('4G2.5', 3)) },
  { name: 'isolator, no length behind it', cables: [['4G2.5', 25, 1]], d: through('disconnector', S('4G2.5', 25), S('4G2.5')) },
  { name: 'isolator, no length at all', cables: [['4G2.5', 0, 2]], d: through('disconnector', S('4G2.5'), S('4G2.5')) },
  { name: 'isolator, only a length behind it', cables: [['', 5, 0], ['4G2.5', 25, 0]], d: through('disconnector', S('4G2.5', 25), S(undefined, 5)) },
  { name: 'current transformer', cables: [['4x95', 10, 1]], d: through('ct', S('4x95', 10), S('4x95')) },
  { name: 'soft starter and contactor', cables: [['4G10', 30, 0]], d: draw([G, F(), ['U', 'soft-starter'], ['K', 'contactor'], M()], [...feed, ['F1.t2', 'U.t_in', S('4G10', 15)], ['U.t_out', 'K.t1', S('4G10', 15)], ['K.t2', 'M1.t2', S('4G10', 15)]]) },
  { name: 'two feeders side by side', cables: [['4x95', 60, 0]], d: draw([G, F(), ['P', 'panelboard']], [...feed, ['F1.t2', 'P.t_in', S('4x95', 30)], ['F1.t2', 'P.t_in', S('4x95', 30)]]) },
  { name: 'a joint and two motors, all of 10 m', cables: [['3G2.5', 30, 0]], d: draw([G, F(), M(), M('M2')], [...feed, ['F1.t2', 'J', S('3G2.5', 10)], ['J', 'M1.t2', S('3G2.5', 10)], ['J', 'M2.t2', S('3G2.5', 10)]]) },
  { name: 'a ring', cables: [['3G2.5', 32, 0]], d: draw([G, F(), ...[0, 1, 2].map((i): Part => [`S${i}`, 'socket-outlet'])], [...feed, ['F1.t2', 'S0.t1', S('3G2.5', 8)], ['S0.t2', 'S1.t1', S('3G2.5', 8)], ['S1.t2', 'S2.t1', S('3G2.5', 8)], ['S2.t2', 'F1.t2', S('3G2.5', 8)]]) },
  { name: 'two strings of a solar array', cables: [['2x6', 60, 0], ['5G6', 30, 0]], d: draw([['P1', 'pv'], ['P2', 'pv'], ['I', 'inverter'], F()], [['P1.t_dc', 'J', S('2x6', 30)], ['P2.t_dc', 'J', S('2x6', 30)], ['J', 'I.t_dc'], ['I.t_ac', 'F1.t1', S('5G6', 30)]]) },
  { name: 'changeover', cables: [['5G16', 36, 0]], d: draw([G, ['G2', 'genset'], ['A', 'transfer-switch'], F()], [['G.t_bottom', 'A.t_normal', S('5G16', 12)], ['G2.t_out', 'A.t_emergency', S('5G16', 12)], ['A.t_load', 'F1.t1', S('5G16', 12)]]) },
  { name: 'heater with its neutral bar', cables: [[L, 10, 0]], d: draw([G, F(), ['H', 'heater']], [...feed, ['F1.t2', 'H.t1', S(L, 10)], ['H.t2', 'N', S(L, 10)]]) },
  { name: 'heater on two single cores', cables: [['1x2.5', 20, 0]], d: draw([G, F(), ['H', 'heater']], [...feed, ['F1.t2', 'H.t1', S('1x2.5', 10)], ['H.t2', 'N', S('1x2.5', 10)]]) },
  { name: 'heater, another length to the neutral bar', cables: [[L, 14, 0]], d: draw([G, F(), ['H', 'heater']], [...feed, ['F1.t2', 'H.t1', S(L, 10)], ['H.t2', 'N', S(L, 4)]]) },
  { name: 'one arrow out, two in', cables: [['5G10', 32, 0]], d: draw([G, F(), ['O', 'continuation-out', 'X'], ['I1', 'continuation-in', 'X'], ['I2', 'continuation-in', 'X'], F('Q1'), F('Q2')], [...feed, ['F1.t2', 'O.t1', S('5G10', 20)], ['I1.t1', 'Q1.t1', S('5G10', 5)], ['I2.t1', 'Q2.t1', S('5G10', 7)]]) },
  { name: 'one arrow out without a length, two in', cables: [['5G10', 40, 1]], d: draw([G, F(), ['O', 'continuation-out', 'X'], ['I1', 'continuation-in', 'X'], ['I2', 'continuation-in', 'X'], F('Q1'), F('Q2')], [...feed, ['F1.t2', 'O.t1', S('5G10')], ['I1.t1', 'Q1.t1', S('5G10', 20)], ['I2.t1', 'Q2.t1', S('5G10', 20)]]) },
  { name: 'a pair of arrows', cables: [['5G10', 20, 0]], d: draw([G, F(), ['O', 'continuation-out', 'X'], ['I1', 'continuation-in', 'X'], F('Q1')], [...feed, ['F1.t2', 'O.t1', S('5G10', 20)], ['I1.t1', 'Q1.t1', S('5G10')]]) },
  { name: 'two breakers to one pump', cables: [['5G4', 36, 0]], d: draw([G, F(), F('F2'), M()], [...feed, ['B', 'F2.t1'], ['F1.t2', 'M1.t1', S('5G4', 18)], ['F2.t2', 'M1.t3', S('5G4', 18)]]) },
  { name: 'lengths that are no metres', cables: [['', 0, 1], ['5G6', 50, 3]], d: draw([G, F(), ...[1, 2, 3, 4, 5].map((i) => M(`M${i}`))], [...feed, ...['0.1 km', '150 ft', '50m', '2 x 30'].map((l, i): Way => ['F1.t2', `M${i + 1}.t2`, S('5G6', l)]), ['F1.t2', 'M5.t2', S(undefined, '150 ft')]]) },
  { name: 'a bend with feet on one side', cables: [['5G6', 20, 1]], d: draw([G, F(), M()], [...feed, ['F1.t2', 'J', S('5G6', '150 ft')], ['J', 'M1.t2', S('5G6', 20)]]) },
  { name: 'a bend', cables: [['5G6', 20, 0]], d: draw([G, F(), M()], [...feed, ['F1.t2', 'J', S('5G6')], ['J', 'M1.t2', S(undefined, 20)]]) },

  { name: 'star-delta from two contactors', cables: [['4G4', 50, 0]], d: contactors(25, 25) },
  { name: 'star-delta, two lengths', cables: [['4G4', 55, 0]], d: contactors(25, 30) },
  { name: 'star-delta over a strip', cables: [['4G4', 50, 0]], d: starDelta(S('4G4', 25)) },
  { name: 'star-delta over a strip, with the type', cables: [['H07RN-F 4G4', 50, 0]], d: starDelta(S('4G4', 25, 'H07RN-F')) },
  { name: 'star-delta in one cable', cables: [['7G1.5', 25, 0]], d: starDelta(S('7G1.5', 25)) },
  { name: 'strip to strip, one', cables: [['4G1.5', 15, 0]], d: strips(4, S('4G1.5', 15)) },
  { name: 'strip to strip, two', cables: [['4G1.5', 30, 0]], d: strips(8, S('4G1.5', 15)) },
  { name: 'strip to strip, two with a type', cables: [['NYY-J 4x2.5', 30, 0]], d: strips(8, S('4x2.5', 15, 'NYY-J')) },
  { name: 'strip to strip, three of three cores', cables: [[L, 45, 0]], d: strips(9, S(L, 15)) },
  { name: 'strip to strip, two of 4/C', cables: [['4/C 10 AWG', 30, 0]], d: strips(8, S('4/C 10 AWG', 15)) },
  { name: 'strip to strip, a wire more than it has cores', cables: [['4G1.5', 30, 0]], d: strips(5, S('4G1.5', 15)) },
  { name: 'strip to strip, the second without a length', cables: [['4G1.5', 15, 1]], d: strips(8, (i) => S('4G1.5', i < 4 ? 15 : undefined)) },
  { name: 'strip to strip, single cores', cables: [['1x16', 45, 0]], d: strips(3, S('1x16', 15)) },
  { name: 'strip to strip, cores not said', cables: [['2.5 mm²', 15, 0]], d: strips(4, S('2.5 mm²', 15)) },
  { name: 'power and control side by side', cables: [['2x0.75', 20, 0], ['4G2.5', 20, 0]], d: strips(5, (i) => S(i < 3 ? '4G2.5' : '2x0.75', 20)) },
];
