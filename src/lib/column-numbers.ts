/**
 * The numbers of one column of a pasted list, read by how the whole column is
 * written. "1.200" alone can be 1200 or 1.2, whatever the language of the
 * editor: beside "11,5" it is 1200, beside "2.5" it is 1.2, and in watts nobody
 * writes thousandths. What the column does not tell is not decided.
 */

import type { Unclear } from './cell-text';

export interface Numbers {
  /** The text with its numbers written plainly, "1200", or the two that one of
   *  them can be. */
  plain: (text: string) => string | Unclear;
}

type Mark = '.' | ',';
/** With thousands apart, by a space or an apostrophe, or any other. */
const NUMBER = /(?<![\d.,])\d{1,3}(?:[ '’]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)*/g;
const other = (m: Mark): Mark => (m === '.' ? ',' : '.');

const ascii = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',')
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** What a single number says about the marks; undefined: "1,500". */
function marksOf(n: string): { decimal?: Mark; group?: Mark } | undefined {
  const marks = [...n.replace(/[ '’]/g, '').matchAll(/[.,]/g)].map((m) => m[0] as Mark);
  if (!marks.length) return {};
  const last = marks[marks.length - 1];
  if (new Set(marks).size === 2) return { decimal: last, group: other(last) };
  if (marks.length > 1) return { group: last };
  if (/[ '’]/.test(n)) return { decimal: last };
  const [int, frac] = n.split(last);
  return frac.length === 3 && /^[1-9]\d{0,2}$/.test(int) ? undefined : { decimal: last };
}

export function readNumbers(cells: readonly string[], { fine, three }: { /** In watts: no thousandths. */ fine?: boolean; three?: 'decimal' | 'group' }): Numbers {
  const [decimal, group] = [new Set<Mark>(), new Set<Mark>()];
  for (const c of cells) {
    for (const [n] of ascii(c ?? '').matchAll(NUMBER)) {
      const m = marksOf(n);
      if (m?.decimal) decimal.add(m.decimal);
      if (m?.group) group.add(m.group);
    }
  }
  /** Whether a mark before three digits is that of a decimal. */
  const isDecimal = (m: Mark): boolean | undefined => {
    if (three) return three === 'decimal';
    const [yes, no] = [decimal.has(m) || group.has(other(m)), group.has(m) || decimal.has(other(m))];
    if (yes !== no) return yes;
    return fine && !yes ? false : undefined;
  };
  return {
    plain: (text) => {
      let unclear: Unclear | undefined;
      const out = ascii(text).replace(NUMBER, (n) => {
        const bare = n.replace(/[ '’]/g, '');
        const m = marksOf(n);
        const only = m ? undefined : ((/[.,]/.exec(bare)![0]) as Mark);
        const is = only ? isDecimal(only) : undefined;
        if (only && is === undefined) {
          const [int, frac] = bare.split(only);
          unclear ??= { ambiguous: [`${int}${frac}`, String(Number(`${int}.${frac}`))] };
          return n;
        }
        const mark = only ? (is ? only : undefined) : m!.decimal;
        const plain = mark ? bare.split(other(mark)).join('').replace(mark, '.') : bare.replace(/[.,]/g, '');
        return String(plain.includes('.') ? Number(plain) : plain);
      });
      return unclear ?? out;
    },
  };
}
