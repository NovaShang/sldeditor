/**
 * What opening something affects, by the drawing. Somebody may act on it, so
 * every line was worked out by hand; the comment says why.
 *
 *   may    may stay on: "[G2]" what it is still connected to, "/Q2" by way of
 *          Q2 where that is its own source, "KM2?" a contactor without a
 *          position, "auto ATS" what changes over by itself
 *   off    goes off, no other supply drawn; "°" a feeder without a load
 *   other  goes off, "<G2>" is another supply on the drawing
 *   in/out what may keep its two sides live; "*" a line without a source
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import type { DiagramFile } from '../../src/model';
import { suppliedBy, supplyPath, type OtherSupply } from '../../src/lib/supply';
import { affectedCsv, affectedGroups, calculated, gapsOf } from '../../src/lib/supply-view';
import { isIncomerName } from '../../src/lib/incomer-name';
import { fifty } from './fifty-drawings';
import { radial, undrawn } from './undrawn-supplies';
import { ring, twoTransformers } from './supply-drawings';
import { ats, doubleFeed, generatorOnBar, highAndLow, inverter, stepUp, threeWindings, twoCables, ups, withoutSwitch } from './switching-drawings';

const short = (id: string) => id.replace(/^L-/, '');
const line = (list: string[]) => list.sort().join(' ');
const sources = (list: readonly OtherSupply[]) => list.map((x) => `${x.id}${x.line ? '*' : ''}${x.through ? `/${x.through}` : ''}`).sort();
const affected = (d: DiagramFile, id: string) => suppliedBy(d, compile(d), id);
function outcome(d: DiagramFile, id: string) {
  const s = affected(d, id);
  const name = (x: { id: string; noLoad?: true }) => short(x.id) + (x.noLoad ? '°' : '');
  const all = {
    now: s.now === 'live' ? '' : s.now,
    may: line(s.mayStay.map((x) => `${name(x)}[${[...sources(x.still), ...x.unset.map((u) => `${u}?`), ...(x.auto ? [`auto ${x.auto}`] : [])].join()}]`)),
    off: line(s.off.map(name)),
    other: line(s.offWithOther.map((x) => `${name(x)}<${sources(x.others).join()}>`)),
    in: sources(s.incoming).join(' '),
    out: sources(s.outgoing).join(' '),
    boards: s.unlinked || '',
    noSource: s.noSource,
  };
  expect(s.auto, 'may come back on its own').toBe(all.may.includes('auto '));
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v));
}

type Outcome = Partial<Record<'now' | 'may' | 'off' | 'other' | 'in' | 'out', string>> & { boards?: number; noSource?: true };
/** By the number of the drawing in `fifty`. */
const cases: Record<string, Record<string, Outcome>> = {
  // F1 hangs on G1; G2 is behind the open tie. B1 itself out: F1 has no other bar.
  '01': {
    H1: { other: 'F1<G2>', in: 'G1' },
    Q1: { other: 'F1<G2>', in: 'G1' },
    G1: { other: 'F1<G2>' },
    QC: { now: 'open', in: 'G1', out: 'G2' },
    B1: { off: 'F1', in: 'G1' },
    'G1.t_bottom>H1.t1': { other: 'F1<G2>', in: 'G1' },
    'H1.t2>Q1.t1': { other: 'F1<G2>', in: 'G1' },
  },
  // Tie closed: G2 holds B1. F2 has G2 on its own section, and G1 only over the tie.
  '02': {
    Q1: { may: 'F1[G2]', in: 'G1', out: 'G2' },
    H1: { may: 'F1[G2]', in: 'G1', out: 'G2' },
    QC: { in: 'G1', out: 'G2' },
    B1: { off: 'F1', in: 'G1', out: 'G2' },
  },
  '03': { Q1: { other: 'F1<G2>', in: 'G1' }, Q2: { other: 'F2<G1>', in: 'G2' } },
  // Q2 is closed on a line that QS2 keeps dead: its live side is the busbar.
  '04': { Q1: { other: 'N1<G2>', in: 'G1' }, QS2: { now: 'open', in: 'G2', out: 'G1' }, Q2: { in: 'G1' } },
  // The same source by the standby transformer. H0 and LV are common to both.
  '05': {
    Q1: { other: 'F1<G/Q2>', in: 'G' },
    T1: { other: 'F1<G/Q2>', in: 'G' },
    H1: { other: 'F1<G/Q2>', in: 'G' },
    H0: { off: 'F1', in: 'G' },
    LV: { off: 'F1', in: 'G' },
  },
  // T2 holds LV, and T1 with it from below.
  '06': {
    H1: { may: 'F1[G/Q2]', in: 'G', out: 'G' },
    Q1: { may: 'F1[G/Q2]', in: 'G', out: 'G' },
    T1: { may: 'F1[G/Q2]', in: 'G', out: 'G' },
    H0: { off: 'F1', in: 'G' },
    HV: { off: 'F1', in: 'G' },
  },
  // Over I2 G2 reaches SB, and from there B1. With B1 out N1 has nothing.
  '07': {
    Q1: { other: 'N1<G2> S1<G2>', in: 'G1' },
    P1: { other: 'S1<G2>', in: 'G1' },
    I1: { other: 'S1<G2>', in: 'G1' },
    G1: { other: 'N1<G2> S1<G2>' },
    B1: { off: 'N1', other: 'S1<G2>', in: 'G1' },
    'P1.t2>I1.t1': { other: 'S1<G2>', in: 'G1' },
  },
  '08': { Q1: { other: 'N1<G2> S1<G2>', in: 'G1' }, P1: { other: 'S1<G2>', in: 'G1' } },
  // R1 and R2 hang on S01, R3 on S03. The other way round is over S32, open.
  '09': {
    S01: { other: 'L1<G/S32> L2<G/S32>', in: 'G' },
    S10: { other: 'L1<G/S32> L2<G/S32>', in: 'G' },
    'S01.t2>S10.t2': { other: 'L1<G/S32> L2<G/S32>', in: 'G' },
    R1: { off: 'L1', other: 'L2<G/S32>', in: 'G' },
    S12: { other: 'L2<G/S32>', in: 'G' },
    Q0: { off: 'L1 L2 L3', in: 'G' },
    S32: { now: 'open', in: 'G', out: 'G' },
    T2: { off: 'L2', in: 'G' },
  },
  // Whether the generator starts and its breaker closes nobody can tell.
  '10': { Q1: { may: 'E1[auto ATS]', off: 'N1', in: 'G' }, QA: { may: 'E1[auto ATS]', in: 'G' }, QG: { now: 'open', in: 'GEN' } },
  // The ATS itself has both supplies at its inputs.
  '11': {
    Q1: { may: 'E1[auto ATS]', off: 'N1', in: 'G' },
    QA: { may: 'E1[auto ATS]', in: 'G' },
    EB: { off: 'E1', in: 'G' },
    ATS: { off: 'E1', in: 'G GEN' },
  },
  '12': { QN: { other: 'E1<GEN>', in: 'G' }, G: { other: 'E1<GEN>' }, EB: { off: 'E1', in: 'G' } },
  // QE has no position on the drawing: closed, as a breaker is drawn.
  '13': { QN: { may: 'E1[GEN]', in: 'G', out: 'GEN' }, G: { may: 'E1[GEN]' } },
  // Positions are set: KM2 is open.
  '14': {
    QN: { other: 'E1<GEN>', in: 'G' },
    KM1: { other: 'E1<GEN>', in: 'G' },
    KM2: { now: 'open', in: 'GEN', out: 'G' },
    EB: { off: 'E1', in: 'G' },
  },
  // Not set: KM2 may be closed.
  '15': { QN: { may: 'E1[GEN,KM2?]', in: 'G', out: 'GEN' } },
  // The bypass is open, so nothing hangs on QB, and nothing comes back out of the drive.
  '16': {
    QV: { other: 'M<G/KMB>', in: 'G' },
    VFD: { other: 'M<G/KMB>', in: 'G' },
    QB: { in: 'G' },
    Q1: { off: 'M', in: 'G' },
    KMB: { now: 'open', in: 'G', out: 'G' },
  },
  // Behind the UPS it may go on. The UPS does not feed MB: its bypass is open.
  '17': {
    QU: { may: 'U1[UPS]', in: 'G', out: 'UPS' },
    UPS: { other: 'U1<G/QBP>', in: 'G' },
    QO: { other: 'U1<G/QBP>', in: 'G UPS' },
    Q1: { may: 'U1[UPS]', off: 'N1', in: 'G', out: 'UPS' },
    QBP: { now: 'open', in: 'G', out: 'G UPS' },
    UB: { off: 'U1', in: 'G UPS' },
  },
  '18': { QU: { may: 'U1[UPS]', in: 'G', out: 'UPS' }, UPS: { other: 'U1<G/QBP>', in: 'G' } },
  // The UPS runs on its battery; the bypass is open.
  '19': { UB: { off: 'U1', in: 'UPS' }, QO: { other: 'U1<G>', in: 'UPS' }, UPS: { other: 'U1<G>' }, U1: { off: 'U1', in: 'UPS' } },
  '20': {
    Q1: { may: 'N1[BAT,PV]', in: 'G', out: 'BAT PV' },
    G: { may: 'N1[BAT,PV]' },
    // N1 has the grid without it.
    QPV: { in: 'BAT G', out: 'PV' },
    MB: { off: 'N1', in: 'G', out: 'BAT PV' },
  },
  '21': { QA: { other: 'F1<GB>', in: 'GA' }, GA: { other: 'F1<GB>' } },
  // Earthed, and a blown fuse: neither is a supply.
  '22': { Q1: { off: 'N1', in: 'G1' } },
  '23': { Q1: { off: 'N1', in: 'G1' } },
  '24': { Q1: { off: 'P-Lift° P-Pump°', in: 'G1' }, 'P-Pump': { off: 'P-Pump°', in: 'G1' } },
  '25': { Q1: { off: 'N1 P-Lift°', in: 'G1' } },
  // Two lines come in and the drawing does not say from where.
  '26': {
    QF1: { other: 'F1<QF2*>', in: 'QF1*', noSource: true },
    QF2: { other: 'F2<QF1*>', in: 'QF2*', noSource: true },
    F2: { off: 'F2', in: 'QF2*', noSource: true },
    B2: { off: 'F2', in: 'QF2*', noSource: true },
  },
  '27': {
    QF1: { may: 'F1[QF2*] F2[QF2*]', in: 'QF1*', out: 'QF2*', noSource: true },
    QF2: { may: 'F1[QF1*] F2[QF1*]', in: 'QF2*', out: 'QF1*', noSource: true },
    QC: { may: 'F1[QF1*] F2[QF2*]', in: 'QF1*', out: 'QF2*', noSource: true },
  },
  // Of a supply that is not drawn nothing is certain: F2 stays in the list of Q1.
  '28': { Q1: { may: 'F1[QF2*] F2[QF2*]', in: 'G1', out: 'QF2*' }, QF2: { may: 'F2[G1]', in: 'QF2*', out: 'G1' } },
  // The board on sheet 2 hangs on nobody knows what.
  '29': { Q1: { off: 'N1 P7', in: 'G', boards: 1 }, P7: { off: 'P7', in: 'G', boards: 1 }, Q0: { off: 'D1 D2', in: 'Q0*', noSource: true } },
  '30': { Q1: { off: 'N1 P7°', in: 'G', boards: 1 }, P7: { off: 'P7°', in: 'G', boards: 1 } },
  '31': { Q1: { off: 'D1° D2° N1', in: 'G' }, P7: { off: 'D1° D2°', in: 'G' } },
  // Over I2 and the link G2 reaches SB, and over I1 the main board A.
  '32': { Q1: { other: 'N1<G2> S1<G2>', in: 'G1' }, P1: { other: 'S1<G2>', in: 'G1' }, P2: { in: 'G2' }, I1: { other: 'S1<G2>', in: 'G1' } },
  '33': {
    Q1: { other: 'F1<G2> LX<G2>', in: 'G1' },
    QC1: { other: 'LX<G2>', in: 'G1' },
    QC2: { now: 'open', in: 'G2', out: 'G1' },
    Q2: { other: 'F2<G1>', in: 'G2' },
    BM: { off: 'LX', in: 'G1' },
  },
  '34': { QS1: { off: 'N1', in: 'G1' } },
  // Past the STS there is the bypass from the same line.
  '35': {
    Q1: { may: 'C1[auto STS]', in: 'G1' },
    STS: { other: 'C1<G1/QMB>', in: 'G1 G2' },
    QO: { other: 'C1<G1/QMB>', in: 'G1' },
    JA: { may: 'C1[auto STS]', in: 'G1' },
  },
  // Solar behind an open breaker feeds nothing, but there is voltage at it.
  '36': { Q1: { off: 'F1', in: 'G1' }, P1: { now: 'open', in: 'G1', out: 'PV' }, INV: { in: 'PV' }, PV: {} },
  // Over either tie; up through T2 or T1 nothing is offered.
  '37': {
    A1: { other: 'F1<G2>', in: 'G1' },
    HT1: { other: 'F1<G2>', in: 'G1' },
    T1: { other: 'F1<G2>', in: 'G1' },
    Q1: { other: 'F1<G2>', in: 'G1' },
    H1: { other: 'F1<G2>', in: 'G1' },
  },
  '38': { QC: { other: 'F2<G2>', in: 'G1' }, Q1: { other: 'F1<G2> F2<G2>', in: 'G1' }, G1: { other: 'F1<G2> F2<G2>' } },
  '39': { Q1: { off: 'F1° F2° F3°', in: 'G1', out: 'U' } },
  // Nothing goes back through a charger: N1 is off, the DC bar may stay on.
  '40': { Q1: { may: 'C1[BAT,G2]', off: 'N1', in: 'G1' }, R1: { may: 'C1[BAT,G2]', in: 'G1' }, G1: { may: 'C1[BAT,G2]', off: 'N1' } },
  '41': {
    Q1: { may: 'C1[G2,X1,X2]', off: 'N1', in: 'G1', out: 'X1' },
    R1: { may: 'C1[G2,X1,X2]', in: 'G1', out: 'X1' },
    X1: { may: 'C1[G2,X2]', in: 'G1', out: 'G2 X2' },
  },
  '42': { Q1: { may: 'C1[G2]', off: 'N1', in: 'G1' } },
  // An inverter may go either way.
  '43': { Q1: { may: 'C1[G2] N1[G2] N2[G2]', in: 'G1', out: 'G2' } },
  '44': { Q1: { may: 'C1[G2]', off: 'N1', in: 'G1' } },
  '45': { Q1: { other: 'F1<G2>', in: 'G1' } },
  // U1 is on G2 directly, and through the UPS on G1 as well.
  '46': { Q1: { may: 'U1[G2,UPS]', off: 'N1', in: 'G1', out: 'UPS' }, QU: { may: 'U1[G2,UPS]', in: 'G1', out: 'UPS' } },
  // U1 is nearest over the bypass; the UPS gives power back to MB over it too.
  '47': {
    QU: { may: 'U1[G1,UPS]', in: 'G1 UPS', out: 'UPS' },
    QBP: { may: 'U1[G1/UPS,UPS]', in: 'G1', out: 'G1 UPS' },
    UPS: { may: 'U1[G1]', in: 'G1', out: 'G1' },
  },
  // Two voltage transformers joined are no tie.
  '48': { Q1: { off: 'F1', in: 'G1' } },
  '49': { Q1: { off: 'LD', in: 'G1' }, LD: { in: 'G1' }, G1: { off: 'LD' } },
  '50': { Q1: { other: 'N1<G2,GEN>', in: 'G1' } },
};

