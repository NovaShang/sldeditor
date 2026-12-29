/**
 * Tables for a spreadsheet: as a file and as a paste.
 *
 * Excel reads a CSV by the settings of the computer, not of the file. Where a
 * comma is the decimal sign the columns are parted by semicolons, so both
 * follow the user's region. The mark at the start has it read as UTF-8.
 *
 * Text a spreadsheet would make something else of ("10/5" a date, "0012" a
 * number, "=A1" a formula) gets a tab in front, inside its quotes. OWASP has
 * that against formulas in Excel; LibreOffice skips blanks before a number but
 * no tab, and takes for a formula only what starts with "=". The other ways
 * show: an apostrophe in all of them, ="0012" in LibreOffice, which does not
 * work out the formulas of a CSV unless asked to.
 */

export type Cell = string | number | undefined;

export interface TableFormat {
  decimal: '.' | ',';
  separator: ',' | ';';
}

/** By the user's region (`navigator.language`), which is not the language of
 *  the editor. */
export function tableFormat(locale: string | undefined = globalThis.navigator?.language): TableFormat {
  let decimal = '.';
  try {
    decimal = new Intl.NumberFormat(locale, { numberingSystem: 'latn' }).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? '.';
  } catch {
    // not a locale
  }
  return decimal === ',' ? { decimal: ',', separator: ';' } : { decimal: '.', separator: ',' };
}

/** What a spreadsheet would work out instead of show, also with a space or a
 *  wide sign (Chinese, Japanese) at the start. */
const FORMULA = /^[\s\u00a0\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]|^[\t\r\n]/;
/** Numbers, dates, times, amounts of money, "10 A" for ten in the morning. */
const NUMBER = /^[\s\d.,:/()%$€£¥'\-+]*\d[\s\d.,:/()%$€£¥'\-+]*(?:e[+-]?\d+|\s+[ap]m?)?\s*$/i;
/** "MAR1", "3-Dec", "10. Mai 2026", "3月5日". */
const MONTHS =
  'jan(?:uary|uar|vier|eiro)?|feb(?:ruary|ruar|rero)?|f[ée]v(?:r|rier|ereiro)?|mar(?:ch|s|zo|ço)?|m[äa]rz|mrz|apr(?:il)?|abr(?:il)?|avr(?:il)?|may|mai|maio|mayo|' +
  'june?|jun[ih]o|juni|juin|jul[yi]?|jul[ih]o|juil(?:let)?|aug(?:ust)?|ago(?:sto)?|ao[uû]t|sept?(?:ember|embre|iembre)?|set(?:embro)?|oct(?:ober|obre|ubre)?|okt(?:ober)?|out(?:ubro)?|' +
  'nov(?:ember|embre|iembre|embro)?|de[cz](?:ember|embro)?|d[ée]c(?:embre)?|dic(?:iembre)?|ene(?:ro)?';
const MONTH = new RegExp(`^(?:\\d{1,4}[\\s.\\-/]*)?(?:${MONTHS})\\.?[\\s.\\-/]*(?:\\d{1,4}(?:[\\s,.\\-/]+\\d{2,4})?)?$`, 'iu');
const EAST = /^\d+\s*[年月日时時点].*$/;
const LOGIC = /^(?:true|false|wahr|falsch|vrai|faux|verdadero|falso|verdadeiro|истина|ложь)$/i;

export const isChanged = (v: string): boolean => FORMULA.test(v) || NUMBER.test(v) || EAST.test(v) || LOGIC.test(v) || (/\d/.test(v) && MONTH.test(v));

const written = (v: Cell, { decimal }: TableFormat): string => (v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', decimal) : v);
/** With `mark` before text that has to stay text. */
const marked = (v: Cell, format: TableFormat, mark: string) => (typeof v === 'string' && isChanged(v) ? mark : '') + written(v, format);

export function toCsv(rows: readonly (readonly Cell[])[], format: TableFormat = { decimal: '.', separator: ',' }): string {
  const cell = (v: Cell) => `"${marked(v, format, '\t').replaceAll('"', '""')}"`;
  return '\ufeff' + rows.map((r) => r.map(cell).join(format.separator)).join('\r\n');
}

/** For the clipboard: parted by tabs, for where no table can be pasted. */
export const toTabs = (rows: readonly (readonly Cell[])[], format: TableFormat): string =>
  rows.map((r) => r.map((v) => marked(v, format, "'").replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n');

/** And as a table, which spreadsheets take first. A cell of text says that it
 *  is one, in the way of Excel and in that of LibreOffice; before a formula
 *  sign stands a space of no width, for all others. */
export function toHtml(rows: readonly (readonly Cell[])[], format: TableFormat): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cell = (v: Cell, tag: string) => {
    const text = typeof v === 'string' && isChanged(v);
    const zero = text && /^\s*[=+@\uff1d\uff0b\uff20]/.test(v) ? '\u200b' : '';
    return `<${tag}${text ? ` style="mso-number-format:'\\@'" sdnum="1033;0;@"` : ''}>${zero}${esc(written(v, format))}</${tag}>`;
  };
  const line = (r: readonly Cell[], tag: string) => `<tr>${r.map((v) => cell(v, tag)).join('')}</tr>`;
  const [head, ...body] = rows;
  return `<table><thead>${line(head, 'th')}</thead><tbody>${body.map((r) => line(r, 'td')).join('')}</tbody></table>`;
}
