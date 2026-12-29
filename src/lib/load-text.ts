/**
 * Reads one typed line into a load: "EV charger 11kW 25m", 「充电桩 11 kW 25
 * 米」, "2,2 kW Lüfter 14 m". On the user's machine, without the assistant.
 *
 * Only what is written with a unit counts, or in a form that means one thing
 * only: a phase (L2), a breaker (C16), a cable (3G2.5). A number that stands
 * alone could be a power, a length or part of a name, so it is handed back as
 * not understood, and a load without a power stays without one.
 */

import type { Locale } from '../i18n';
import { libTextIn } from '../i18n/library';
import { searchSynonyms } from '../i18n/search-synonyms';
import { libraryById } from '../element-library';
import { KW_PER_HP } from '../health/graph';
import { CIRCUIT_LOADS } from './circuit-edit';
import { normalizeSearch } from './library-search';
import { readNumber, splitMark } from './number-entry';
import { cableSections, ratingsFor, readCableSize } from './sizing';

export interface LoadText {
  /** Library id of the load; absent when no word says it. */
  kind?: (typeof CIRCUIT_LOADS)[number];
  /** What is left of the text, as typed: the name on the drawing. */
  name: string;
  kw?: number;
  /** Where the power was given in horsepower. */
  hp?: number;
  phases?: 1 | 3;
  metres?: number;
  /** "L2". */
  phase?: string;
  /** "C16". */
  breaker?: number;
  tripCurve?: string;
  /** The cable, as it is written on a drawing: "3G2.5 mm²". */
  size?: string;
  /** Pieces that mean something nobody could tell, in their order: "11",
   *  "2x", "1,250 kW". */
  notUnderstood: string[];
}

/** Not in the middle of a word. */
const END = String.raw`(?![\p{L}\p{N}])`;
/** Behind a comma without a space ("charger,22kW") it is the next thing. What
 *  makes it another number comes along, to be refused: a minus, a range, an
 *  exponent, a mark with nothing before it. */
const NUMBER = String.raw`(?<!\p{N}|\p{N}[.,\u066b\u066c])(?:(?<![^\s\0,;:、；(])[-–−.,]\s?(?=\p{N}))?(?:\p{N}+(?:[.,]\p{N}+)?[-–~](?=\p{N}))?\p{N}+(?:[.,\u066b\u066c]\p{N}+)*(?:e[-+]?\p{N}+)?`;
/** Fractional horsepower: "1/2 hp", "1 1/2 hp". */
const FRACTION = String.raw`(?<![\p{N}.,/])(?:(\d+)[\s-]+)?(\d+)\s*/\s*(\d+)`;

interface Unit {
  of: 'kw' | 'hp' | 'm';
  factor: number;
  words: string;
}
/** Longer spellings first: "kW" before "W", "馬力" before the metre. */
const UNITS: readonly Unit[] = [
  { of: 'kw', factor: 1, words: String.raw`kilowatts?|kilovatios?|quilowatts?|kw|квт|киловатт\p{L}*|千瓦|キロワット|کیلو\s?وات|كيلو\s?واط|ك\.?\s?و(?:اط)?|קילו\s?וואט|קילוואט|קו["״]?ט|ק["״]ו` },
  { of: 'kw', factor: 1000, words: String.raw`megawatts?|mw|мвт|兆瓦|メガワット|مگاوات|ميجا\s?واط|מגה\s?וואט` },
  { of: 'kw', factor: 0.001, words: String.raw`watts?|vatios?|w|вт|ватт\p{L}*|瓦特?|ワット|وات|واط|וואט|ואט` },
  { of: 'hp', factor: 1, words: String.raw`hp|bhp|horse\s?power|匹|马力|馬力|л\.?\s?с\.?|اسب\s?بخار|حصان|כ["״]ס|כוח\s?סוס` },
  // Metric horsepower, the one of these languages.
  { of: 'kw', factor: 0.73549875, words: String.raw`cv|ch|ps` },
  { of: 'm', factor: 1000, words: String.raw`km|kilomet(?:er|re)s?|kil[oó]met?ros?|quil[oô]metros?|kilomètres?|км|километр\p{L}*|公里|千米|キロ(?:メートル)?|کیلومتر\p{L}*|كيلومتر\p{L}*|كم|ק["״]מ|קילומטר\p{L}*` },
  { of: 'm', factor: 1, words: String.raw`m(?:et(?:er|re)s?|etros?|ètres?|tr?s?)?|м(?:етр\p{L}*)?|米|公尺|メートル|متر\p{L}*|م|מטר\p{L}*|מ['׳]?` },
  { of: 'm', factor: 0.3048, words: String.raw`f(?:ee|oo)?t|pies?|pés|pieds?|фут\p{L}*|英尺|フィート|فوت|قدم|רגל` },
];

