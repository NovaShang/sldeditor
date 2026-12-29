import { describe, expect, it } from 'vitest';
import { calculate, complete, plainNumber, toNumber, type LoadRow, type Supply } from '../../src/lib/load-calc';

const row = (over: Partial<LoadRow> = {}): LoadRow => ({ id: 1, name: 'Pump', kw: '10', qty: '1', pf: '0.9', demand: '100', ...over });
const three: Supply = { phases: 3, volts: '400', kva: '' }

describe('calculate', () => {
  it('10 kW at cos φ 0.9: 16 A at 400 V three-phase, 48 A at 230 V single-phase', () => {
    expect(calculate([row()], three).amps).toBeCloseTo(16.04, 2);
    expect(calculate([row()], { phases: 1, volts: '230', kva: '' }).amps).toBeCloseTo(48.31, 2);
  });
  it('counts quantity and demand factor, and loads the transformer with the demand', () => {
    const t = calculate([row({ qty: '3', demand: '50' }), row({ kw: '20', pf: '1' })], { ...three, kva: '100' });
    expect(t).toMatchObject({ connectedKw: 50, kw: 35, counted: 2 });
    expect(t.kva).toBeCloseTo(15 / 0.9 + 20);
    expect(t.loading).toBeCloseTo(t.kva);
  });
  it('leaves out what is not filled in rather than calling it zero', () => {
    for (const bad of [{ kw: '' }, { kw: 'x' }, { kw: '-3' }, { qty: '1.5' }, { pf: '1.2' }, { pf: '0' }, { demand: '120' }]) {
      expect(complete(row(bad)), JSON.stringify(bad)).toBe(false);
    }
    expect(calculate([row({ kw: '' })], three)).toMatchObject({ kw: 0, counted: 0 });
    expect(calculate([row()], { ...three, volts: '' }).amps).toBeNull();
  });
  it('takes a decimal comma', () => {
    expect([toNumber('0,85'), toNumber('7.5'), toNumber('.5'), toNumber('1e3'), toNumber('')]).toEqual([0.85, 7.5, 0.5, NaN, NaN]);
  });
});

describe('plainNumber', () => {
  const read = (text: string, lang: string) => toNumber(plainNumber(text, lang));
  it.each([
    ['en', '1,000', 1000], ['en', '10,000', 10000], ['en', '1,234.5', 1234.5], ['en', '1.125', 1.125], ['en', '0,85', 0.85], ['en', '1,234,567', 1234567],
    ['de', '1.000', 1000], ['de', '1.234,5', 1234.5], ['de', '1,125', 1.125], ['de', '0.850', 0.85], ['de', '7.5', 7.5],
    ['es', '1.000', 1000], ['pt', '1.000', 1000], ['fr', '1 000,5', 1000.5], ['fr', '1\u202f000', 1000], ['ru', '1\u00a0000', 1000], ['ru', '1,5', 1.5],
    ['zh', '1,000', 1000], ['ja', '1,000', 1000], ['he', '1,000', 1000],
    ['fa', '\u06f4\u06f0\u06f0', 400], ['fa', '\u06f1\u066c\u06f0\u06f0\u06f0', 1000], ['fa', '\u06f0\u066b\u06f8\u06f5', 0.85], ['ar', '\u0661\u0665', 15], ['ar', '1,000', 1000],
    // Neither way of writing is this page's own, or it is no way at all.
    ['ru', '1.000', NaN], ['en', '1,00,0', NaN], ['en', '1.000,5.2', NaN], ['en', '12,34.5', NaN], ['en', '1 5', NaN], ['en', '', NaN],
  ])('%s: %s', (lang, text, n) => expect(read(text, lang)).toBe(n));
});
