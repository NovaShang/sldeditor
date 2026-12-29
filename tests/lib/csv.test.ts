/** Tables a spreadsheet opens as they are meant, and runs nothing of. */

import { describe, expect, it } from 'vitest';
import { isChanged, tableFormat, toCsv, toHtml, toTabs } from '../../src/lib/csv';

describe('by region', () => {
  it.each([['en-US', '.', ','], ['zh-CN', '.', ','], ['ja', '.', ','], ['he-IL', '.', ','], ['de-DE', ',', ';'], ['fr', ',', ';'], ['ru-RU', ',', ';'], ['es-ES', ',', ';'], ['pt-BR', ',', ';'], ['de-CH', '.', ',']])('%s', (locale, decimal, separator) => {
    expect(tableFormat(locale)).toEqual({ decimal, separator });
  });
  it('takes the point where the region is none', () => expect(tableFormat('not a locale')).toEqual({ decimal: '.', separator: ',' }));
});

it('starts with the mark of UTF-8, and numbers have the decimal sign of the region', () => {
  const csv = toCsv([['电缆', 12.5], ['a;"b"', undefined]], { decimal: ',', separator: ';' });
  expect(csv).toBe('\ufeff"电缆";"12,5"\r\n"a;""b""";""');
});

it.each(['=1+1', '+49', '-KM1', '@SUM(A1)', ' =1', '\t=1', '\uff1d1', '\uff0b1', '\u00a0=1', '\r=1'])('%j is text, never a formula', (v) => {
  expect(isChanged(v)).toBe(true);
  expect(toCsv([[v]]).slice(1)).toMatch(/^"\t/);
  expect(toTabs([[v]], tableFormat('en'))).toMatch(/^'/);
});
it.each(['10/5', '3-5', '1E5', '0012', '12', '1,2', '10:30', '10 A', '5%', '(5)', 'MAR1', '3-Dez', '10. März 2026', 'Sept 3', '3月5日', 'TRUE'])('%j stays what it is', (v) => {
  expect(toCsv([[v]])).toBe(`\ufeff"\t${v}"`);
  // As a table: marked as text, and nothing is added that could be seen.
  expect(toHtml([['h'], [v]], tableFormat('en'))).toContain(`<td style="mso-number-format:'\\@'" sdnum="1033;0;@">${v}</td>`);
});
it.each(['F1-2', 'C16 3P', '3G2.5', '63A', '10kV', 'Marker 3', 'Junction 3', 'Outlet 4', 'Main', 'F2、F3', 'May'])('%j is left alone', (v) => {
  expect(toCsv([[v]])).toBe(`\ufeff"${v}"`);
});
it('an IEC name shows without a mark, and a formula sign never comes first in a table', () => {
  const table = (v: string) => toHtml([['h'], [v]], tableFormat('en'));
  expect(table('-KM1')).toContain('>-KM1</td>');
  expect(table('=A1+K1')).toContain('>\u200b=A1+K1</td>');
});
it('negative numbers are numbers', () => expect(toCsv([[-2]])).toBe('\ufeff"-2"'));
it('no name breaks a pasted table', () => {
  expect(toTabs([['a\tb\nc', 1]], tableFormat('en'))).toBe('a b c\t1');
  expect(toHtml([['h'], ['<img src=x>']], tableFormat('en'))).toBe('<table><thead><tr><th>h</th></tr></thead><tbody><tr><td>&lt;img src=x&gt;</td></tr></tbody></table>');
});