/** Lines that go off with it and have no end on the drawing. */
const openEnds: Record<string, string> = {
  '24 Q1': 'P-Lift P-Pump',
  '24 P-Pump': 'P-Pump',
  '25 Q1': 'P-Lift',
  '30 Q1': 'P7',
  '30 P7': 'P7',
  '31 Q1': 'D1 D2',
  '31 P7': 'D1 D2',
  '39 Q1': 'F1 F2 F3',
};
/** Loads it has a part in that keep a supply of their own. */
const elsewhere: Record<string, number> = { '02 Q1': 1, '02 H1': 1, '02 B1': 1, '02 QC': 2, '20 QPV': 1, '28 QF2': 1 };

describe('fifty drawings', () => {
  it('has them all, each with every cut', () => {
    expect(Object.keys(cases).sort()).toEqual(Object.keys(fifty).map((k) => k.slice(0, 2)).sort());
    for (const [name, [, cuts]] of Object.entries(fifty)) expect(Object.keys(cases[name.slice(0, 2)]).sort(), name).toEqual([...cuts].sort());
  });
  it.each(Object.entries(fifty).flatMap(([name, [d, cuts]]) => cuts.map((cut) => [name, cut, d] as const)))('%s: %s', (name, cut, d) => {
    expect(outcome(d, cut)).toEqual(cases[name.slice(0, 2)][cut]);
    const s = affected(d, cut);
    expect([s.openEnds.map(short).sort().join(' '), s.elsewhere]).toEqual([openEnds[`${name.slice(0, 2)} ${cut}`] ?? '', elsewhere[`${name.slice(0, 2)} ${cut}`] ?? 0]);
  });
});