const THREE = [
  String.raw`(?<![\p{L}\p{N}])(?:3|three|tri)[\s-]*(?:ph(?:ases?)?|φ|ø|~)${END}`,
  String.raw`(?<![\p{L}\p{N}])3\s*~`,
  String.raw`[三3]\s*相(?:[电電])?`,
  String.raw`(?<!\p{L})(?:dreiphasig\p{L}*|3-phasig\p{L}*|drehstrom|trif[aá]sic\p{L}*|triphas[ée]\p{L}*|(?:тр[её]х|3)[\s-]*фазн\p{L}*|3ф)${END}`,
  String.raw`(?<!\p{L})(?:سه[\s\u200c]*فاز|ثلاثي\p{L}*(?:\s+ال(?:طور|أطوار))?|3\s*فاز|תלת[\s\-־]*פאז\p{L}*)`,
];
const ONE = [
  String.raw`(?<![\p{L}\p{N}])(?:1|one|single)[\s-]*(?:ph(?:ases?)?|φ|ø|~)${END}`,
  String.raw`(?<![\p{L}\p{N}])1\s*~`,
  String.raw`[单單1]\s*相(?:[电電])?`,
  String.raw`単相`,
  String.raw`(?<!\p{L})(?:einphasig\p{L}*|1-phasig\p{L}*|wechselstrom|monof[aá]sic\p{L}*|monophas[ée]\p{L}*|(?:одно|1)[\s-]*фазн\p{L}*|1ф)${END}`,
  String.raw`(?<!\p{L})(?:تک[\s\u200c]*فاز|أحادي\p{L}*(?:\s+ال(?:طور|أطوار))?|חד[\s\-־]*פאז\p{L}*)`,
];
/** Words that only say what the number behind them is. */
const LEADS = String.raw`(?:(?:cable|run)\s+length|length|power|rating|[线電电]缆?[长長]度?|线路长度?|[长長]度?|功率|Leitungslänge|Kabellänge|Länge|Leistung|longueur|puissance|longitud|potencia|comprimento|potência|длина|мощность|長さ|容量|طول|الطول|توان|القدرة|אורך|הספק)\s*[:=]?\s*$`;
const phaseWords = (list: readonly string[]) => new RegExp(list.join('|'), 'iu');
const [THREE_PHASE, ONE_PHASE] = [phaseWords(THREE), phaseWords(ONE)];

const LOCALES: readonly Locale[] = ['en', 'zh', 'es', 'pt', 'fr', 'de', 'ja', 'ru', 'fa', 'ar', 'he'];
type Kind = (typeof CIRCUIT_LOADS)[number];
type Word = { text: string; kind: Kind };
const wordCache = new Map<Locale, Word[]>();

/** The names and trade words of every load in one language. */
function wordsIn(locale: Locale): Word[] {
  const known = wordCache.get(locale);
  if (known) return known;
  const out: Word[] = [];
  for (const kind of CIRCUIT_LOADS) {
    const name = libTextIn(locale, `${kind}.name`, libraryById[kind]?.name);
    const parts = name.replace(/[(（][^)）]*[)）]/g, '').split(/[/／,،、]/);
    // Words the search table has no place for: they name a load, not a symbol.
    for (const w of [...parts, ...searchSynonyms(kind, locale), ...(MORE[kind] ?? [])]) {
      const text = normalizeSearch(w).trim();
      if (text.length > 1 || /\p{Script=Han}/u.test(text)) out.push({ text, kind });
    }
  }
  wordCache.set(locale, out);
  return out;
}
/** Everyday loads that are drawn with the general symbols. */
const MORE: Partial<Record<Kind, readonly string[]>> = {
  luminaire: ['lighting', 'lights', 'light', 'lamp', '灯', '灯具', '照明'],
  'ev-charger': ['ev', 'ev charger', 'ev charging', 'charger', '充电桩'],
  heater: ['heating', 'heat', '加热', '加热器', '电热水器', '烤箱', '烘箱'],
  'async-motor': ['水泵', '泵', '风机', '电动机'],
};

const spacedOut = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** The load a text is about: the longest word that is in it. In the user's
 *  language first, then English, then any. */
