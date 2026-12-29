/** What a cell of the circuit table says, in the ways people write it. */

import { describe, expect, it } from 'vitest';
import { isAutoWord, readBreaker, readCable, readLength, readPhase, readPower, readRcd, readShare } from '../../src/lib/cell-text';

describe('cells of a table of circuits', () => {
  it.each([
    ['2,2', { kw: 2.2 }], ['２.２', { kw: 2.2 }], ['٢٫٢', { kw: 2.2 }], ['۲٫۲', { kw: 2.2 }], ['2.2kW', { kw: 2.2 }], ['2200 W', { kw: 2.2 }],
    ['3 hp', { kw: 2.237, hp: 3 }], ['11千瓦', { kw: 11 }], ['1,250', { ambiguous: ['1250', '1.25'] }], ['1,250 kW', { ambiguous: ['1250', '1.25'] }],
    ['5 kVA', null], ['2x2.2 kW', null], ['abc', null], ['-3', null], ['0', null], ['2.2 kW fan', null],
  ])('power %s', (text, is) => expect(readPower(text, 'zh')).toEqual(is));

  it('a number alone is in the unit of its column', () => {
    expect(readPower('1,500', 'en', 'W')).toEqual({ kw: 1.5 });
    expect(readPower('900', 'en', 'W')).toEqual({ kw: 0.9 });
    expect(readPower('3', 'en', 'hp')).toEqual({ kw: 2.237, hp: 3 });
    expect(readPower('2.2 kW', 'en', 'W')).toEqual({ kw: 2.2 });
    expect(readLength('100', 'en', 'ft')).toBe(30.5);
  });

  it.each([['25', 25], ['25 米', 25], ['12,5m', 12.5], ['80 ft', 24.4], ['25 kW', null], ['near', null]])('length %s', (text, is) => expect(readLength(text, 'de')).toEqual(is));

  it.each([['0.8', 0.8], ['80%', 0.8], ['0,8', 0.8], ['1', 1], ['2', null], ['0', null]])('demand factor %s', (text, is) => expect(readShare(text, 'de')).toBe(is));

  it.each([
    ['L2', { phases: 1, line: 1 }], ['b相', { phases: 1, line: 1 }], ['三相', { phases: 3 }], ['3P+N', { phases: 3, poles: 3 }], ['2P', { phases: 1, poles: 2 }],
    ['3', { phases: 3 }], ['1', { phases: 1 }], ['ABC', { phases: 3 }], ['L1/L2/L3', { phases: 3 }], ['einphasig', { phases: 1 }], ['three-phase', { phases: 3 }], ['5', null], ['x', null],
  ])('phase %s', (text, is) => expect(readPhase(text, 'en')).toEqual(is));

  it.each([
    ['C16', { amps: 16, curve: 'C' }], ['16', { amps: 16 }], ['16 A', { amps: 16 }], ['b10', { amps: 10, curve: 'B' }], ['С16', { amps: 16, curve: 'C' }],
    ['C16/3P', { amps: 16, curve: 'C', poles: 3 }], ['NXB-63 C20/1P', { amps: 20, curve: 'C', poles: 1, rest: 'NXB-63' }], ['MCB 3P 20A', { amps: 20, poles: 3, rest: 'MCB' }],
    ['3P 25', { amps: 25, poles: 3 }], ['NXB-63', null], ['yes', null],
  ])('breaker %s', (text, is) => expect(readBreaker(text, 'en')).toEqual(is));

  it.each([
    ['30', { mA: 30 }], ['30 mA', { mA: 30 }], ['30 mA A', { mA: 30, type: 'A' }], ['30mA/AC型', { mA: 30, type: 'AC' }], ['0.03A', { mA: 30 }], ['30 A', { mA: 30, type: 'A' }],
    ['F 型', { type: 'F' }], ['Typ B', { type: 'B' }], ['300 mA', { mA: 300 }], ['yes', null],
  ])('residual current %s', (text, is) => expect(readRcd(text, 'en')).toEqual(is));

  it.each([
    ['3G2.5', { size: '3G2.5' }], ['3g2,5 mm2', { size: '3G2.5' }], ['2.5', { size: '2.5' }], ['4 平方', { size: '4' }], ['YJV-5*6', { size: '5×6', type: 'YJV' }],
    ['BV-3x2.5-SC20', { size: '3×2.5', type: 'BV', rest: 'SC20' }], ['ZR-YJV-0.6/1kV 4x25+1x16', { size: '4×25+1×16', type: 'ZR-YJV-0.6/1kV' }],
    ['#12 AWG THHN', { size: '#12 AWG', type: 'THHN' }], ['4/0', { size: '4/0' }], ['copper', null],
  ])('cable %s', (text, is) => expect(readCable(text)).toEqual(is));

  it('knows "Auto" in the languages of the editor', () => {
    for (const w of ['自动', 'auto', 'Auto', 'تلقائي']) expect(isAutoWord(w), w).toBe(true);
    expect(isAutoWord('16')).toBe(false);
  });
});