type Case = [drawing: string, cut: string, d: DiagramFile, expected: Outcome];
const more: Case[] = [
  ['ATS on normal', 'QG', ats(), { in: 'GEN' }],
  ['ATS on emergency', 'Q1', ats('emergency'), { off: 'N1', in: 'G' }],
  ['ATS on emergency', 'QG', ats('emergency'), { may: 'E1[auto ATS] E2[auto ATS]', in: 'GEN' }],
  ['ATS off', 'ATS', ats('off'), { now: 'open', in: 'G GEN' }],
  ['ATS off', 'EB', ats('off'), { now: 'dead' }],
  ['ATS, no grid drawn', 'Q1', ats('normal', false), { may: 'E1[auto ATS] E2[auto ATS]', off: 'N1', in: 'Q1*', noSource: true }],
  ['UPS', 'Q1', ups(), { may: 'U1[UPS] U2[UPS]', off: 'N1', in: 'G', out: 'UPS' }],
  ['solar', 'Q1', inverter('pv'), { may: 'N1[DC]', in: 'G', out: 'DC' }],
  ['solar', 'QPV', inverter('pv'), { in: 'G', out: 'DC' }],
  // Through an inverter a battery may feed back.
  ['battery', 'Q1', inverter('battery'), { may: 'N1[DC]', in: 'G', out: 'DC' }],
  ['generator, QG open', 'Q1', generatorOnBar(true), { other: 'N1<GEN>', in: 'G' }],
  ['generator, QG closed', 'Q1', generatorOnBar(false), { may: 'N1[GEN]', in: 'G', out: 'GEN' }],
  ['generator with a step-up transformer', 'H1', stepUp(), { may: 'F[GEN]', in: 'G', out: 'GEN' }],
  // F3 would have G2 only from below, up through T1: that is not said to be another supply.
  ['HV, tie open', 'H1', highAndLow(true), { off: 'F3', other: 'F1<G2>', in: 'G1' }],
  ['HV, tie open, no Q1', 'H1', withoutSwitch(highAndLow(true), 'Q1'), { off: 'F3', other: 'F1<G2>', in: 'G1' }],
  // The tie is closed: T1 is live from below, and F3 with it.
  ['HV, tie closed', 'H1', highAndLow(false), { may: 'F1[G2] F3[G2]', in: 'G1', out: 'G2' }],
  // One source, two feeders: the other one is I2.
  ['double feed, I2 open', 'P1', doubleFeed('open'), { other: 'S1<G/I2> S2<G/I2>', in: 'G' }],
  ['double feed, I2 open', 'P2', doubleFeed('open'), { in: 'G' }],
  ['double feed, both closed', 'P1', doubleFeed('closed'), { may: 'S1[G/I2] S2[G/I2]', in: 'G', out: 'G' }],
  // The ring is closed: S01 has a part in what F1 and F3 get. F2 has it only the long way round.
  ['ring', 'S01', ring(), { may: 'F1[G/S13] F3[G/S32]', in: 'G', out: 'G' }],
  ['ring', 'Q0', ring(), { off: 'F0 F1 F2 F3', in: 'G' }],
  ['three windings', 'T', threeWindings(), { off: 'F10 F35', in: 'G' }],
];

