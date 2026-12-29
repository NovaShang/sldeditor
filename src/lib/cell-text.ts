/**
 * What is written in one cell of a table of circuits, typed there or pasted
 * from a spreadsheet: a power, phases, a breaker, a cable. Every reader takes
 * the whole text or says what is left of it (`rest`); null is "not understood",
 * and nothing is ever made up for it.
 */

import type { Locale, LocaleKey } from '../i18n';
import { messages } from '../i18n/messages';
import { lineOf } from './phases';
import { readLoadText } from './load-text';
import { readNumber, splitMark, type NumberReading } from './number-entry';
import { readCableSize } from './sizing';

/** Could be two numbers, a thousand times apart: the clear spellings. */
export type Unclear = { ambiguous: readonly [string, string] };
export const isUnclear = (x: unknown): x is Unclear => typeof x === 'object' && x !== null && 'ambiguous' in x;

/** Full-width letters and Arabic digits as the plain ones, odd spaces as one. */
export const plainText = (text: string): string =>
  text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** What the editor writes itself, in any of its languages. */
const ownWords = (...keys: LocaleKey[]) =>
  new Set(Object.values(messages).flatMap((m) => keys.flatMap((k) => (m as Partial<Record<LocaleKey, string>>)[k]?.toLowerCase() ?? [])));
const AUTO_WORDS = new Set(['auto', 'automatic', ...ownWords('feed.auto')]);
const [THREE, ONE, TWO_LINES] = [ownWords('tbl.three', 'feed.three'), ownWords('tbl.one', 'feed.single'), ownWords('feed.twoLines')];
export const isAutoWord = (text: string): boolean => AUTO_WORDS.has(text.normalize('NFKC').trim().toLowerCase());

/** A cell people put into an empty field. */
export const isBlank = (text: string): boolean => /^[\s\-–—_/\\.·]*$/.test(text) || /^n\s*\/\s*a$/i.test(text.trim());

/** In a column about residual current: there is none. "-" says nothing. */
const NONE = /^(?:无|無|不设|不設|不装|没有|否|no|none|nil|not required|n\s*\/\s*a|\/|kein(?:e[rns]?)?|ohne|nein|sans|aucun|non|sin|ninguno|não|nao|nenhum|sem|senza|nessuno|нет|без|なし|無し|لا|بدون|لا يوجد|ندارد|بدون|ללא|אין|לא)$/iu;
export const isNone = (text: string): boolean => NONE.test(plainText(text));

export interface Power {
  kw: number;
  /** Where it was given in horsepower. */
  hp?: number;
}

const positive = (n: NumberReading): number | Unclear | null => (!n ? null : 'ambiguous' in n ? n : n.value > 0 ? n.value : null);

/** "2,2", "2200 W", "3 hp", "11千瓦". A number alone is in `unit`. */
export function readPower(text: string, locale: Locale | undefined, unit: 'kW' | 'W' | 'hp' = 'kW'): Power | Unclear | null {
  const s = plainText(text);
  const alone = positive(readNumber(s, locale));
  // "7 1/2" and "3/4 hp"
  const part = /^(?:(\d+)[\s-]+)?(\d)\s*\/\s*(\d{1,2})\s*(hp)?$/i.exec(s);
  if (part && (unit === 'hp' || part[4]) && Number(part[3])) return readPower(`${Number(part[1] ?? 0) + Number(part[2]) / Number(part[3])} hp`, 'en');
  if (alone !== null) {
    // "1,500" in a column of watts: nothing on a board takes one and a half.
    const n = typeof alone === 'number' ? alone : unit === 'W' ? Number(alone.ambiguous[0]) : undefined;
    if (n === undefined) return alone as Unclear;
    if (unit === 'hp') return readPower(`${n} hp`, 'en');
    return { kw: unit === 'W' ? Number((n / 1000).toPrecision(12)) : n };
  }
  // "2.2 kW x 3" and "5 kVA" are not just a power.
  const read = readLoadText(s, locale);
  if (read.kw === undefined || read.name || read.notUnderstood.length || read.metres !== undefined || read.phases) {
    const number = /^([\d.,]+)\s*\p{L}+$/u.exec(s);
    const n = number && readNumber(number[1], locale);
    return n && 'ambiguous' in n ? n : null;
  }
  return { kw: read.kw, ...(read.hp !== undefined ? { hp: read.hp } : {}) };
}

