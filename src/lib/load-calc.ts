/**
 * Adding up loads: the arithmetic of the website's load calculator, of the
 * automatic sizing and of the supply trace, in one place.
 *
 * Apparent powers are added up as they are (not as vectors), like the drawing
 * check does: with different power factors that is slightly on the safe side,
 * and the three never disagree about the same loads.
 *
 * This file imports nothing. It is also an entry of its own of the package
 * (`sldeditor/load-calc`), for pages that load without the editor.
 */

/** Current in A of `kva` at `volts`: between the lines for three phases, across
 *  the load for one. */
export const ampsOf = (kva: number, volts: number, phases: 1 | 3): number =>
  (kva * 1000) / (volts * (phases === 3 ? Math.sqrt(3) : 1));

export interface LoadRow {
  id: number;
  name: string;
  /** As typed. */
  kw: string;
  qty: string;
  pf: string;
  demand: string;
}

export interface Supply {
  phases: 1 | 3;
  /** Between the lines, in volts, as typed. */
  volts: string;
  /** Rating of the transformer that feeds it, in kVA; empty: none. */
  kva: string;
}

/** Arabic and Persian digits and separators, as the page itself prints them. */
const western = (text: string) =>
  text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',');

/**
 * What was typed, written plainly ("1000.5") for `toNumber`. "1,000" is a
 * thousand on an English page and one on a German page; where the page's own
 * way of writing does not settle it, the text goes back as it is, with both
 * separators, and is no number: better marked than wrong by a factor of 1000.
 */
export function plainNumber(typed: string, lang: string): string {
  const text = western(typed.trim()).replace(/(\d)[\s\u00a0\u202f'\u2019](?=\d{3}(?!\d))/g, '$1');
  const marks: string[] = text.match(/[.,]/g) ?? [];
  if (!marks.length) return text;
  const last = marks[marks.length - 1];
  const other = last === '.' ? ',' : '.';
  const grouped = (t: string, by: string) => new RegExp(`^[1-9]\\d{0,2}(\\${by}\\d{3})+$`).test(t);
  const join = (t: string, by: string) => t.split(by).join('');
  if (marks.includes(other)) {
    const [whole, rest, more] = text.split(last);
    return more === undefined && grouped(whole, other) ? `${join(whole, other)}.${rest}` : `${text}?`;
  }
  if (marks.length > 1) return grouped(text, last) ? join(text, last) : `${text}?`;
  if (!grouped(text, last)) return text.replace(',', '.');
  const parts = new Intl.NumberFormat(lang).formatToParts(1234567.8);
  const mark = (type: string) => western(parts.find((x) => x.type === type)?.value ?? '');
  if (last === mark('decimal')) return text.replace(',', '.');
  return last === mark('group') ? join(text, last) : `${text}?`;
}

/** A number as typed or as `plainNumber` writes it; NaN when it is none. A
 *  decimal comma counts. */
export function toNumber(text: string): number {
  const t = text.trim().replace(',', '.');
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
}

export const okPower = (t: string) => toNumber(t) > 0;
export const okQty = (t: string) => Number.isInteger(toNumber(t)) && toNumber(t) > 0;
export const okPf = (t: string) => toNumber(t) > 0 && toNumber(t) <= 1;
export const okDemand = (t: string) => toNumber(t) >= 0 && toNumber(t) <= 100;
/** Empty is a choice for a transformer, and a number is one. */
export const okTransformer = (t: string) => !t.trim() || toNumber(t) > 0;

/** A row that counts. An empty or wrong one is left out, and shown as such. */
export const complete = (r: LoadRow) => okPower(r.kw) && okQty(r.qty) && okPf(r.pf) && okDemand(r.demand);

export interface Totals {
  connectedKw: number;
  /** With the demand factors. */
  kw: number;
  kva: number;
  /** null without a voltage. */
  amps: number | null;
  /** Percent of the transformer's rating; null without one. */
  loading: number | null;
  counted: number;
}

export function calculate(rows: readonly LoadRow[], supply: Supply): Totals {
  const counted = rows.filter(complete);
  let connectedKw = 0, kw = 0, kva = 0;
  for (const r of counted) {
    const rated = toNumber(r.kw) * toNumber(r.qty);
    const used = rated * toNumber(r.demand) / 100;
    connectedKw += rated;
    kw += used;
    kva += used / toNumber(r.pf);
  }
  const volts = toNumber(supply.volts);
  const rating = toNumber(supply.kva);
  return {
    connectedKw,
    kw,
    kva,
    amps: volts > 0 ? ampsOf(kva, volts, supply.phases) : null,
    loading: rating > 0 ? kva / rating * 100 : null,
    counted: counted.length,
  };
}