/** A supply without a source symbol. What it holds may stay on. */
const undrawnCases: Case[] = [
  // QX comes in from above. S1 is nearer to it, and hangs on G all the same.
  ['loose incomer on a sub-board', 'Q1', undrawn.subBoard, { may: 'N1[QX*] S1[QX*]', in: 'G', out: 'QX*' }],
  ['loose incomer on a sub-board', 'QS', undrawn.subBoard, { may: 'N1[G] S1[QX*]', in: 'QX*', out: 'G' }],
  ['incomer below, by its name', 'Q1', undrawn.below('2# 进线'), { may: 'F1[QX*]', in: 'G1', out: 'QX*' }],
  // Nothing tells this one from a spare feeder.
  ['switch below, named Q9', 'Q1', undrawn.below('Q9'), { off: 'F1 QX°', in: 'G1' }],
  ['three-phase supply symbol', 'Q1', undrawn.threePhase, { may: 'F1[S2]', in: 'G1', out: 'S2' }],
  ['upper busbar', 'Q1', undrawn.upperBar, { may: 'F1[UP]', in: 'G1', out: 'UP' }],
  // F2 hangs on UP2, and over the tie on UP1 as well.
  ['two upper busbars', 'H1', undrawn.upperBars, { may: 'F1[UP2] F2[UP2]', in: 'UP1', out: 'UP2', noSource: true }],
  ['two upper busbars', 'Q1', undrawn.upperBars, { may: 'F1[UP2] F2[UP2]', in: 'UP1', out: 'UP2', noSource: true }],
  ['two upper busbars', 'F1', undrawn.upperBars, { off: 'F1', in: 'UP1 UP2', noSource: true }],
  ['two incomers below, by their names', 'QI1', undrawn.namedBelow, { may: 'F1[QI2*] F2[QI2*]', in: 'QI1*', out: 'QI2*', noSource: true }],
  ['two incomers below, by their names', 'QC', undrawn.namedBelow, { may: 'F1[QI1*] F2[QI2*]', in: 'QI1*', out: 'QI2*', noSource: true }],
  ['arrow above, though an outgoing one', 'Q1', undrawn.arrowOut, { may: 'F1[Q2*] F2[Q2*]', in: 'G1', out: 'Q2*' }],
  ['terminal above', 'Q1', undrawn.terminal, { may: 'F1[Q2*] F2[Q2*]', in: 'G1', out: 'Q2*' }],
  // Solar or a battery is left out more often than not.
  ['inverter with nothing behind it', 'Q1', undrawn.inverter, { may: 'F1[INV*]', in: 'G1', out: 'INV*' }],
  ['upright busbar', 'Q1', undrawn.upright, { may: 'F1[Q2*]', in: 'G1', out: 'Q2*' }],
];