function kindOf(text: string, locale: Locale): Kind | undefined {
  const s = normalizeSearch(text);
  const within = (w: string): boolean => {
    for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) {
      // Chinese and Japanese write no spaces; a German compound ends with what
      // it is ("Umwälzpumpe"); plurals and cases go on behind the word.
      const starts = i === 0 || !/\p{L}/u.test(s[i - 1]);
      const rest = /^\p{L}*/u.exec(s.slice(i + w.length))![0].length;
      if (spacedOut.test(w) || (starts && rest <= (w.length > 3 ? 3 : w.length > 2 ? 1 : 0)) || (w.length > 4 && rest <= 2)) return true;
    }
    return false;
  };
  for (const list of [[locale], ['en' as Locale], LOCALES]) {
    let best: Word | undefined;
    for (const l of list) for (const w of wordsIn(l)) if (w.text.length > (best?.text.length ?? 0) && within(w.text)) best = w;
    if (best) return best.kind;
  }
  return undefined;
}

export function readLoadText(typed: string, locale: Locale = 'en'): LoadText {
  // Full-width letters and digits as the plain ones, Arabic digits as Latin:
  // but the name keeps its own letters.
  // A full-width comma is never the mark of a decimal.
  let text = typed
    .replace(/，/g, '\ue000')
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));
  const odd: { at: number; text: string }[] = [];
  const out: LoadText = { name: '', notUnderstood: [] };
  /** Taken out, in place, so that the pieces keep their order. */
  const blank = (at: number, length: number) => {
    text = text.slice(0, at) + '\u0000'.repeat(length) + text.slice(at + length);
  };
  const refuse = (at: number, piece: string) => {
    odd.push({ at, text: piece.replace(/^\s*,|\s+$/g, '').trim() });
    blank(at, piece.length);
  };

  for (const [re, phases] of [[THREE_PHASE, 3], [ONE_PHASE, 1]] as const) {
    const m = re.exec(text);
    if (!m) continue;
    if (out.phases) refuse(m.index, m[0]);
    else {
      out.phases = phases;
      blank(m.index, m[0].length);
    }
  }

  // On which line. All three together are three phases, as is said already.
  const lines = [...text.matchAll(/(?<![\p{L}\p{N}])L\s?([123])(?![\p{L}\p{N}])/giu)];
  if (new Set(lines.map((m) => m[1])).size === 3 && lines.length === 3 && !out.phases) {
    out.phases = 3;
    for (const m of lines) blank(m.index, m[0].length);
  } else {
    for (const m of lines) {
      if (out.phase || out.phases === 3) refuse(m.index, m[0]);
      else {
        out.phase = `L${m[1]}`;
        out.phases = 1;
        blank(m.index, m[0].length);
      }
    }
  }

  // "C16", "C16A". A capital, and a rating there is: "room B2" is a name.
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])[BCDKZСВД](\\d{1,3})(?:\\s?A)?${END}`, 'gu'))) {
    const [curve] = splitMark(m[0].replace(/\s?A$/, ''), ['B', 'C', 'D', 'K', 'Z']);
    if (!curve || !ratingsFor('iec').includes(Number(m[1]))) continue;
    if (out.breaker) refuse(m.index, m[0]);
    else {
      Object.assign(out, { breaker: Number(m[1]), tripCurve: curve });
      blank(m.index, m[0].length);
    }
  }

  // "3G2.5", "5x6 mm²"; "3x4 kW" is three loads.
  const anyUnit = UNITS.map((u) => u.words).join('|');
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}.,])([2-5])\\s?([Gx×*х])\\s?(\\d{1,3}(?:[.,]\\d+)?)(?:\\s?(?:mm2|mm²|平方))?(?![\\p{N}.,]\\p{N})(?!\\p{L})(?!\\s*(?:${anyUnit})${END})`, 'giu'))) {
    const section = m[3].replace(',', '.');
    if (!cableSections('iec').includes(section) || !readCableSize(section)) continue;
    if (out.size) refuse(m.index, m[0]);
    else {
      out.size = `${m[1]}${/g/i.test(m[2]) ? 'G' : '×'}${section} mm²`;
      blank(m.index, m[0].length);
    }
  }

  // "2x 5 kW", "3 × 11 kW": how many, which a circuit of one load has not.
  for (const m of [...text.matchAll(/(?<![\p{L}\p{N}.,])\p{N}+\s*(?:[x×*х]|台|個|个|盏|只)(?!\p{L})/giu)]) refuse(m.index, m[0]);

  // "1/2 hp" before "2 hp".
  const half = new RegExp(`${FRACTION}\\s*(?:${UNITS.find((u) => u.of === 'hp')!.words})${END}`, 'iu').exec(text);
  if (half && Number(half[3]) > 0) {
    out.hp = Number(half[1] ?? 0) + Number(half[2]) / Number(half[3]);
    out.kw = Number((out.hp * KW_PER_HP).toPrecision(4));
    blank(half.index, half[0].length);
  }

  /** Behind a unit: the next number ("11kW25m"), or Chinese without a space.
   *  "m2" is an area. */
  const after = (u: Unit) =>
    `(?:${u.words})(?:${u.of === 'm' ? '(?!\\p{L}|[23](?!\\p{N}))' : '(?!\\p{L})'}|(?<=\\p{Script=Han})|(?=[\\p{Script=Han}\\p{Script=Katakana}]))`;
  type Hit = { at: number; piece: string; number: string; unit: Unit };
  const hits: Hit[] = [];
  for (const unit of UNITS) {
    for (const m of text.matchAll(new RegExp(`(${NUMBER})[\\s\\u200c-]*${after(unit)}`, 'giu'))) {
      if (!hits.some((h) => h.at < m.index + m[0].length && m.index < h.at + h.piece.length)) hits.push({ at: m.index, piece: m[0], number: m[1], unit });
    }
  }
  for (const { at, piece, number, unit } of hits.sort((a, b) => a.at - b.at)) {
    // ".5 kW" is a half; ",5 kW" can be that or the next thing on the list.
    const plain = number.replace(/^\./, '0.');
    const reading = /^\p{N}[\p{N}.,\u066b\u066c]*$/u.test(plain) ? readNumber(plain, locale) : null;
    const value = reading && 'value' in reading && reading.value > 0 ? reading.value : undefined;
    const taken = unit.of === 'm' ? out.metres !== undefined : out.kw !== undefined;
    // 1,250 can be two numbers a thousand times apart; a second power or
    // length contradicts the first.
    if (value === undefined || taken) {
      refuse(at, piece);
      continue;
    }
    const clean = (n: number) => Number(n.toPrecision(12));
    if (unit.of === 'm') out.metres = Number((value * unit.factor).toPrecision(unit.factor >= 1 ? 12 : 3));
    else if (unit.of === 'hp') {
      out.hp = value;
      out.kw = Number((value * KW_PER_HP).toPrecision(4));
    } else out.kw = unit.factor > 0.7 && unit.factor < 0.8 ? Number((value * unit.factor).toPrecision(4)) : clean(value * unit.factor);
    blank(at, piece.length);
    const lead = new RegExp(`(?:(?<!\\p{L})|(?<=\\p{Script=Han}))${LEADS}`, 'iu').exec(text.slice(0, at));
    if (lead) blank(lead.index, lead[0].length);
  }

  // Numbers with any other unit, and numbers alone. One right behind a word is
  // its number, "Pump 2", but only once the power is known: before that it may
  // well be the power.
  for (const m of [...text.matchAll(new RegExp(`${NUMBER}(?:\\s?(?:kva|va|kv|v|ka|a|mm²|mm2|mm|hz|%|°c)${END})?`, 'giu'))]) {
    // "AHU-3", "P2"; but Chinese puts no space before a number either.
    const before = text[m.index - 1] ?? '';
    const attached = /[\p{L}\-_.#]/u.test(before) && !spacedOut.test(before) && !/^[-–−.,]/.test(m[0]);
    const followed = /[\p{L}#]/u.test(text[m.index + m[0].length] ?? '');
    const numbered = /^\p{N}+$/u.test(m[0]) && /\p{L}\s*$/u.test(text.slice(0, m.index)) && out.kw !== undefined;
    if (attached || followed || numbered) continue;
    refuse(m.index, m[0]);
  }

  out.name = text
    .split('\u0000')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/[([{【][\s,;、\ue000]*[)\]}】]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\ue000/g, '，')
    .replace(/\s+([,;，、；،])/g, '$1')
    .replace(/([,;，、；،])(?:\s*[,;，、；،])+/g, '$1')
    .replace(/^[\s,;:，、；：،.\-–()[\]/@+]+|[\s,;:，、；：،\-–([/@+]+$/g, '');
  const kind = kindOf(out.name, locale);
  if (kind) out.kind = kind;
  out.notUnderstood = odd.sort((a, b) => a.at - b.at).map((o) => o.text);
  return out;
}
