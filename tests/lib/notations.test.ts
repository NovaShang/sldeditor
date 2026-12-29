/**
 * How breakers, cables and residual current are written in seven countries, and
 * what each comes to. Written by hand from the text. "?" is not read, and then
 * the cell is marked; what follows "+" is the part that is not used, which is
 * marked too.
 */

import { describe, expect, it } from 'vitest';
import { readBreaker, readCable, readRcd } from '../../src/lib/cell-text';
import { coresIn } from '../../src/lib/cable-runs';
import { readCableSize } from '../../src/lib/sizing';

const rest = (r?: string) => (r ? ` + ${r}` : '');
const breaker = (text: string): string => {
  const b = readBreaker(text, 'en');
  return b ? [`${b.curve ?? ''}${b.amps}`, b.poles && `${b.poles}P`, b.mA && `${b.mA}mA`, b.rcdType].filter(Boolean).join(' ') + rest(b.rest) : '?';
};
const cable = (text: string): string => {
  const c = readCable(text);
  return c ? [c.type, c.size].filter(Boolean).join(' ') + rest(c.rest) : '?';
};
const rcd = (text: string): string => {
  const r = readRcd(text, 'en');
  return r ? [r.mA && `${r.mA}mA`, r.type].filter(Boolean).join(' ') + rest(r.rest) : '?';
};

const BREAKERS: [string, string][] = [
  // Chinese
  ['C16', 'C16'], ['C16/1P', 'C16 1P'], ['C16A/2P', 'C16 2P'], ['1P C16', 'C16 1P'], ['1P10A', '10 1P'], ['3P 63A', '63 3P'], ['2P-20A', '20 2P'], ['C型16A', 'C16'],
  ['DZ47-63 C20', 'C20 + DZ47-63'], ['DZ47-63/3P D25', 'D25 3P + DZ47-63'], ['NXB-63 2P C32', 'C32 2P + NXB-63'], ['NXB-63 C32/3', 'C32 3P + NXB-63'], ['CM1-100M/3300 63A', '63 + CM1-100M/3300'],
  ['250A/3P(整定200A)', '200 3P + 250A'], ['100A/40A', '40 + 100A'], ['63A(50A)', '50 + 63A'], ['100/3P 整定50A', '50 3P + 100'], ['C16 漏电30mA', 'C16 30mA'], ['C16/2P/0.03A', 'C16 2P 30mA'],
  ['MCB1-1P+N-C16-0.03A', 'C16 1P 30mA + MCB1'], ['C20/2P-30mA-A型', 'C20 2P 30mA A'], ['iC65N-C16/2P+VE30mA', 'C16 2P 30mA + iC65N'], ['DZ47LE-32 C16 30mA', 'C16 30mA + DZ47LE-32'], ['C65N-D/3P-25A', '25 3P + C65N-D'],
  ['C16x2', '?'], ['9-14A', '?'],
  // German
  ['B16', 'B16'], ['B16A', 'B16'], ['B 16 A', 'B16'], ['B16/1', 'B16 1P'], ['B16/3', 'B16 3P'], ['B16/4', 'B16 4P'], ['C16-3', 'C16 3P'], ['16A 3', '16 3P'], ['16A/3', '16 3P'], ['3xB16', 'B16 3P'], ['3 x 16 A', '16 3P'],
  ['B16 3-pol', 'B16 3P'], ['B16 3polig', 'B16 3P'], ['3pol B16', 'B16 3P'], ['C16 3p+N', 'C16 3P'], ['2xC16', '?'], ['LS B16/1+N', 'B16 1P + LS'], ['GSH202 C16/0.03', 'C16 30mA + GSH202'], ['FI/LS B16 30mA', 'B16 30mA'], ['B16/0,03 A', 'B16 30mA'], ['NH00 63A', '63 + NH00'], ['35 A gG', '35 + gG'],
  // British
  ['Type B 32A', 'B32'], ['32A Type C', 'C32'], ['B32 SP', 'B32 1P'], ['63A TP', '63 3P'], ['TPN 100A', '100 3P'], ['RCBO B16 30mA A', 'B16 30mA A'], ['RCBO 20A 30mA type A', '20 30mA A'], ['100A MCCB', '100 + MCCB'], ['63A DP', '63 2P'],
  // American
  ['20/1', '20 1P'], ['40/3', '40 3P'], ['20A/1P', '20 1P'], ['30A-2P', '30 2P'], ['225/100', '100 + 225A'], ['20A 1P GFCI', '20 1P + GFCI'], ['400AF/300AT', '300 + 400A'], ['60 A, 3 pole', '60 3P'],
  // French, Spanish
  ['10 A C', 'C10'], ['C16 III', 'C16 3P'], ['16A courbe C', 'C16'], ['4x25A C', 'C25 4P'], ['2x16 A', '16 2P'], ['iC60N 3P C20', 'C20 3P + iC60N'], ['NSX160N TM125D', '125 + NSX160N'], ['C16 30mA AC', 'C16 30mA AC'],
  // Japanese
  ['MCCB 2P 50AF/20AT', '20 2P + MCCB 50AF'], ['50/20', '20 + 50A'], ['3P50AF/30AT', '30 3P + 50AF'], ['ELB 2P 50AF/20AT 30mA', '20 2P 30mA + 50AF'],
];