describe('supplies that are not drawn', () => {
  it.each(undrawnCases)('%s: %s', (_, cut, d, expected) => {
    expect(outcome(d, cut)).toEqual(expected);
  });
  it.each(['Incomer 2', 'Main 2', 'Einspeisung 2', 'Acometida 2', 'Arrivée 2', 'Entrada 2', 'Ввод 2', '受電盤2', '2# 进线', 'ورودی 2', 'قاطع رئيسي 2', 'מפסק ראשי 2'])('an incomer by its name: %s', (name) => {
    expect(outcome(undrawn.below(name), 'Q1').may).toBe('F1[QX*]');
  });
  it.each([
    ['Supply 2', 'Grid 2', 'Utility B', 'Feed B', 'Fed from TX2', 'From MSB-B', 'Generator', 'Genset', 'Main supply', '2nd supply', 'TM2'],
    ['2#电源', '电源2', '备用电源', '受电2', '来自2#变压器', '变低压2', '2#变压器', '柴发', '发电机进线', '電源2', '引込2', '発電機'],
    ['EVU 2', 'Netz 2', 'Trafo 2', 'von NSHV 1', 'Red 2', 'Alimentación 2', 'Rede 2', 'Réseau 2', 'Alimentation 2', 'Сеть 2', 'Питание 2', 'مدخل 2', 'شبكة 2', 'شبکه 2', 'הזנה 2', 'רשת 2'],
  ].flat())('a supply by its name: %s', (name) => {
    expect(isIncomerName(name)).toBe(true);
  });
  it('a transformer is where a low-voltage board is fed from, and a feeder at high voltage', () => {
    expect(['Trafo 1', '1#变压器', 'TM1'].map((x) => [isIncomerName(x), isIncomerName(x, true)])).toEqual([[true, false], [true, false], [true, false]]);
  });
  it.each([
    ['Power supply', 'Power supply 2', 'UPS supply fan', 'Supply fan', 'Feed pump', 'Generator heater', 'Utility room', 'redundant', 'Redundant pump', 'Main pump 2', 'Netzteil', 'Fromage', 'Vonovia'],
    ['电源插座', '开关电源', '消防电源', 'UPS电源', '发电机房照明', '电源箱', 'Red lamp', 'Rede de esgoto', 'Alimentation pompe', 'Сетевой шкаф', 'Line 2', 'A1', ''],
  ].flat())('a feeder by its name: "%s"', (name) => {
    expect(isIncomerName(name)).toBe(false);
  });
  it.each(['Main pump', 'General lighting', 'Alumbrado general', 'Luces entrada', 'QF', 'Spare', 'P7', '备用', 'תאורת כניסה'])('no incomer by its name: %s', (name) => {
    expect(outcome(undrawn.below(name), 'Q1').off).toBe('F1 QX°');
  });
  it.each([['arrow', 'below'], ['terminal', 'below'], ['loose', 'below'], ['arrow', 'above'], ['terminal', 'above'], ['loose', 'above']] as const)('feeders of a radial board that end in: %s, %s', (kind, at) => {
    const s = affected(radial(kind, at), 'Q1');
    expect(s.mayStay).toEqual([]);
    expect(s.off).toHaveLength(6);
  });
});