/** In metres: "25", "25 米", "80 ft". */
export function readLength(text: string, locale: Locale | undefined, unit: 'm' | 'ft' = 'm'): number | Unclear | null {
  const s = plainText(text);
  // 100' is feet.
  const feet = /^([\d.,]+)\s*(?:'|′|feet|foot)$/i.exec(s);
  if (feet) return readLength(feet[1], locale, 'ft');
  const alone = positive(readNumber(s, locale));
  if (alone !== null) return typeof alone !== 'number' ? alone : unit === 'm' ? alone : Number((alone * 0.3048).toPrecision(3));
  const read = readLoadText(s, locale);
  return read.metres === undefined || read.name || read.notUnderstood.length || read.kw !== undefined ? null : read.metres;
}

/** A demand factor: "0.8", "80 %". */
export function readShare(text: string, locale: Locale | undefined): number | null {
  const s = plainText(text);
  const n = readNumber(s.replace(/\s*[%٪]$/, ''), locale);
  if (!n || 'ambiguous' in n) return null;
  const v = /[%٪]$/.test(s) ? n.value / 100 : n.value;
  return v > 0 && v <= 1 ? Number(v.toPrecision(6)) : null;
}

export interface Phases {
  phases: 1 | 3;
  /** Which one: 0, 1 or 2. */
  line?: 0 | 1 | 2;
  /** Poles, where it was said by them. */
  poles?: number;
}

/** SP, DP and TP as British boards have them. */
const POLE_WORDS: Record<string, string> = { sp: '1P', spn: '1P', dp: '2P', tp: '3P', tpn: '3P', fp: '4P' };
const polesInWords = (s: string): string => s.replace(/(?<![\p{L}\p{N}])(spn?|dp|tpn?|fp)(?:\s*[+&]\s*n)?(?![\p{L}\p{N}])/giu, (_, w: string) => POLE_WORDS[w.toLowerCase()]);
const POLES = /^([1-4])\s*-?\s*(?:p|р|极|極|poles?|pol(?:ig)?\.?|polos?|p[ôo]les?|полюс\p{L}*)(?:\s*\+\s*n)?$/iu;
/** "1", "2P", "3 poles": poles, where the column is about them. */
export function readPoles(text: string): number | null {
  const s = polesInWords(plainText(text));
  const m = POLES.exec(s) ?? /^([1-4])(?:\.0)?$/.exec(s);
  return m ? Number(m[1]) : null;
}

/** "L2", "B相", "三相", "3P+N", "1", "ABC". */
export function readPhase(text: string, locale: Locale | undefined): Phases | null {
  const s = plainText(text);
  const line = lineOf(s.replace(/\s*(?:相|phase|[/+、,]\s*n)$/i, ''));
  if (line !== undefined) return { phases: 1, line };
  const word = text.trim().toLowerCase();
  if (THREE.has(word)) return { phases: 3 };
  if (ONE.has(word)) return { phases: 1 };
  if (TWO_LINES.has(word)) return { phases: 1, poles: 2 };
  // III as a Spanish or French list has it.
  if (/^i{1,3}$/i.test(s)) return s.length === 3 ? { phases: 3 } : { phases: 1, ...(s.length === 2 ? { poles: 2 } : {}) };
  if (/^三相[三四五]线制?$/.test(s)) return { phases: 3 };
  if (/^单相[二两三]线制?$/.test(s)) return { phases: 1 };
  const poles = POLES.exec(polesInWords(s));
  if (poles) return { phases: Number(poles[1]) >= 3 ? 3 : 1, poles: Number(poles[1]) };
  if (/^(?:l1[\s,、/+-]*l2[\s,、/+-]*l3|a[\s,、/+-]*b[\s,、/+-]*c|r[\s,、/+-]*s[\s,、/+-]*t|u[\s,、/+-]*v[\s,、/+-]*w)(?:[\s,、/+-]*(?:n|pe))*$/i.test(s) || /^3(?:\.0)?$/.test(s)) return { phases: 3 };
  if (/^1(?:\.0)?$/.test(s) || /^(?:1\s*[fф]|l)(?:\s*[+/]?\s*n)?$/iu.test(s) || /^mono$/i.test(s)) return { phases: 1 };
  if (/^(?:3\s*[fф](?:\s*[+/]?\s*n)?|tri(?:\s*\+\s*n)?)$/iu.test(s)) return { phases: 3 };
  const read = readLoadText(s, locale);
  return read.phases && !read.name && !read.notUnderstood.length ? { phases: read.phases } : null;
}

export interface BreakerText {
  amps: number;
  curve?: string;
  poles?: number;
  /** Its residual current, "C16 30mA". */
  mA?: number;
  rcdType?: string;
  /** "40/0,03": it does not say that it trips on overcurrent as well. */
  asRcbo?: true;
  /** Its type and whatever else is there: "NXB-63". */
  rest?: string;
}

const CURVES = ['B', 'C', 'D', 'K', 'Z'];
const CYRILLIC: Record<string, string> = { В: 'B', С: 'C', Д: 'D', К: 'K' };
const CURVE_WORD = String.raw`(?:х-?ка|хар-?ка|характеристика|тип|кривая|curve|curva|courbe|kennlinie|charakteristik|type|typ|tipo|曲线|特性|型)`;
/** "B", "C型", "Type D", "х-ка С": how a breaker trips. */
export function readCurve(text: string): string | null {
  const s = plainText(text).toUpperCase();
  const m = new RegExp(`^(?:${CURVE_WORD}\\s*[-:]?\\s*)?([BCDKZВСДК])(?:\\s*[-]?\\s*${CURVE_WORD})?$`, 'iu').exec(s);
  return m ? (CYRILLIC[m[1]] ?? m[1]) : null;
}

/** "C16", "16", "16 A", "NXB-63 C16/1P", "MCB 3P 20A", "20/1", "3x B16",
 *  "250A/3P (整定200A)": what it is set to, not its frame. */
export function readBreaker(text: string, locale: Locale | undefined): BreakerText | null {
  const all = plainText(text);
  // With a residual current, and with the curve in words behind it.
  const leak = leakIn(all);
  const said = new RegExp(`(?<!\\p{L})(?:х-?ка|хар-?ка|характеристика|curve|courbe|curva|kennlinie|曲线|特性)\\s*[:=]?\\s*([BCDKZВСДК])(?!\\p{L})`, 'iu').exec(all);
  if (leak || said) {
    const rest = (leak ? leak.rest : all).replace(said?.[0] ?? '', ' ');
    const read = readBreakerOnly(rest, locale);
    const curve = said && (CYRILLIC[said[1].toUpperCase()] ?? said[1].toUpperCase());
    if (read) {
      // "RCBO" says no more than the milliamps do.
      const left = leak ? read.rest?.replace(RCD_WORDS, ' ').replace(/\s+/g, ' ').replace(/^[\s/,+;-]+|[\s/,+;-]+$/g, '') : read.rest;
      const { rest: _rest, ...is } = read;
      return { ...is, ...(curve && !read.curve ? { curve } : {}), ...(leak ? { mA: leak.mA, ...(leak.type ? { rcdType: leak.type } : {}) } : {}), ...(leak && !is.curve && !curve && RCCB.has(is.amps) && !OVERCURRENT.test(all) ? { asRcbo: true as const } : {}), ...(left ? { rest: left } : {}) };
    }
    // 0.5 A is a rating.
    if (!leak?.amps) return null;
  }
  return readBreakerOnly(all, locale);
}

/** What residual current devices without a breaker are made for. */
const RCCB: ReadonlySet<number> = new Set([25, 40, 63, 80, 100, 125]);
/** A residual current device that is a breaker too. */
const OVERCURRENT = /漏电|漏電|漏保|(?<!\p{L})(?:rcbo|fi\s*\/\s*ls|ls\s*\/\s*fi|elcb|elb|vigi|ve|дифавтомат|mcb|mccb)(?!\p{L})/iu;

/** Words for a residual current device that say nothing else. */
const RCD_WORDS = /漏电(?:保护)?|漏電|漏保|剩余电流|(?<!\p{L})(?:rcbo|fi\s*\/\s*ls|ls\s*\/\s*fi|fi|elcb|elb|rcd|rccb|ddr|vigi|ve|узо|дифавтомат|i\s*[δΔ]\s*n\s*[=:]?)(?![\p{L}\d])/giu;
const RCD_TYPE = String.raw`(?:(?:type|typ|tipo?|тип)\s*)?(AC|A|F|B)(?:\s*(?:型|类|類|タイプ|type))?(?![\p{L}\p{N}+])`;
/** The residual current in a longer text, "C16 30mA A", "40/0,03A": milliamps,
 *  its type, and the text without them. */
function leakIn(s: string): { mA: number; type?: string; rest: string; amps?: true } | null {
  const all = [...s.matchAll(new RegExp(String.raw`(?<![\p{N}.,])(\d+)\s*(?:ma|мa|ма|毫安)(?!\p{L})(?:\s*[,/，-]?\s*${RCD_TYPE})?`, 'giu'))];
  const small = all.length ? [] : [...s.matchAll(new RegExp(String.raw`(?<![\p{N}.,])0[.,](0?\d{1,2})(?!\d)\s*[aа]?(?!\p{L})(?:\s*[,/，-]?\s*${RCD_TYPE})?`, 'giu'))].filter((m) => LEAKS.has(Math.round(Number(`0.${m[1]}`) * 1000)));
  const m = all.length === 1 ? all[0] : small.length === 1 ? small[0] : null;
  if (!m) return null;
  let type = m[2]?.toUpperCase();
  let rest = `${s.slice(0, m.index).replace(/[\s,/，+-]+$/, '')} ${s.slice(m.index + m[0].length)}`;
  if (!type) {
    rest = rest.replace(/(?<!\p{L})(?:type|typ|tipo?|тип)\s*(AC|A|F|B)(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])(AC|A|F|B)\s*(?:型|タイプ)|(?<![\p{L}\p{N}]|\d\s)(AC)(?![\p{L}\p{N}])/iu, (_, a?: string, b?: string, c?: string) => {
      type = (a ?? b ?? c)!.toUpperCase();
      return ' ';
    });
  }
  return { mA: all.length ? Number(m[1]) : Math.round(Number(`0.${m[1]}`) * 1000), ...(type ? { type } : {}), rest: rest.trim(), ...(all.length ? {} : { amps: true as const }) };
}
const LEAKS: ReadonlySet<number> = new Set([6, 10, 30, 100, 300, 500]);

