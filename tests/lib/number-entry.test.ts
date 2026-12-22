/**
 * One reading of numbers for every numeric field: a comma is a decimal mark in
 * every UI language, and text that could mean two values is never guessed.
 */

import { describe, expect, it } from 'vitest';
import type { Locale } from '../../src/i18n';
import { readNumber, readNumberWithUnit } from '../../src/lib/number-entry';
import { parsePowerInput, readPowerInput } from '../../src/lib/power-units';

const LOCALES: Locale[] = ['zh', 'en', 'es', 'fr', 'de', 'pt', 'ja', 'ru', 'fa', 'ar', 'he'];

describe('readNumber', () => {
  it.each([
    ['7,4', 7.4],
    ['7.4', 7.4],
    ['0,4', 0.4],
    ['8,25', 8.25],
    // A leading zero cannot be a thousands group.
    ['0,400', 0.4],
    ['0.125', 0.125],
    [',5', 0.5],
    ['5,', 5],
    ['-1,5', -1.5],
    ['400', 400],
    ['1250', 1250],
    ['1250,125', 1250.125],
    ['1e3', 1000],
    // Both marks: the last one is the decimal mark.
    ['1.250,5', 1250.5],
    ['1,250.5', 1250.5],
    ['1.250,500', 1250.5],
    ['1.250.000', 1250000],
    ['1,250,000', 1250000],
    ['1.250.000,75', 1250000.75],
    // Other keyboards.
    ['７．４', 7.4],
    ['۷٫۴', 7.4],
    ['٠٫٤', 0.4],
  ])('%s is %d in every language', (text, value) => {
    for (const l of LOCALES) expect(readNumber(text, l)).toEqual({ value });
  });

  it('does not guess what "1,250" means', () => {
    for (const l of LOCALES) {
      expect(readNumber('1,250', l)).toEqual({ ambiguous: ['1250', '1.25'] });
    }
    expect(readNumber('-13,125', 'en')).toEqual({ ambiguous: ['-13125', '-13.1250'] });
  });

  it('reads "1.250" the way fields show numbers, unless the language groups with a point', () => {
    for (const l of ['en', 'zh', 'ja', 'fr', 'ru', 'he'] as const) {
      expect(readNumber('1.250', l)).toEqual({ value: 1.25 });
    }
    for (const l of ['es', 'pt', 'de'] as const) {
      expect(readNumber('1.250', l)).toEqual({ ambiguous: ['1250', '1.25'] });
    }
  });

  it('every suggested spelling can be typed in every language', () => {
    for (const text of ['1,250', '13,125', '1,005']) {
      const r = readNumber(text, 'es');
      if (!r || !('ambiguous' in r)) throw new Error(text);
      for (const l of LOCALES) {
        for (const s of r.ambiguous) expect(readNumber(s, l)).toEqual({ value: Number(s) });
      }
    }
  });

  it.each(['', '-', ',', 'abc', '7,4,1', '1,25.5', '1.250,5,1', '1,2503,000', '7 4', '0,4 5', '1e999', 'Infinity', '0x10'])(
    'refuses "%s"',
    (text) => {
      for (const l of LOCALES) expect(readNumber(text, l)).toBeNull();
    },
  );
});

describe('units typed into the field', () => {
  it('accepts the unit of the field and no other', () => {
    expect(readNumberWithUnit('0,4 kV', 'kV')).toEqual({ value: 0.4 });
    expect(readNumberWithUnit('0.4kv', 'kV')).toEqual({ value: 0.4 });
    expect(readNumberWithUnit('400 V', 'kV')).toBeNull();
    expect(readNumberWithUnit('16 A')).toBeNull();
  });

  it('power fields convert, with a comma too', () => {
    expect(parsePowerInput('7,4', 'kW', 'MW')).toBe(0.0074);
    expect(parsePowerInput('7,5 kW', 'MW', 'MW')).toBe(0.0075);
    expect(parsePowerInput('1,250', 'kW', 'kW')).toBeNull();
    expect(readPowerInput('1,250 kW', 'kW', 'kW', 'en')).toEqual({ ambiguous: ['1250', '1.25'] });
  });
});