describe('lines whose end is not drawn', () => {
  it.each([
    ['transformer below, its other side open', undrawn.transformerBelow, 'Q2'],
    ['a spare one, or an incomer', undrawn.below('Q9'), 'QX'],
    ['four above', undrawn.looseAbove(4), 'U0 U1 U2 U3'],
    ['five above', undrawn.looseAbove(5), 'U0 U1 U2 U3 U4'],
    ['loads above as well', undrawn.loadsAbove, 'Q2'],
    ['a symbol of their own', undrawn.ownSymbol, 'Q2'],
    ['an arrow', radial('arrow', 'below'), 'P1 P2 P3 P4 P5'],
    ['a terminal', radial('terminal', 'above'), 'P1 P2 P3 P4 P5'],
  ])('%s', (_, d, expected) => {
    const s = affected(d, 'Q1');
    expect(s.mayStay).toEqual([]);
    expect(s.off.map((x) => short(x.id))).toContain('F1');
    expect(s.openEnds.sort().join(' ')).toBe(expected);
  });
  it('and by a name that says so it is a supply', () => {
    const s = affected(undrawn.below('2#电源'), 'Q1');
    expect([s.openEnds, s.mayStay.map((x) => short(x.id)), s.outgoing.map((x) => x.id)]).toEqual([[], ['F1'], ['QX']]);
  });
  it('said of the line itself too', () => {
    expect(affected(undrawn.below('Q9'), 'QX').openEnds).toEqual(['QX']);
  });
  it('not of a load, a capacitor or a drawn supply', () => {
    const d = undrawn.below('Q9');
    const more = (kind: string) => ({ ...d, elements: [...d.elements, { id: 'E', kind, name: 'E' }], wires: [...d.wires!, { id: 'w', ends: ['QX.t2', `E.${{ load: 't_top', 'shunt-capacitor': 't1', 'grid-source': 't_bottom' }[kind]}`] as [string, string] }] });
    for (const kind of ['load', 'shunt-capacitor', 'grid-source']) expect(affected(more(kind), 'Q1').openEnds, kind).toEqual([]);
  });
});