function readBreakerOnly(text: string, locale: Locale | undefined): BreakerText | null {
  // "100A/40A" and "63A(50A)": the frame, and what it is set to.
  const framed = /^(.*?)(?<![\p{L}\p{N}.,])(\d+)\s*(?:af|a)?\s*(?:\/\s*(\d+)\s*(?:at|a)?|[(（]\s*(?:整定)?\s*(\d+)\s*a?\s*[)）])(.*)$/iu.exec(plainText(text));
  if (framed) {
    const [, before, frame, a, b, after] = framed;
    const set = Number(a ?? b);
    if (set >= 5 && set <= Number(frame) && !/\d/.test(before + after)) {
      const read = readBreakerOnly(`${before} ${set}A ${after}`, locale);
      return read && { ...read, rest: [read.rest, `${frame}A`].filter(Boolean).join(' ') };
    }
  }
  // "NSX160N TM125D": the trip unit.
  const unit = /(?<!\p{L})tmd?[- ]?(\d+)d?(?!\p{L})/iu.exec(plainText(text));
  if (unit && !/\d\s*a(?!\p{L})/iu.test(plainText(text)) && Number(unit[1]) >= 10) {
    return readBreakerOnly(plainText(text).replace(unit[0], ` ${unit[1]}A `), locale);
  }
  const s = polesInWords(plainText(text))
    .replace(/(?<!\p{L})(?:type|typ|tipo?)\s*([bcdkz])(?![\p{L}\p{N}])/giu, '$1')
    .replace(/(?<![\p{L}\p{N}])([bcdkz])\s*(?:型|类|類|曲线|特性|[- ]?(?:type|typ|curve|kurve|charakteristik))\s*(?=\d)/giu, '$1')
    .replace(/(\d+(?:[.,]\d+)?)\s*a?\s*[/,-]?\s*([bcdkz])\s*(?:型|类|類|曲线|特性|[- ]?(?:type|typ|curve|kurve|charakteristik))(?!\p{L})/giu, '$2$1')
    .replace(/^(\d+(?:[.,]\d+)?)\s*a\s+([bcdkz])$/iu, '$2$1');
  const whole = (t: string): { amps: number; curve?: string } | null => {
    const [curve, left] = splitMark(t, CURVES);
    const n = positive(readNumber(left.replace(/\s*(?:a|安|amps?|ампер|а)$/iu, ''), locale));
    return typeof n === 'number' ? { amps: n, ...(curve ? { curve } : {}) } : null;
  };
  const simple = whole(s);
  if (simple) return simple;
  // "20/1", "40A/3", "30-2P": the American way, amps and poles.
  // "B16/3" and "C16-3" the German one.
  const pair = /^([bcdkz])?\s*(\d+)\s*a?(?:\s*[/-]\s*|\s+)([1-4])\s*(?:p|pol\.?)?(?:\s*\+?\s*n)?$/i.exec(s);
  if (pair && Number(pair[2]) >= 6 && (s.includes('/') || pair[1] || /\d\s*[ap]/i.test(s))) return { amps: Number(pair[2]), ...(pair[1] ? { curve: pair[1].toUpperCase() } : {}), poles: Number(pair[3]) };
  let left = s;
  let poles: number | undefined;
  const take = (_: string, n: string) => {
    poles = Number(n);
    return ' ';
  };
  // "2xC16": two of them, or two poles? "2x32A" is one of two poles, "3xB16"
  // three of one pole, as Germans write it.
  if (/^2\s*[x×]\s*[bcdkz]\s*\d/iu.test(left)) return null;
  left = left.replace(/^([1-4])\s*[x×]\s*(?=[bcdkz]?\s*\d)/iu, take);
  if (poles === undefined) left = left.replace(/(?<![\p{L}\p{N}])([1-4])\s*-?\s*(?:pol(?:ig)?\.?|poles?|极|極|p|р)(?:\s*\+?\s*n)?(?![\p{L}\p{N}])/iu, take);
  // "1P10A", "C16 III"
  if (poles === undefined) left = left.replace(/^([1-4])\s*p\s*(?=[bcdkz]?\d)/iu, take);
  if (poles === undefined) left = left.replace(/(?<=\d\s*a?)\s+(i{1,3}|iv)$/iu, (_, n: string) => take('', String(['i', 'ii', 'iii', 'iv'].indexOf(n.toLowerCase()) + 1)));
  // "NXB-63 C32/3", "LS B16/1+N"
  if (poles === undefined) left = left.replace(/(?<=(?:^|[^\p{L}\p{N}])(?:[bcdkz]\s?\d+\s*a?|\d+\s*a))\s*[/-]\s*([1-4])(?:\s*\+\s*n)?$/iu, take);
  // A Japanese one: the frame, and what it trips at.
  const trip = /(?<![\p{L}\p{N}.])(\d+)\s*at(?!\p{L})/iu.exec(left);
  const set = trip ?? /(?:整定(?:电流|值)?|设定|set(?:ting)?|ir)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*[aа安]?(?![\p{L}\p{N}])/iu.exec(left);
  // The marked rating, "C16", before a number in amps, before the frame in a
  // type designation, which is neither. A range, "9-14A", is no rating.
  const inAmps = [...left.matchAll(/(?<![\p{L}\p{N}.,])(?:(\d+)\s*[-–~]\s*)?(\d+(?:[.,]\d+)?)\s*[aа安](?![\p{L}\p{N}])/giu)].filter((m) => !m[1] || Number(m[1]) > Number(m[2]));
  const found = set ??
    /(?<![\p{L}\p{N}])[bcdkzсвдк]\s?\d+(?:[.,]\d+)?\s*a?(?![\p{L}\p{N}])/iu.exec(left) ??
    (inAmps.length === 1 ? inAmps[0] : null) ??
    (poles !== undefined ? /^[\s/,-]*\d+(?:[.,]\d+)?[\s/,-]*$/.exec(left) : null);
  const mark = !found ? '' : set ? set[1] : found === inAmps[0] ? `${inAmps[0][2]} A` : found[0].replace(/^[\s/,-]+|[\s/,-]+$/g, '');
  const value = found && whole(mark);
  if (!value) return null;
  const at = found.index + (found === inAmps[0] ? found[0].length - found[0].replace(/^\d+\s*[-–~]\s*/, '').length : 0);
  const rest = (left.slice(0, at) + ' ' + left.slice(found.index + found[0].length)).replace(/[(（]\s*[)）]/g, ' ').replace(/^[\s/,;-]+|[\s/,;-]+$/g, '').replace(/\s+/g, ' ');
  // "4P 16A C"
  if (!value.curve && /^[bcdkz]$/i.test(rest)) return { ...value, curve: rest.toUpperCase(), ...(poles ? { poles } : {}) };
  return { ...value, ...(poles ? { poles } : {}), ...(rest ? { rest } : {}) };
}