const CABLES: [string, string][] = [
  // Chinese
  ['BV-3×2.5', 'BV 3×2.5'], ['BV2.5', 'BV 2.5'], ['BV-2.5', 'BV 2.5'], ['3×2.5', '3×2.5'], ['YJV-4×70+1×35', 'YJV 4×70+1×35'], ['YJV-5*6', 'YJV 5×6'], ['YJV22-4×70', 'YJV22 4×70'], ['BV-3×2.5-SC20', 'BV 3×2.5 + SC20'],
  ['WDZ-YJY-4×16+E16', 'WDZ-YJY 4×16+E16'], ['YJV-0.6/1kV-3x25+2x16', 'YJV-0.6/1kV 3×25+2×16'], ['2.5mm²×3', '3×2.5'], ['2.5平方', '2.5'], ['3根BV2.5', 'BV 3×2.5'], ['双拼YJV-4×70', 'YJV 2×(4×70)'], ['2根YJV-4×35', 'YJV 2×(4×35)'], ['2根(4×70)', '2×(4×70)'],
  ['YJV-2(4×70)', 'YJV 2×(4×70)'], ['2(YJV-4×70)', 'YJV 2×(4×70)'], ['2-YJV-4×70', 'YJV 2×(4×70)'], ['YJV 4×70 双根', 'YJV 2×(4×70)'], ['2×(YJV 3×70+2×35)', 'YJV 2×(3×70+2×35)'], ['YJV22-2×4×70', 'YJV22 2×(4×70)'], ['YJV-4×35×2', 'YJV 2×(4×35)'],
  ['4(1×16)+1×16', '4×(1×16)+1×16'], ['BV-5(1×16)', 'BV 5×(1×16)'], ['YJV-2x(4x1x70)', 'YJV 2×(4×(1×70))'], ['2(YJV-4×70', '?'], ['8×6×7', '?'], ['CAT6', '?'], ['YJV-3×2.5+PE', 'YJV 3×2.5+PE'], ['3x2.5 + PE', '3×2.5+PE'], ['3x1.5+N+PE', '3×1.5+N+PE'], ['3×2.5+E', '3×2.5+E'], ['BV-3×2.5+PE-SC20', 'BV 3×2.5+PE + SC20'], ['Cat 6A', '?'], ['(3x35+1x16)', '3×35+1×16'], ['2 NYM-J 3x2,5', 'NYM-J 2×(3×2.5)'], ['2 cables 3x2.5', '2×(3×2.5)'], ['2x3G2.5', '2×(3G2.5)'],
  // German
  ['NYM-J 3x1,5', 'NYM-J 3×1.5'], ['NYM-J 5 x 2,5 mm²', 'NYM-J 5×2.5'], ['5x2,5²', '5×2.5'], ['H07V-K 5x1x16', 'H07V-K 5×(1×16)'], ['NYY-J 4x70', 'NYY-J 4×70'], ['2xNYY-J 4x70', 'NYY-J 2×(4×70)'], ['2 x NYY-J 4x70', 'NYY-J 2×(4×70)'], ['NYCWY 3x70/35', 'NYCWY 3×70/35'], ['2x(3x70/35)', '2×(3×70/35)'],
  // British
  ['2.5/1.5', '2.5/1.5'], ['4C x 95mm² + 50mm² CPC', '4×95+PE50'], ['3C x 35', '3×35'], ['4Cx16+E16', '4×16+E16'], ['2 sets 4 x 1C 95', '2×(4×(1×95))'], ['2 runs 4x70', '2×(4×70)'], ['4x1c16', '4×(1×16)'], ['4x1x16', '4×(1×16)'], ['2x(4x1x35)', '2×(4×(1×35))'], ['2//4x70', '2×(4×70)'], ['4x35 x2', '2×(4×35)'], ['4C×35 //2', '2×(4×35)'],
  ['(3x35+1x16)x2', '2×(3×35+1×16)'], ['4x1x16/16', '4×(1×16)/16'], ['3x(1x35)/16', '3×(1×35)/16'], ['5 x 4.0 SWA', '5×4.0 + SWA'], ['4C x 4', '4×4'], ['3C x 35 + E', '3×35+E'],
  // American
  ['3 #12 + 1 #12 G THHN', 'THHN 3 #12 + 1 #12 G'], ['2 sets 3#4/0', '2 sets 3#4/0'], ['(2) 3 #4/0 + #2 G', '2 sets 3 #4/0 + #2 G'], ['3-#500 KCMIL', '3-#500 KCMIL'], ['4#3/0+1#4G ×2', '2 sets 4#3/0+1#4G'],
  // French, Spanish
  ['3G2,5', '3G2.5'], ['U1000R2V 5G6', 'U1000R2V 5G6'], ['4x25+16', '4×25+16'], ['2 x U1000R2V 4x70', 'U1000R2V 2×(4×70)'], ['H07V-U 3G1,5', 'H07V-U 3G1.5'], ['4x2,5+TT', '4×2.5+PE'], ['RZ1-K 5G16', 'RZ1-K 5G16'],
  // Japanese
  ['VVF2.0-3C', 'VVF 3×3.14'], ['CV5.5sq-3C', 'CV 3×5.5'], ['IV5.5sq×3', 'IV 3×5.5'], ['CV 3C-14sq', '?'],
];