describe('a load that is in no list', () => {
  const opened = (d: DiagramFile, id: string): DiagramFile => ({ ...d, elements: d.elements.map((e) => (e.id === id ? { ...e, state: { ...e.state, open: true } } : e)) });
  const active = (d: DiagramFile, id: string) => supplyPath(d, compile(d), id).routes.some((r) => r.active && r.end.kind === 'source');
  const all: [string, DiagramFile][] = [
    ...Object.entries(fifty).map(([name, [d]]): [string, DiagramFile] => [name, d]),
    ...[...more, ...undrawnCases].map(([name, , d]): [string, DiagramFile] => [name, d]),
  ];
  it('keeps its supply with the switch open, whichever switch it is', () => {
    let n = 0;
    for (const [name, d] of all) {
      const m = compile(d);
      const loads = d.elements.filter((e) => e.kind === 'load' && active(d, e.id)).map((e) => e.id);
      for (const e of d.elements) {
        if (!m.elements.get(e.id)?.libraryDef?.state?.some((x) => x.name === 'open') || e.state?.open === true) continue;
        const s = suppliedBy(d, m, e.id);
        const listed = new Set([...s.mayStay, ...s.off, ...s.offWithOther].map((x) => x.id));
        const after = opened(d, e.id);
        for (const l of loads.filter((x) => !listed.has(x))) {
          n++;
          expect(active(after, l), `${name}: ${e.id} open, ${l}`).toBe(true);
        }
      }
    }
    expect(n).toBeGreaterThan(100);
  });
  it('the tie of two sections leaves both on their own supply', () => {
    const s = affected(twoTransformers('closed'), 'QC');
    expect([s.mayStay, s.off, s.offWithOther, s.elsewhere]).toEqual([[], [], [], 2]);
    expect(s.outgoing).toHaveLength(1);
  });
});