export interface RcdText {
  mA?: number;
  type?: string;
  /** What else is there: its rating, a delay. */
  rest?: string;
}

/** "30", "30 mA A", "30mA/AC型", "0.03 A", "F". */
export function readRcd(text: string, locale: Locale | undefined): RcdText | null {
  const s = plainText(text);
  const word = /^(?:type|typ|tipo?|тип|نوع|סוג)?\s*[-:]?\s*(AC|A|F|B)\s*(?:型|类|類|タイプ|type)?$/iu;
  const only = word.exec(s);
  if (only) return { type: only[1].toUpperCase() };
  // "40A/30mA", "30mA 0.1s", "40/0,03 A", "100mA S"
  const leak = leakIn(s);
  if (leak) {
    const rest = leak.rest.replace(RCD_WORDS, ' ').replace(/^[\s/,，、;+-]+|[\s/,，、;+-]+$/g, '').replace(/\s+/g, ' ');
    return { mA: leak.mA, ...(leak.type ? { type: leak.type } : {}), ...(rest ? { rest } : {}) };
  }
  // "Vigi 30", "A 30"; "RCD 1" and "F2" are names of devices.
  const turned = /^(?:(?:type|typ|tipo?|тип)\s*)?(AC|A|F|B)\s*[/,-]?\s*(\d+)$/iu.exec(s);
  if (turned && LEAKS.has(Number(turned[2]))) return { mA: Number(turned[2]), type: turned[1].toUpperCase() };
  const worded = s.replace(RCD_WORDS, ' ').trim();
  if (worded !== s && /^\d+(?:\s*(?:AC|A|F|B))?$/i.test(worded) && LEAKS.has(parseInt(worded, 10))) return readRcd(worded, locale);
  const m = /^(?:i\s*[δΔd]n\s*[=:]?\s*)?([\d.,]+)\s*(ma|мa|ма|毫安)?\s*[/,，、-]?\s*(.*)$/iu.exec(s);
  if (!m) return null;
  const n = positive(readNumber(m[1], locale));
  if (typeof n !== 'number') return null;
  // "0.03 A" is in amps; "30 A" is 30 mA of type A.
  if (!m[2] && n < 1 && /^a?$/i.test(m[3])) return m[3] ? { mA: Number((n * 1000).toPrecision(6)) } : null;
  if (!m[3]) return { mA: n };
  const type = word.exec(m[3]);
  return type ? { mA: n, type: type[1].toUpperCase() } : null;
}

