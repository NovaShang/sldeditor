/**
 * Which rows of a pasted list are not circuits of their own: the line over a
 * section, "一 照明部分", and the one its parts stand under, "1" over "1.1" and
 * "1.2". Told by how the rows are numbered or set in, and by the powers: a line
 * that is the sum of those below it would be counted twice.
 */

export interface Part {
  /** Its number in the list, or ''. */
  no: string;
  /** What it is called. */
  name: string;
  /** How far it is set in. */
  indent: number;
  /** Its power with its count, in kW. */
  kw?: number;
  /** How many of the other cells say something. */
  says: number;
  /** A total, a remark, an empty line: neither over others nor under them. */
  skip: boolean;
}

export interface Over {
  at: number;
  /** What the rows under it come to; undefined: they have no power. */
  sum?: number;
  /** `section`: a line over others. `ask`: it may be a circuit itself. */
  is: 'section' | 'ask';
}

export const sameKw = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(0.006 * Math.max(a, b), 0.011);

const HAN = /^[（(]?[一二三四五六七八九十]{1,3}[)）]?(?:[、.．:：]|部分)?$/u;
const ROMAN = /^[（(]?(?:x{0,2}(?:i{1,3}|iv|vi{0,3}|ix|x))[)）]?[.、:]?$/iu;
const LETTER = /^[A-H][.)、:]?$/u;
/** 一、照明部分 */
const IN_NAME = /^([（(][一二三四五六七八九十]{1,3}[)）]|[一二三四五六七八九十]{1,3}\s*[、.．:：]|[IVX]{1,4}[.、:])\s*\S/u;

const typeOf = (no: string): 'han' | 'roman' | 'letter' | null => (HAN.test(no) ? 'han' : ROMAN.test(no) ? 'roman' : LETTER.test(no) ? 'letter' : null);

/** "1" over "1.1", "A" over "A1", "AL1" over "AL1-2"; not "1" over "11". */
const isUnder = (over: string, no: string, ansi: boolean): boolean => {
  if (!over || no.length <= over.length || !no.startsWith(over)) return false;
  const rest = no.slice(over.length);
  if (/\d$/.test(over)) return (ansi ? /^\.\d+/ : /^(?:[.\-_]\d+|[a-z]$)/).test(rest);
  // "A" over "A1" may be two circuits: only their sum tells.
  return /^[a-z]{1,3}$/i.test(over) && /^[.\-_]?\d+(?:[.\-_]\d+)*$/.test(rest);
};

export function rowsOver(rows: readonly Part[], ansi: boolean): Over[] {
  const under = new Map<number, number[]>();
  const put = (over: number, i: number) => under.set(over, [...(under.get(over) ?? []), i]);
  const parent = new Map<number, number>();
  rows.forEach((r, i) => {
    if (r.skip || !r.no) return;
    for (let k = i - 1; k >= 0; k--) {
      if (rows[k].skip || !isUnder(rows[k].no, r.no, ansi)) continue;
      parent.set(i, k);
      put(k, i);
      return;
    }
  });
  // Set in under the line before it.
  if (!parent.size && rows.some((r) => !r.skip && r.indent > 0) && rows.some((r) => !r.skip && r.indent === 0)) {
    rows.forEach((r, i) => {
      if (r.skip || !r.indent) return;
      for (let k = i - 1; k >= 0; k--) {
        if (rows[k].skip || rows[k].indent >= r.indent) continue;
        parent.set(i, k);
        put(k, i);
        return;
      }
    });
  }
  // Sections: one numeral, then lines that have none, up to the next.
  const kinds = rows.map((r) => (r.skip ? null : (typeOf(r.no) ?? (IN_NAME.test(r.name) ? 'han' : null))));
  const sections = new Set<number>();
  for (const kind of ['letter', 'roman', 'han'] as const) {
    // "A" beside "W1" is a name like any other.
    const all = kinds.flatMap((k, i) => (k === kind && !under.has(i) ? [i] : []));
    if (kind !== 'han' && (ansi || all.length < 2 || !rows.some((r, i) => kinds[i] === null && !r.skip && /^\d/.test(r.no)))) continue;
    for (const [n, i] of all.entries()) {
      const end = all[n + 1] ?? rows.length;
      const below: number[] = [];
      for (let k = i + 1; k < end; k++) {
        if (!rows[k].skip && !parent.has(k)) below.push(k);
      }
      if (!below.length) continue;
      for (const k of below) {
        parent.set(k, i);
        put(i, k);
      }
      sections.add(i);
    }
  }
  const worth = (i: number): number | undefined => {
    if (rows[i].kw !== undefined) return rows[i].kw;
    const parts = (under.get(i) ?? []).flatMap((k) => worth(k) ?? []);
    return parts.length ? parts.reduce((a, b) => a + b, 0) : undefined;
  };
  const sumOf = (list: readonly number[]) => {
    const all = list.flatMap((k) => worth(k) ?? []);
    return all.length ? Number(all.reduce((a, b) => a + b, 0).toPrecision(6)) : undefined;
  };
  const out = [...under].map(([at, list]): Over | { at: number; is: 'none' } => {
    const [kw, sum] = [rows[at].kw, sumOf(list)];
    // Two that are called alike are no evidence yet.
    const alike = !sections.has(at) && rows[at].no !== '' && list.every((k) => /^[a-z]$/i.test(rows[k].no.slice(rows[at].no.length)) || (/^[a-z]+$/i.test(rows[at].no) && rows[k].no.startsWith(rows[at].no)));
    // "A" with 16 kW over A1 to A3 with 12 may be the board they are on.
    const board = /^[a-z]+$/i.test(rows[at].no) && list.length > 1 && kw !== undefined && sum !== undefined && kw > sum;
    if (alike && !board && (kw === undefined ? !!rows[at].says : list.length < 2 || sum === undefined || !sameKw(kw, sum))) return { at, is: 'none' };
    const over = sections.has(at) || (kw === undefined ? !rows[at].says : sum !== undefined && sameKw(kw, sum));
    return { at, ...(sum !== undefined ? { sum } : {}), is: over ? 'section' : 'ask' };
  });
  const over = out.flatMap((o) => (o.is === 'none' ? [] : [o]));
  return over.length ? over.sort((a, b) => a.at - b.at) : bySums(rows);
}

/** Nothing is numbered: the whole list falls into lines with their sums. */
function bySums(rows: readonly Part[]): Over[] {
  const list = rows.flatMap((r, i) => (!r.skip && r.kw ? [{ i, kw: r.kw, says: r.says }] : []));
  const from = (start: number): Over[] | null => {
    if (start === list.length) return [];
    let sum = 0;
    for (let k = start + 1; k < list.length; k++) {
      sum += list[k].kw;
      if (k < start + 2 || !sameKw(sum, list[start].kw)) continue;
      const rest = from(k + 1);
      if (!rest) continue;
      // By chance it is so too: such a line also has to say less than its parts.
      if (!list.slice(start + 1, k + 1).every((x) => x.says > list[start].says)) return null;
      return [{ at: list[start].i, sum: Number(sum.toPrecision(6)), is: 'section' }, ...rest];
    }
    return null;
  };
  if (list.length > 400) return [];
  const all = from(0);
  // "4, 2, 2" may be by chance.
  return all && (all.length > 1 || list.length > 3) ? all : [];
}