describe('what opening something affects', () => {
  it.each(more)('%s: %s', (_, cut, d, expected) => {
    expect(outcome(d, cut)).toEqual(expected);
  });
  it('counts the switches nobody has given a position', () => {
    const d = twoTransformers('open');
    // Q1, F1, Q2, F2; QC is said to be open.
    expect(affected(d, 'Q1').unset).toBe(4);
  });
  it('lights what goes off and what may stay on apart', () => {
    const s = affected(ats(), 'Q1');
    for (const id of ['Q1', 'MB', 'N1', 'L-N1', 'QA']) expect(s.ids, id).toContain(id);
    for (const id of ['ATS', 'EB', 'E1', 'L-E1', 'EB>E1.t1']) expect(s.maybeIds, id).toContain(id);
    expect(s.ids.filter((x) => s.maybeIds.includes(x))).toEqual([]);
    expect(s.maybeIds).not.toContain('GEN');
  });
});
describe('the way up', () => {
  const routes = (d: DiagramFile, id: string) => supplyPath(d, compile(d), id).routes;
  it('two feeders from one source are two ways', () => {
    expect(routes(doubleFeed('open'), 'L-S1').map((r) => [r.active, r.end, r.openAt, r.levels.map((l) => l.id)])).toEqual([
      [true, { kind: 'source', id: 'G' }, [], ['S1', 'I1', 'P1', 'Q1', 'G']],
      [false, { kind: 'source', id: 'G' }, ['I2'], ['S1', 'I2', 'P2', 'Q1', 'G']],
    ]);
    expect(routes(doubleFeed('closed'), 'L-S1').map((r) => r.active)).toEqual([true, true]);
  });
  it('not into a transfer switch and out of its other input, nor up through a transformer', () => {
    expect(routes(ats(), 'L-N1').map((r) => r.end)).toEqual([{ kind: 'source', id: 'G' }]);
    expect(routes(ats(), 'QG').map((r) => r.end)).toEqual([{ kind: 'source', id: 'GEN' }]);
    expect(routes(highAndLow(false), 'L-F3').map((r) => r.end)).toEqual([{ kind: 'source', id: 'G1' }]);
    expect(routes(highAndLow(false), 'L-F1')).toHaveLength(2);
  });
  it('a three-winding transformer is a level with all it feeds; a UPS is a level of its own', () => {
    // 5000 + 3000 kW of 40 MVA.
    expect(routes(threeWindings(), 'L-F10')[0].levels.find((l) => l.id === 'T')).toMatchObject({ kind: 'transformer', kva: 8000, ratingKVA: 40000, over: false });
    expect(routes(ups(), 'L-U1')[0].levels.find((l) => l.id === 'UPS')).toMatchObject({ kind: 'ups', kva: 27, ratingKVA: 60 });
  });
  it('voltage drop over both cables of a circuit', () => {
    // 30 kW, cos φ 0.85, 400 V: 50.9 A. By the resistance alone, 0.0225 Ω mm²/m:
    // √3 × 50.9 × 0.0225 × 0.85 × (100 / 16 + 60 / 10) / 400 = 5.2 %, reactance on top.
    const both = routes(twoCables(), 'L')[0].drop!.percent;
    expect(both).toBeGreaterThan(5.1);
    expect(both).toBeLessThan(5.5);
    // One cable cut in two by a device has its length on both halves.
    const cutInTwo = routes(twoCables({ size: '4x16', length: 100 }), 'L')[0].drop!.percent;
    expect(cutInTwo).toBeLessThan(both * 0.6);
  });
  it('400 entered for a voltage in kV gives no current, but a hint', () => {
    const d = ats();
    const wrong = { ...d, elements: d.elements.map((e) => (e.id === 'G' ? { ...e, params: {} } : e)), buses: d.buses!.map((b) => ({ ...b, params: { Un: 400 } })) };
    const [r] = routes(wrong, 'L-N1');
    expect(r.levels.every((l) => l.amps === undefined)).toBe(true);
    expect(gapsOf(wrong, compile(wrong), r)).toMatchObject({ typedVolts: 400, voltage: false });
    expect(calculated(r)).toBe(false);
    // 110 kV with the devices of 110 kV is 110 kV.
    expect(routes(threeWindings(), 'L-F10')[0].levels.at(-1)!.amps).toBeCloseTo(8000 / (Math.sqrt(3) * 110), 1);
  });
  it('says how a load is shared only where a share is shown', () => {
    const of = (d: DiagramFile, id: string) => gapsOf(d, compile(d), routes(d, id)[0]).shared;
    expect(of(twoTransformers('closed'), 'L-F1')).toBe('byRating');
    expect(of(ring(), 'L-F3')).toBe('unknown');
    expect(of(twoTransformers('open'), 'L-F1')).toBeUndefined();
  });
});

describe('the list to take along', () => {
  it('has the warning first, what may stay on before the rest, and marks what has no figure', () => {
    const [d] = fifty['11 ATS, QG closed'];
    const csv = affectedCsv(
      affectedGroups(affected(d, 'Q1')),
      { above: ['Warning', 'Q1'], head: ['Circuit', 'Load', 'Sheet', 'kW', 'By the drawing'], said: (g) => g.kind, noPower: 'no power', noLoad: 'no load' },
      short,
    );
    expect(csv.slice(1).split('\r\n')).toEqual(['"Warning"', '"Q1"', '', '"Circuit","Load","Sheet","kW","By the drawing"', '"E1","load E1","","20","mayStay"', '"N1","load N1","","20","off"']);
  });
  it('and still says what it is about with nothing on it', () => {
    expect(affectedCsv([], { above: ['Warning', 'Q1'], head: ['Circuit'], said: () => '', noPower: '', noLoad: '' }, short).slice(1)).toBe('"Warning"\r\n"Q1"\r\n');
  });
});