export interface CableText {
  /** "3×2.5", or a cross-section alone, "2.5". */
  size: string;
  /** "YJV", "BV". */
  type?: string;
  /** What follows it: the conduit, "SC20". */
  rest?: string;
  /** The diameter of a solid wire that is given in the place of the
   *  cross-section, and what that comes to: "2.0", "3.14". */
  round?: readonly [string, string];
}

/** How many cables lie side by side, and what one of them is: "2×YJV 4×70",
 *  "双拼YJV-4×70", "2 runs 4x70", "4x35 //2". `cores`: "3根BV2.5" may as well be
 *  three single wires. */
function runsIn(s: string): { n: number; one: string; cores?: true } | null {
  const HAN: Record<string, number> = { 双: 2, 两: 2, 二: 2, 三: 3, 四: 4 };
  const count = (t: string) => HAN[t] ?? Number(t);
  const joined = String.raw`(?:sets?(?:\s+of)?|runs?(?:\s+of)?|parallel(?:\s+of)?|en\s+parall[eè]le|parallele?|cables?|c[âa]bles?|kabel|拼|组|組|条|條)`;
  const front =
    new RegExp(String.raw`^(\d{1,2}|[双两二三四])\s*(?:${joined}|//)\s*[:x×*-]?\s*(.+)$`, 'iu').exec(s) ??
    /^\(\s*(\d{1,2})\s*\)\s*(.+)$/u.exec(s);
  if (front && !/^[+/]/.test(front[2])) return { n: count(front[1]), one: front[2] };
  const wires = /^(\d{1,2}|[双两二三四])\s*(?:根|本)\s*[x×*-]?\s*(.+)$/u.exec(s) ?? /^(\d{1,2})\s*(?:[x×х*]\s*(?=[\p{L}(])|-\s*(?=\p{L}{2}))(?!\(\s*\d+\s*[x×х*g]\s*[\d(][^()]*(?:\([^()]*\))?[^()]*\)\s*[+/])(.+)$/iu.exec(s);
  // "2 NYM-J 3x2,5"
  const typed = /^(\d{1,2})\s+(?!(?:cores?|awg|adern?)(?!\p{L}))(\p{L}{2}[\p{L}\d-]*\s+\d+\s*[x×х*g]\s*\d.*)$/iu.exec(s);
  if (typed) return { n: Number(typed[1]), one: typed[2] };
  if (wires) return { n: count(wires[1]), one: wires[2], cores: true };
  const back =
    new RegExp(String.raw`^(.+?)[\s,;(（-]*(?:(\d{1,2}|[双两二三四])\s*(?:${joined}|根)|//\s*(\d{1,2})|(?<=[\s)）²a-z])[x×х*]\s*(\d))(?:\s*(?:并联|並列|parallel))?\s*[)）]?$`, 'iu').exec(s);
  // "4C x 4" is one of four cores, "BV 2.5 x3" three wires.
  if (!back || /(?<![\p{L}\d])\d\s*(?:c|cores?|芯|心)$/iu.test(back[1])) return null;
  return { n: count(back[2] ?? back[3] ?? back[4]), one: back[1], ...(back[4] ? { cores: true as const } : {}) };
}

/** The brackets around all of it. */
const bare = (s: string): string => {
  const m = /^\s*[(（](.*)[)）]\s*$/u.exec(s);
  return m && balanced(m[1]) ? m[1] : s;
};

/** "3G2.5", "2.5 mm²", "YJV-5*6", "BV 3x2.5 SC20", "3 #12 + 1 #12 G THHN",
 *  "2(YJV-4×70)": two of them, "3(1×4)+PE4": three single cores. */
export function readCable(text: string): CableText | null {
  const all = plainText(text);
  // Of a network, "CAT6", not of a circuit.
  if (/(?<!\p{L})(?:cat\.?\s*-?\d|[usf/]{1,4}tp(?!\p{L}))/iu.test(all)) return null;
  const run = runsIn(all);
  if (!run) return readOneCable(bare(all) === all ? text : bare(all));
  if (!(run.n >= 1 && run.n <= 12)) return null;
  const inner = bare(run.one);
  const one = readOneCable(inner);
  if (!one) return null;
  const { size, round, ...rest } = one;
  // An American one says it in words, as it is written there.
  if (/#|awg|kcmil|mcm|\/0/i.test(size)) return readCableSize(`${run.n} sets ${size}`)?.runs === run.n ? { size: `${run.n} sets ${size}`, ...rest } : null;
  if (/^[\d.]+$/.test(size)) return run.cores ? { size: `${run.n}×${size}`, ...rest, ...(round ? { round } : {}) } : null;
  // Twice two of them: nobody writes that.
  if ((readCableSize(size)?.runs ?? 1) > 1) return null;
  return { size: `${run.n}×(${size})`, ...rest, ...(round ? { round } : {}) };
}

/** Cores there are in a cable. */
const FEW = new Set([1, 2, 3, 4, 5, 7]);
const SECTION: ReadonlySet<number> = new Set([0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3.5, 4, 5.5, 6, 8, 10, 14, 16, 22, 25, 35, 38, 50, 60, 70, 95, 100, 120, 150, 185, 200, 240, 300, 325, 400, 500, 630]);

function readOneCable(text: string): CableText | null {
  // "2.5mm²×3" is three of them, "BV2.5" has no space.
  const turned = /^([a-z][a-z-]*[- ])?(\d+(?:[.,]\d+)?)\s*(?:mm²|mm2|平方)\s*[x×*]\s*(\d)\s*(?:c|芯|根)?$/i.exec(plainText(text));
  if (turned) return readOneCable(`${turned[1] ?? ''}${turned[3]}×${turned[2]}`);
  const tight = /^([a-z]{2,8})(\d+(?:[.,]\d+)?)\s*(?:mm²|mm2|平方)?$/i.exec(plainText(text));
  if (tight && !/^(?:awg|sc|pc|mt|ct|kbg|jdg)$/i.test(tight[1]) && readCableSize(tight[2])) return { size: String(Number(tight[2].replace(',', '.'))), type: tight[1].toUpperCase() };
  // "VVF2.0-3C" is 2.0 mm across, "CV5.5sq-3C" 5.5 mm².
  const jis = /^([a-z][a-z/-]*?)[\s-]*(\d+(?:\.\d+)?)\s*(sq|mm²|mm2|mm)?\s*[-×x*\s]\s*(\d)\s*(?:c|心|芯)$/i.exec(plainText(text));
  if (jis) {
    const [, type, n, unit, cores] = jis;
    const round = unit?.toLowerCase() === 'mm' || (!unit && /^(?:vvf|vvr|iv|hiv|em-eef|eef)$/i.test(type) && /^(?:1\.2|1\.6|2\.0|2\.6|3\.2)$/.test(n));
    const size = round ? String(Number(((Math.PI / 4) * Number(n) ** 2).toPrecision(3))) : String(Number(n));
    return { size: `${cores}×${size}`, type: type.toUpperCase(), ...(round ? { round: [n, size] as const } : {}) };
  }
  // The live cores over the earth of a flat British cable: 2.5/1.5.
  const flat = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(?:mm²|mm2)?$/.exec(plainText(text));
  if (flat && Number(flat[2]) >= 1 && Number(flat[2]) <= Number(flat[1]) && readCableSize(flat[1])) return { size: `${Number(flat[1])}/${Number(flat[2])}` };
  const s = plainText(text.replace(/(\d)\s*²/g, '$1 mm²'))
    .replace(/mm\s*\^?2(?!\d)|mm²|平方(?:毫米)?|кв\.?\s?мм|мм2?|(?<=\d\s*)sq\.?\s*(?:mm)?(?!\p{L})/giu, 'mm²')
    .replace(/(?<=[\d)])\s*[x×х*]\s*(?=[\d(])/giu, '×')
    // "3C x 35", "4C 95mm2", "4×1c16", "4芯×6"
    .replace(/(?<![\p{L}\d.,])(\d)\s*(?:cores?|c|芯|心)\s*[x×х*]?\s*(?=\d)/giu, '$1×')
    .replace(/mm²(?=\s*[+/)])/g, '')
    .replace(/\+\s*(\d+(?:[.,]\d+)?)\s*(?:mm²)?\s*(?:cpc|pe|ecc|earth)(?!\p{L})/giu, '+PE$1');
  if (!/\d/.test(s) || !balanced(s)) return null;
  if (/#|awg|kcmil|mcm|\/\s*0(?!\.)/i.test(s) && !/mm²/.test(s)) {
    const type = /(?<![\p{L}\d])(x?thhn(?:\/thwn(?:-2)?)?|thwn?(?:-2)?|xhhw(?:-2)?|nm-b|mc|uf-b|use-2|rhw(?:-2)?)$/iu.exec(s);
    const size = type ? s.slice(0, type.index).trim() : s;
    return readCableSize(size) ? { size, ...(type ? { type: type[1].toUpperCase() } : {}) } : null;
  }
  // "4×1×16" are four single cores, "2×4×70" two cables, "4×35×2" as well.
  let wrong = false;
  const three = s.replace(/(?<![\d.,])(\d{1,2})×(\d+(?:[.,]\d+)?)×(\d+(?:[.,]\d+)?)(?![\d.,]*×)/gu, (all, a: string, b: string, c: string) => {
    const [n, m, k] = [a, b, c].map((x) => Number(x.replace(',', '.')));
    if (FEW.has(m) && SECTION.has(k)) return `${a}×(${b}×${c})`;
    if (k >= 2 && k <= 6 && FEW.has(n) && SECTION.has(m)) return `${c}×(${a}×${b})`;
    wrong = true;
    return all;
  }).replace(/(?<![\d.,×])(\d{1,2})×(\d)\s*g\s*(\d+(?:[.,]\d+)?)/giu, '$1×($2G$3)');
  if (wrong) return null;
  const sizes = String.raw`\d+(?:[.,]\d+)?`;
  const plus = String.raw`(?:\s*\+\s*(?:pe\s*)?(?:\d+\s*[x×х*]\s*)?(?:pe|e)?${sizes}(?![\d.,]*\s*[x×х*]\s*\d))*(?:/(?:pe|e)?${sizes}(?![\d.,]|\s*k?[va](?!\p{L})))?`;
  const tidy = (t: string) =>
    t
      .replace(/mm²/g, '')
      .replace(/,/g, '.')
      .replace(/[x*х]/gi, '×')
      .replace(/(\d)\s*g\s*(?=\d)/gi, '$1G')
      .replace(/\s*([×+()/])\s*/g, '$1')
      .replace(/pe/gi, 'PE')
      .trim();
  const trim = (t: string) => t.replace(/^[\s\-–_:/,;]+|[\s\-–_:/,;]+$/g, '');
  /** What stands before it is its type. A count in it is none. */
  const made = (size: string, before: string, rest: string): CableText | null => {
    // "3×2.5+PE", "3x1.5+N+PE": cores as thick as the others.
    const alike = /^\s*((?:\+\s*(?:n|pen?|e|tt?)(?![\p{L}\d])\s*)+)/iu.exec(rest);
    if (alike) return made(size + alike[1].replace(/\s/g, '').toUpperCase().replace(/\+TT?/g, '+PE'), before, rest.slice(alike[0].length));
    const type = trim(before);
    if (type.replace(/\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?\s*k?v/gi, '').split(/[\s-]+/).some((w) => /^\d|^[(（]|^[x×*]$/i.test(w)) || /[根拼双组条]|(?<!\p{L})(?:sets?|runs?)(?!\p{L})/iu.test(type)) return null;
    // An earth that is thicker than the rest is something else.
    const [main, earth] = [Number(/(\d+(?:\.\d+)?)(?=[^\d.]*(?:[+/]|$))/.exec(size)?.[1]), Number(/\/(?:PE|E)?(\d+(?:\.\d+)?)$/.exec(size)?.[1] ?? 0)];
    if (earth > main) return made(size.replace(/\/[^/]*$/, ''), before, `${earth}${rest ? ` ${rest}` : ''}`);
    return { size, ...(type ? { type } : {}), ...(trim(rest) ? { rest: trim(rest) } : {}) };
  };
  // Several in brackets, with the type before them or inside.
  const core = String.raw`(?:\d+\s*[x×х*]\s*\(\s*\d+\s*[x×х*g]\s*${sizes}\s*\)|\d+\s*[x×х*g]\s*${sizes})${plus}`;
  const sets = new RegExp(String.raw`(?<![\p{L}\p{N}.,])(\d{1,2})\s*[x×х*]?\s*\(\s*([^()\d]*?|[^()]*?[\p{L}\d]+[\s-]+)(${core})\s*(?:mm²)?\s*\)(${plus})\s*(?:mm²)?`, 'iu').exec(three);
  if (sets) {
    const size = `${sets[1]}×(${tidy(sets[3])})${tidy(sets[4])}`;
    const types = [trim(three.slice(0, sets.index)), trim(sets[2])].filter(Boolean);
    return types.length < 2 && readCableSize(size) ? made(size, types[0] ?? '', three.slice(sets.index + sets[0].length)) : null;
  }
  if (/\d\s*\(|\(\s*\d+\s*[x×х*g]/i.test(three)) return null;
  const cores = String.raw`\d+\s*[x×х*g]\s*${sizes}${plus}`;
  const found =
    new RegExp(String.raw`(?<![\d.,])${cores}(?![\d])\s*(?:mm²)?`, 'iu').exec(s) ??
    new RegExp(String.raw`(?<![\p{N}.,])${sizes}\s*mm²`, 'iu').exec(s) ??
    new RegExp(`^${sizes}$`).exec(s) ??
    // "ZR-BV-2.5"
    (/^[a-z][a-z0-9]*(?:-[a-z][a-z0-9]*)*[- ]\d+(?:\.\d+)?$/i.test(s) && readCableSize(s.slice(Math.max(s.lastIndexOf('-'), s.lastIndexOf(' ')) + 1)) ? /\d+(?:\.\d+)?$/.exec(s) : null);
  if (!found) return null;
  // "0.6/1kV-3x2.5": no part of a number goes missing.
  return made(tidy(found[0]), s.slice(0, found.index), s.slice(found.index + found[0].length));
}

const balanced = (s: string): boolean => {
  let open = 0;
  for (const c of s) {
    if (c === '(') open++;
    else if (c === ')' && --open < 0) return false;
  }
  return open === 0;
};