const RCDS: [string, string][] = [
  ['30', '30mA'], ['30mA', '30mA'], ['30 mA A', '30mA A'], ['30mA/AC型', '30mA AC'], ['30mA A型', '30mA A'], ['0.03A', '30mA'], ['0,03 A', '30mA'], ['0.03', '30mA'], ['A', 'A'], ['AC', 'AC'], ['Type B', 'B'], ['Typ F', 'F'], ['30 mA Typ F', '30mA F'], ['30 mA type A', '30mA A'], ['30 A', '30mA A'],
  ['40A/30mA', '30mA + 40A'], ['63A 30mA', '30mA + 63A'], ['40/0,03', '30mA + 40'], ['40/0,03A', '30mA + 40'], ['0,03/40 A', '30mA + 40 A'], ['25A/30mA type A', '30mA A + 25A'], ['30mA/0.1s', '30mA + 0.1s'], ['100mA S', '100mA + S'], ['300 mA type S', '300mA + type S'], ['Vigi 30', '30mA'], ['Vigi 30mA', '30mA'], ['IΔn 30mA', '30mA'], ['IΔn=30 mA', '30mA'], ['漏电30mA', '30mA'], ['A 30', '30mA A'], ['300mA', '300mA'], ['2P 40A 30mA', '30mA + 2P 40A'],
  ['是', '?'], ['yes', '?'], ['有', '?'], ['30/40', '?'], ['RCD 1', '?'], ['F2', '?'], ['B16', '?'],
];

describe('as it is written', () => {
  it.each(BREAKERS)('breaker %s', (text, want) => expect(breaker(text)).toBe(want));
  it.each(CABLES)('cable %s', (text, want) => expect(cable(text)).toBe(want));
  it.each(RCDS)('residual current %s', (text, want) => expect(rcd(text)).toBe(want));
  it('enough of them', () => expect([BREAKERS.length >= 60, CABLES.length >= 60, RCDS.length >= 30]).toEqual([true, true, true]));
});

describe('no number gets lost', () => {
  const numbers = (s: string) => [...s.replace(/mm[²2]|²/g, ' ').normalize('NFKC').replace(/,(?=\d)/g, '.').matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  /** Each number of the text is in a field or in what is marked. */
  const lost = (text: string, fields: string) => {
    const there = numbers(fields);
    return numbers(text).filter((n) => {
      const i = there.findIndex((x) => x === n || x === n * 1000);
      if (i >= 0) there.splice(i, 1);
      return i < 0;
    });
  };
  it.each(BREAKERS)('breaker %s', (text) => {
    if (breaker(text) !== '?') expect(lost(text, breaker(text))).toEqual([]);
  });
  it.each(CABLES)('cable %s', (text) => {
    const round = readCable(text)?.round;
    if (cable(text) !== '?') expect(lost(text, `${cable(text)} ${round?.[0] ?? ''}`)).toEqual([]);
  });
  it.each(RCDS)('residual current %s', (text) => {
    if (rcd(text) !== '?') expect(lost(text, rcd(text))).toEqual([]);
  });
  it.each(CABLES)('no count in the type: %s', (text) => {
    const type = readCable(text)?.type?.replace(/\d+(?:\.\d+)?\/\d+kV/, '') ?? '';
    expect(type).not.toMatch(/(?:^|[\s-])\d|[根拼双]|sets?|runs?/i);
  });
});

describe('cables side by side', () => {
  it.each<[string, number, number]>([
    ['4×70', 1, 4], ['2×(4×70)', 2, 8], ['2×(4×(1×35))', 2, 8], ['4×(1×16)', 1, 4], ['4×1×16', 1, 4], ['2×(3×70+2×35)', 2, 10], ['4×(1×16)+PE16', 1, 5], ['2×4×70', 2, 8], ['3×(4×(1×95)+1×50)', 3, 15],
  ])('%s', (size, runs, cores) => expect([readCableSize(size)?.runs, coresIn(size)]).toEqual([runs, cores]));
});
