/**
 * A list of loads out of a spreadsheet, as circuits: which column is what, by
 * its header or by what stands in it, and what each row says. What cannot be
 * told is not decided here: it is handed back, to be asked. All pure.
 */

import type { Locale } from '../i18n';
import type { BoardSupply, CircuitRow } from './add-circuits';
import { isAutoWord, isBlank, isNone, isUnclear, plainText, readBreaker, readCable, readCurve, readLength, readPhase, readPoles, readPower, readRcd, readShare, type RcdText, type Unclear } from './cell-text';
import { readLoadText } from './load-text';
import { readCableSize } from './sizing';
import { readNumber } from './number-entry';
import { readNumbers, type Numbers } from './column-numbers';
import { coresIn } from './cable-runs';
import { rowsOver, sameKw } from './paste-parts';
import { readHeader, unitOfText, type Heading, type PasteField } from './table-headers';

export type { PasteField };

/** The cells of copied text: tab-separated as spreadsheets copy it, with their
 *  quotes, else CSV, else columns lined up with spaces, else one column.
 *  `setIn`: spaces in front of a cell stay, as ideographic ones: they say what
 *  stands under what. */
export function readGrid(text: string, setIn = false): string[][] {
  const s = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/\n+$/, '');
  if (!s.trim()) return [];
  let rows: string[][];
  const ruled = s.split('\n').filter((l) => l.trim());
  if (s.includes('\t')) rows = split(s, '\t');
  // A table as Markdown has it.
  else if (ruled.length > 1 && ruled.every((l) => /^\s*\|.*\|\s*$/.test(l))) {
    rows = ruled.filter((l) => !/^[\s|:-]+$/.test(l)).map((l) => l.trim().slice(1, -1).split('|'));
  }
  else {
    const lines = s.split('\n').filter((l) => l.trim());
    const even = (counts: number[]) => counts[0] > 0 && counts.every((n) => n === counts[0]);
    const csv = (sep: string): string[][] | null => {
      const cells = split(s, sep).filter((r) => r.some((c) => c.trim()));
      return cells.length > 1 && even(cells.map((r) => r.length - 1)) ? cells : null;
    };
    // "Pumpe 2,2 kW" has a comma and no columns.
    const commas = lines.every((l) => /,/.test(l.replace(/\d,(?=\d)/g, '')));
    const wide = lines.map((l) => l.trim().split(/ {2,}|\u3000+/));
    rows = csv(';') ?? (commas ? csv(',') : null) ?? (lines.length > 1 && even(wide.map((r) => r.length - 1)) ? wide : single(lines) ?? lines.map((l) => [l]));
  }
  rows = rows.map((r) =>
    r.map((c) => {
      const cell = c.replace(/\s+/g, ' ').trim();
      const lead = setIn && cell ? c.length - c.trimStart().length : 0;
      return '\u3000'.repeat(lead) + cell;
    }),
  );
  while (rows.length && rows[rows.length - 1].every((c) => !c)) rows.pop();
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => [...r, ...Array<string>(width - r.length).fill('')]);
}

/** Out of a PDF, one space between the columns: when each line has as many
 *  pieces and most of them are figures. */
function single(lines: readonly string[]): string[][] | null {
  const all = lines.map((l) => l.trim().split(/\s+/));
  const n = all[0]?.length ?? 0;
  if (all.length < 2 || n < 4 || all.some((r) => r.length !== n)) return null;
  const figures = all[0].filter((_, i) => all.every((r) => /\d/.test(r[i]) || isBlank(r[i]))).length;
  return figures >= 3 && !all[0].some((_, i) => all.every((r) => unitOfText(r[i]))) ? all : null;
}

function split(s: string, sep: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  let fresh = true;
  const end = () => {
    rows[rows.length - 1].push(cell);
    cell = '';
    fresh = true;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') cell += s[++i];
      else quoted = false;
    } else if (c === '"' && fresh && closes(s, i, sep)) [quoted, fresh] = [true, false];
    else if (c === sep) end();
    else if (c === '\n') {
      end();
      rows.push([]);
    } else {
      cell += c;
      fresh = false;
    }
  }
  end();
  return rows;
}
/** A quote that opens a cell is closed at the end of one: `1/2" pipe` is not. */
const closes = (s: string, at: number, sep: string) => {
  for (let i = at + 1; i < s.length; i++) {
    if (s[i] !== '"') continue;
    if (s[i + 1] === '"') i++;
    else return i + 1 === s.length || s[i + 1] === sep || s[i + 1] === '\n';
  }
  return false;
};

/** Why a column is asked about: nobody knows it; kilowatts or watts; it is the
 *  power after a calculation; 1 and 3 are lines or a number of phases. */
export type ColumnDoubt = 'header' | 'unit' | 'calc' | 'phase';

export interface PasteColumn {
  /** Its header, or ''. */
  title: string;
  field: PasteField;
  sure: boolean;
  why?: ColumnDoubt;
  /** The user said what it is. */
  picked?: true;
  /** What "1,500" is here, where the user said so. */
  three?: 'decimal' | 'group';
  /** Not said by its header word for word: it is looked at first. */
  loose?: true;
  /** The unit in the header. */
  unit?: string;
  /** A number of circuits, not of things. */
  circuits?: true;
  /** A power that is said to be that of one of them. */
  each?: true;
}

export interface PasteTable {
  columns: PasteColumn[];
  rows: string[][];
  /** Lines above the header: the title of the list. */
  above: string[];
  header: boolean;
  /** It was copied from the editor's own table: nothing in it is doubted. */
  own?: true;
  /** How far the rows are set in. */
  indent?: readonly number[];
  /** Cells that looked wrong and are right, "row.column". */
  ok?: readonly string[];
}

const isNumber = (s: string) => /^[+-]?[\d.,\s]+%?$/.test(plainText(s));

/** Which column is what. Without a header only what the cells say themselves
 *  counts: a unit, a phase, a marking. Numbers alone are not guessed at. */
export function readTable(given: string[][], locale: Locale, ansi = false, own = false): PasteTable {
  const lead = new Map<string[], number>();
  const flat = given.map((r) => {
    const cells = r.map((c) => c.replace(/^\u3000+/, ''));
    const first = r.find((c) => /\p{L}/u.test(c)) ?? '';
    lead.set(cells, first.length - first.replace(/^\u3000+/, '').length);
    return cells;
  });
  const grid = oneSided(upright(flat, ansi), ansi);
  const at = headerRow(grid, ansi);
  const above = grid.slice(0, Math.max(0, at)).flatMap((r) => r.filter(Boolean).join(' ') || []);
  let rows = grid.slice(at + 1);
  let titles = at < 0 ? (grid[0] ?? []).map(() => '') : [...grid[at]];
  const under = at >= 0 ? secondHeader(titles, rows, ansi) : null;
  if (under) {
    titles = under;
    rows = rows.slice(1);
  }
  // A second line with the units of the first.
  const units = at >= 0 && rows[0]?.some(Boolean) && rows[0].every((c) => !c || unitOfText(c)) ? rows[0] : null;
  if (units) {
    rows = rows.slice(1);
    titles = titles.map((title, i) => (units[i] ? (title ? `${title} (${units[i]})` : units[i]) : title));
  }
  rows = rows.filter((r) => r.some(Boolean));
  const heads = titles.map((title) => (title ? readHeader(title, ansi) : null));
  const columns = titles.map((title, i): PasteColumn => {
    const cells = rows.map((r) => r[i]).filter((c) => !isBlank(c));
    const head = heads[i];
    // "Type" over B, B, C, and "MCB type" over the same.
    const curves = cells.length > 0 && cells.every((c) => readCurve(c));
    if (head && curves && (!head.sure || head.breaker)) return { title, field: 'curve', sure: true, loose: true };
    // "供电方式" may also be how the line runs.
    if (head?.field === 'phase' && /供|配|接线|supply/i.test(title) && cells.length && !cells.some((c) => readPhase(c, locale))) return { title, field: 'other', sure: true, loose: true };
    // "Circuits" over W1, W2, W3.
    if (head?.circuits && cells.length && !cells.every(isNumber)) return { title, field: cells.every(isTag) ? 'name' : 'unknown', sure: cells.every(isTag), ...(cells.every(isTag) ? {} : { why: 'header' as const }) };
    // "Load" over nothing but numbers is how much, not what.
    if (head?.field === 'load' && cells.length && cells.every(isNumber)) return { title, field: 'unknown', sure: false, why: 'unit' };
    if (head?.sure) return { title, field: head.field, sure: true, ...(head.loose ? { loose: true as const } : {}), ...(head.unit ? { unit: head.unit } : {}), ...(head.circuits ? { circuits: true as const } : {}), ...(head.each ? { each: true as const } : {}) };
    const field = byCells(cells, locale);
    const sure = field !== 'unknown' || !cells.length;
    return { title, field, sure, ...(sure ? (cells.length ? { loose: true as const } : {}) : { why: 'header' as const }) };
  });
  if (at < 0) nameTexts(columns, rows);
  if (!ansi) onLines(columns, rows);
  aboutTheBreaker(columns, heads, rows, locale);
  installed(columns, heads, rows);
  aboutTheCable(columns, rows);
  // "Nr" over F1, F2 beside "Stromkreis" over words: the number and the load.
  const words = columns.findIndex((c, i) => c.field === 'name' && rows.filter((r) => !isBlank(r[i]) && !isTag(r[i])).length > rows.length / 2);
  if (words >= 0 && !columns.some((c) => c.field === 'load')) Object.assign(columns[words], { field: 'load', loose: true });
  if (!columns.some((c) => c.field === 'name')) {
    const tags = columns.findIndex((c, i) => c.field === 'other' && NUMBERED.test(plainText(c.title)) && rows.some((r) => !isBlank(r[i])) && rows.every((r) => isBlank(r[i]) || isTotal(r[i]) || /^[a-z]{1,4}[-.]?\d+/i.test(plainText(r[i]))));
    if (tags >= 0) Object.assign(columns[tags], { field: 'name', loose: true });
  }
  // "Nº" over 12, 6 and 1 is a number of things, or nobody knows.
  columns.forEach((c, i) => {
    if (c.field !== 'other' || !NUMBERED.test(plainText(c.title)) || columns.some((x) => x.field === 'count')) return;
    const n = rows.map((r) => plainText(r[i])).filter((x) => /^\d+$/.test(x)).map(Number);
    if (n.length > 1 && n.length === rows.filter((r) => !isBlank(r[i])).length && !n.every((x, k) => !k || x > n[k - 1] || x === 1)) Object.assign(c, { field: 'unknown', sure: false, why: 'header' });
  });
  // A number of a thing is what it is called where nothing else is.
  columns.forEach((c, i) => {
    if (c.field === 'name' && heads[i]?.weak && columns.some((x, k) => k !== i && x.field === 'name' && !(heads[k]?.weak && k > i))) c.field = 'other';
  });
  // "原有功率" and "新增功率": neither is it more than the other.
  for (const f of POWERS) {
    const same = columns.filter((c) => c.field === f);
    if (same.length > 1 && same.every((c) => c.loose)) for (const c of same) Object.assign(c, { field: 'unknown', sure: false, why: 'header' });
  }
  // The first of two that say they are the same.
  const taken = new Set<PasteField>();
  for (const c of columns) {
    if (c.field === 'other' || c.field === 'unknown') continue;
    if (taken.has(c.field)) Object.assign(c, { field: 'unknown', sure: false, why: 'header' });
    else taken.add(c.field);
  }
  // "回路" over 1, 2, 3 is a serial number, not what the drawing calls them. An
  // American panel numbers its circuits so.
  columns.forEach((c, i) => {
    if (c.field === 'name' && !ansi && rows.every((r) => /^\d*$/.test(plainText(r[i])) || isTotal(r[i]))) c.field = 'other';
  });
  const indent = rows.map((r) => lead.get(r) ?? 0);
  const table: PasteTable = { columns, rows, above, header: at >= 0, ...(own ? { own: true as const } : {}), ...(indent.some(Boolean) ? { indent } : {}) };
  if (!own) {
    columns.forEach((c, i) => {
      if (c.field === 'power' && !c.unit && unitUnclear(table, i, locale)) Object.assign(c, { field: 'unknown', sure: false, why: 'unit' });
      if (c.field === 'phase') Object.assign(c, numbersOfPhases(rows.map((r) => plainText(r[i])).filter((x) => /^\d$/.test(x))));
    });
  }
  // 1, 2, 3, 4 down a column nobody named: that counts the rows.
  columns.forEach((c, i) => {
    if (c.loose && !['other', 'name', 'unknown', 'phase'].includes(c.field) && rows.length > 2 && rows.every((r, k) => plainText(r[i]) === String(k + 1))) Object.assign(c, { field: 'other' });
  });
  return table;
}

const NUMBERED = /^(?:no|nr|n|nº|n°|№|num|序号|序號|编号|#)\.?$/iu;
const TICK = /^(?:√|✓|✔|☑|●|x|×|v|y|yes|是|1)$/iu;
/** A, B and C side by side, with a tick or a current under them. */
function onLines(columns: PasteColumn[], rows: string[][]): void {
  const parts = columns.map((c) => /^(?:(?:ph(?:ase)?\s*)?([abc])(?:\s*(?:相|phase))?|l\s*([123])|([rst])(?:\s*相)?|([uvw])(?:\s*相)?)\s*([(（[]\s*a\s*[)）\]])?$/iu.exec(plainText(c.title)));
  for (let i = 0; i + 2 < columns.length; i++) {
    const three = parts.slice(i, i + 3);
    const letters = three.map((m) => (m ? (m[1] ?? m[2] ?? m[3] ?? m[4]).toLowerCase() : '')).join('');
    if (!['abc', '123', 'rst', 'uvw'].includes(letters)) continue;
    const cells = three.flatMap((m, k) => rows.flatMap((r) => (isBlank(r[i + k]) ? [] : [{ c: r[i + k], amps: !!m![5] }])));
    if (!cells.length || !cells.every((x) => TICK.test(plainText(x.c)) || (x.amps && isNumber(x.c)))) continue;
    three.forEach((m, k) => {
      const c = columns[i + k];
      delete c.why;
      Object.assign(c, { field: (['onA', 'onB', 'onC'] as const)[k], sure: true, ...(m![5] ? { loose: true } : {}) });
    });
  }
}

/** Of a type, a number of cores and a cross-section, the last is the cable. */
function aboutTheCable(columns: PasteColumn[], rows: string[][]): void {
  const all = columns.flatMap((c, i) => (c.field === 'cable' ? [{ c, sized: rows.some((r) => readCable(r[i] ?? '')) }] : []));
  if (!all.some((x) => x.sized)) return;
  for (const x of all) if (!x.sized && !columns.some((c) => c.field === 'cableType')) x.c.field = 'cableType';
}

/** Lines or a number of phases: only with 1, 2 and 3 it is plain. */
function numbersOfPhases(numbers: string[]): Partial<PasteColumn> {
  if (!numbers.length) return {};
  if (new Set(numbers).size === 3 && numbers.every((x) => /[123]/.test(x))) return { field: 'phaseLine' };
  return { field: 'unknown', sure: false, why: 'phase' };
}

/** Of a type, a frame and a setting, the setting is what the breaker is. */
function aboutTheBreaker(columns: PasteColumn[], heads: (Heading | null)[], rows: string[][], locale: Locale): void {
  const all = columns.flatMap((c, i) => (c.field === 'breaker' ? [{ c, i, is: heads[i]?.breaker }] : []));
  if (!all.length) {
    // "Rating (A)" beside the curve of a breaker.
    const amps = columns.flatMap((c, i) => (c.field === 'unknown' && (heads[i]?.unit === 'A' || heads[i]?.amps) ? [c] : []));
    if (amps.length === 1 && columns.some((c) => c.field === 'curve' || c.field === 'poles')) {
      delete amps[0].why;
      Object.assign(amps[0], { field: 'breaker', sure: true, loose: true });
    }
    return;
  }
  const reads = ({ i }: { i: number }) => rows.some((r) => !isBlank(r[i]) && readBreaker(r[i], locale));
  const first = (is: Heading['breaker']) => all.find((x) => x.is === is && reads(x));
  // Two that do not say which of them it is are asked about.
  const best = first('down') ?? first('set') ?? first(undefined) ?? first('type');
  // "In" beside "Ir": the frame, or the current of the load.
  if (best?.is === 'set') {
    columns.forEach((c, i) => {
      if (c.field !== 'unknown' || !heads[i]?.amps) return;
      delete c.why;
      Object.assign(c, { field: 'other', sure: true });
    });
  }
  for (const x of all) {
    if (x === best) continue;
    if ((x.is === 'frame' || x.is === 'up') && !best) Object.assign(x.c, { field: 'unknown', sure: false, why: 'header' });
    else if (best && (x.is || best.is === 'set' || best.is === 'down')) x.c.field = 'other';
  }
}

/** The rated power is what goes on the drawing. With nothing but the one after
 *  a calculation, it is asked. */
function installed(columns: PasteColumn[], heads: (Heading | null)[], rows: string[][]): void {
  // Horsepower and kilowatts of the same motors.
  const kw = columns.findIndex((c) => c.field === 'power' || c.field === 'powerW');
  columns.forEach((c, i) => {
    if (c.field === 'hp' && kw >= 0 && rows.every((r) => isBlank(r[i]) || !isBlank(r[kw]))) c.field = 'other';
  });
  const powers = columns.flatMap((c, i) => (POWERS.includes(c.field) ? [{ c, calc: heads[i]?.calc }] : []));
  const rated = powers.some((x) => !x.calc);
  for (const { c, calc } of powers) {
    if (calc && rated) c.field = 'other';
    else if (calc) Object.assign(c, { field: 'unknown', sure: false, why: 'calc' });
    // What is given in kilowatts as well.
    else if ((c.field === 'powerVA' || c.field === 'powerKVA') && powers.some((x) => !x.calc && !['powerVA', 'powerKVA'].includes(x.c.field))) c.field = 'other';
  }
}
const POWERS: readonly PasteField[] = ['power', 'powerW', 'hp', 'powerVA', 'powerKVA', 'powerMixed'];

/** The most one circuit of a kind takes, in kW: above it is a mistake, mostly
 *  of the unit. */
const MOST: Record<string, number> = { luminaire: 25, 'socket-outlet': 25, heater: 250, 'ev-charger': 500, 'async-motor': 1000 };
const tooBig = (kw: number, kind: string | undefined) => kw > (MOST[kind ?? ''] ?? 2000);
/** The most that is usual: above it one looks twice. */
/** What goes on one phase where nothing else says so. */
const ONE_PHASE_KW = 4.6;
/** More than that is hardly on one phase. */
const ONE_PHASE_MOST = 25;
const USUAL: Record<string, number> = { luminaire: 6, 'socket-outlet': 8, 'ev-charger': 400 };
const SMALL = /排气扇|排風扇|排风扇|换气扇|換気扇|吊扇|风扇|灯箱|燈箱|招牌|标识|標識|广告|exhaust fan|extract(?:or)? fan|ceiling fan|bathroom fan|(?<!\p{L})(?:sign(?:age|s)?|abluftventilator|badlüfter|leuchtreklame|letrero|extractor|enseigne|vmc|exaustor|letreiro|вывеск\p{L}*|вытяжной вентилятор)(?!\p{L})/iu;
const unusual = (kw: number, kind: string | undefined, name: string | undefined) => kw > (name && SMALL.test(name) ? 3 : (USUAL[kind ?? ''] ?? MOST[kind ?? ''] ?? 2000));

/** Whether the breaker of a row is one for such a load. */
function fitsBreaker(kw: number, cell: string | undefined, supply: BoardSupply, locale: Locale, phases?: 1): boolean {
  const amps = isBlank(cell ?? '') ? undefined : readBreaker(cell!, locale)?.amps;
  if (!amps) return false;
  const kv = supply.kv ?? 0.4;
  const load = kw / (phases === 1 ? (kv > 0.3 ? kv / Math.sqrt(3) : kv) : Math.sqrt(3) * kv);
  return amps >= load * 0.9 && amps <= load * 4;
}

/**
 * One phase or three for a load on a three-phase board where nobody wrote it:
 * both are worked out, and what cannot be is left. `say`: another reading was
 * possible, or it is a motor; the row then says what was taken. Undefined:
 * nothing speaks for either, and the usual is taken as for any new circuit;
 * 'usual': a motor, for which that is three phases.
 */
function phasesUnsaid(x: { kw?: number; kind?: string; size: string; cores: number; amps?: number }, kv: number): { phases: 1 | 3; by: 'cable' | 'breaker'; say: boolean } | 'usual' | undefined {
  const motor = !!x.kind?.includes('motor');
  const lamp = x.kind === 'luminaire' || x.kind === 'socket-outlet';
  const kw = x.kw ?? 0;
  // No motor of that size is made for one phase.
  const say = (other: boolean) => (motor ? kw <= ONE_PHASE_MOST : other);
  // One of the three is the earth: two are left.
  if (/^(?:\d+×\()?(?:3G|2×[\d.]+\+P?E)/.test(x.size)) return { phases: 1, by: 'cable', say: say(false) };
  if (x.cores === 1 || x.cores === 2) return x.cores === 2 ? { phases: 1, by: 'cable', say: say(false) } : undefined;
  // Five cores, or four of which one is the neutral. A lamp switched in two
  // parts has four as well.
  if (x.cores >= 5 || (x.cores === 4 && (/[+/]/.test(x.size) || !lamp))) return { phases: 3, by: 'cable', say: say(kw <= ONE_PHASE_KW) };
  // "3×2.5": with the neutral and the earth, or three lines.
  const thin = x.cores === 3 && kw <= 14 && !(Number(/(\d+(?:\.\d+)?)\)*$/.exec(x.size)?.[1]) > 10);
  if (x.cores === 3 && lamp && thin) return kw > ONE_PHASE_KW ? { phases: 1, by: 'cable', say: false } : undefined;
  const carries = (amps: number) => x.amps === undefined || x.amps >= amps * 0.9;
  const [single, three] = [carries(kw / (kv / Math.sqrt(3))), carries(kw / (Math.sqrt(3) * kv))];
  const small = kw <= (lamp || x.kind === 'ev-charger' ? 7.4 : ONE_PHASE_KW);
  // A motor by its power alone, or with a breaker that says no more.
  if (motor && x.cores !== 3) return kw <= ONE_PHASE_MOST ? 'usual' : undefined;
  if (x.kw !== undefined && !single && three) return small || x.cores === 3 ? { phases: 3, by: 'breaker', say: say(true) } : undefined;
  if (x.cores === 3) {
    if (motor) return x.kw === undefined ? undefined : small ? { phases: 1, by: 'cable', say: true } : { phases: 3, by: 'breaker', say: say(true) };
    return kw > ONE_PHASE_KW && thin ? { phases: 1, by: 'cable', say: true } : undefined;
  }
  // The usual, but the breaker is one for the other as well.
  return x.amps !== undefined && x.kw !== undefined && !small && kw <= 14 && single ? { phases: 3, by: 'breaker', say: true } : undefined;
}

/** Whether bare numbers under "Power" could be watts. */
function unitUnclear(table: PasteTable, i: number, locale: Locale): boolean {
  const numbers = readNumbers(table.rows.map((r) => r[i]), {});
  const name = table.columns.findIndex((c) => c.field === 'load');
  const bare = table.rows.flatMap((r) => {
    if (isBlank(r[i]) || !isNumber(r[i]) || isTotal(r[Math.max(0, name)])) return [];
    const p = readPower(clear(numbers, r[i]) ?? '', 'en');
    return p && !isUnclear(p) ? [{ kw: p.kw, name: name < 0 ? undefined : r[name], kind: name < 0 ? undefined : readLoadText(r[name], locale).kind }] : [];
  });
  if (!bare.length) return false;
  // A few between others that say "W": each is asked for itself.
  if (bare.length <= 3 && unitsIn(table.rows, i).has('W')) return false;
  const [min, max] = [Math.min(...bare.map((b) => b.kw)), Math.max(...bare.map((b) => b.kw))];
  return min >= 100 || max / min >= 500 || bare.some((b) => unusual(b.kw, b.kind, b.name));
}
const clear = (n: Numbers, text: string): string | undefined => {
  const v = n.plain(text);
  return typeof v === 'string' ? v : undefined;
};

/** A list that runs to the right: its headers are the first column. */
function upright(grid: string[][], ansi: boolean): string[][] {
  if (grid.length < 2 || headerRow(grid, ansi) >= 0) return grid;
  const heads = grid.map((r) => r[0]);
  const known = heads.filter((h) => h && readHeader(h, ansi)?.sure).length;
  if (known < 2 || known < heads.filter(Boolean).length) return grid;
  return grid[0].map((_, i) => grid.map((r) => r[i]));
}

/** The two halves of a panel schedule, odd circuits left and even ones right,
 *  under each other: row by row, as they are counted. */
function oneSided(grid: string[][], ansi: boolean): string[][] {
  const at = headerRow(grid, ansi);
  if (at < 0) return grid;
  const fields = grid[at].map((t) => (t ? readHeader(t, ansi)?.field : undefined)).map((f): PasteField | undefined => (f === 'board' ? 'other' : f));
  const loads = fields.flatMap((f, i) => (f === 'load' ? [i] : []));
  // The load on each line in the middle is that of two circuits.
  if (loads.length !== 2 || fields.filter((f) => f === 'powerA').length === 1) return grid;
  for (let cut = loads[0] + 1; cut <= loads[1]; cut++) {
    const [left, right] = [fields.slice(0, cut), fields.slice(cut)];
    const known = (f: (PasteField | undefined)[]) => f.filter((x) => x && x !== 'other' && x !== 'unknown');
    const [a, b] = [known(left), known(right)];
    if (a.length < 2 || new Set(a).size < a.length || [...a].sort().join() !== [...b].sort().join()) continue;
    // Columns only one half has stay with it: the lines in the middle.
    const from = left.map((f, i) => {
      const k = right.findIndex((g, j) => (f ? g === f && grid[at][cut + j].toLowerCase() === grid[at][i].toLowerCase() : false));
      return k >= 0 ? cut + k : cut + right.indexOf(f && f !== 'other' && f !== 'unknown' ? f : ('none' as PasteField));
    });
    const other = (r: string[]) => from.map((k) => (k >= cut ? r[k] : ''));
    return [...grid.slice(0, at).map((r) => r.slice(0, cut)), grid[at].slice(0, cut), ...grid.slice(at + 1).flatMap((r) => [r.slice(0, cut), other(r)])];
  }
  return grid;
}

/** A header over two lines, "Power" over "installed" and "calculated": the
 *  titles of both together. Null when the next line is a circuit. */
function secondHeader(titles: string[], rows: string[][], ansi: boolean): string[] | null {
  const under = rows[0];
  if (!under || !titles.some((t, i) => !t && under[i]) || under.some((c) => c && (isNumber(c) || /^[a-z]{0,3}\d+$/i.test(c)))) return null;
  const parts = under.flatMap((c, i) => {
    if (!c) return [];
    let k = i;
    while (k > 0 && !titles[k]) k--;
    const over = titles[k];
    // As one word, "电缆" and "型号", or in the other order, "安装" and "功率(kW)".
    const all = [`${over}${c}`, `${c}${over}`, `${over} ${c}`, `${c} ${over}`];
    return [{ i, title: all.find((x) => readHeader(x, ansi)?.calc) ?? all.find((x) => readHeader(x, ansi)?.sure && !readHeader(x, ansi)?.loose) ?? all.find((x) => readHeader(x, ansi)?.sure), plain: over && over !== c ? `${over} ${c}` : c, known: !!readHeader(c, ansi) || !!unitOfText(c) || SUB.test(c) }];
  });
  if (parts.length < 2 || !parts.every((p) => p.known)) return null;
  const out = [...titles];
  for (const p of parts) out[p.i] = p.title ?? p.plain;
  return out;
}
const SUB = /^(?:安装|计算|设备|额定|整定|型号|规格|截面|installed|calculated|calc\.?|rated|design|type|size|setting|connected|demand|instal\.?|berechnet|installiert|instalada|calculada|installée|calculée|расч[её]тн\p{L}*|установленн\p{L}*)$/iu;

function headerRow(grid: string[][], ansi: boolean): number {
  let [best, most] = [-1, 0];
  grid.slice(0, 6).forEach((r, i) => {
    const cells = r.filter(Boolean);
    if (!cells.length || cells.some((c) => isNumber(c))) return;
    const known = cells.filter((c) => c.length < 40 && readHeader(c, ansi)).length;
    // A title over the list, "Lighting board", is one cell.
    if (known > most && (known >= 2 || (cells.length <= 2 && known === cells.length && grid.length > i + 1 && exact(cells[0], ansi)))) [best, most] = [i, known];
  });
  return best;
}
/** Nothing but a header: not a load that is called "Light switch". */
const exact = (cell: string, ansi: boolean) => readHeader(cell, ansi)?.sure === true && plainText(cell).split(' ').length <= 3 && !/\d/.test(cell);

function byCells(cells: readonly string[], locale: Locale): PasteField {
  if (!cells.length) return 'other';
  const all = (is: (c: string) => unknown) => cells.every((c) => is(c));
  if (all(isNumber)) return 'unknown';
  if (all((c) => isNumber(c) || readPower(c, locale))) return 'power';
  if (all((c) => isNumber(c) || readLength(c, locale) !== null) && cells.some((c) => !isNumber(c))) return 'length';
  // B, C and D are how a breaker trips, before they are lines.
  if (all((c) => readPhase(c, locale) || twoLines(c)) && cells.some((c) => !readCurve(c))) return 'phase';
  if (all((c) => /^\d+(?:[.,]\d+)?\s*m[aа]\b/i.test(plainText(c)) && readRcd(c, locale))) return 'rcd';
  if (all((c) => /^(?:220|230|240|380|400|415|690|0[.,]\d+|120|208|277|480|600)(?:\s*\/\s*\d+)?\s*k?v$/i.test(plainText(c)))) return 'volts';
  if (all((c) => /[x×*g#²]|mm|awg/i.test(plainText(c)) && readCable(c))) return 'cable';
  if (all((c) => readBreaker(c, locale))) return 'breaker';
  return 'unknown';
}

const isTag = (s: string) => /^[A-Z]{0,4}[-.]?\d+(?:[-./]\d+)*$/i.test(plainText(s));

/** Without a header: tags like "WL3" are the circuits, the first other words
 *  the loads. */
function nameTexts(columns: PasteColumn[], rows: string[][]): void {
  const texts = columns.flatMap((c, i) => {
    const cells = rows.map((r) => r[i]).filter(Boolean);
    return c.field === 'unknown' && cells.length && !cells.some(isNumber) ? [{ c, cells }] : [];
  });
  const tags = texts.find((x) => x.cells.every(isTag));
  if (tags && texts.length > 1) Object.assign(tags.c, { field: 'name', sure: true });
  const words = texts.find((x) => x !== tags || texts.length === 1);
  if (words) Object.assign(words.c, { field: 'load', sure: true });
  // 1, 2, 3 … in front.
  const first = columns[0];
  if (first?.field === 'unknown' && rows.length > 1 && rows.every((r, i) => Number(plainText(r[0])) === i + 1)) Object.assign(first, { field: 'other', sure: true });
}

/** Why a cell is asked about. */
export type CellDoubt =
  /** Nobody can read it. */
  | 'unread'
  /** "1,500": `either`. */
  | 'two'
  /** Far too much, or nothing, for such a load. */
  | 'size'
  /** In watts under a header of kilowatts. */
  | 'unit'
  /** It contradicts another cell of its row. */
  | 'against'
  /** Two of the three lines. */
  | 'lines'
  /** No rating, size or length one meets: only shown. */
  | 'odd'
  /** The diameter of a solid wire, not its cross-section: `either`. */
  | 'round'
  /** Between two lines, or on all three. */
  | 'poles'
  /** A number alone where others have W and kW behind them: `either`. */
  | 'mixed'
  /** Too much for one phase. */
  | 'single'
  /** Far above all the others. */
  | 'far'
  /** It stands over others, and is not their sum: `kw`. */
  | 'parts'
  /** Only some of its text is used: `either`, what is and what is not. */
  | 'part'
  /** Its cores say how many phases there are: `kw` of them. */
  | 'cores'
  /** Nobody wrote the phases: taken for three, for one. */
  | 'three'
  | 'one'
  /** It says no word of being a breaker as well: `either` is what was taken. */
  | 'rcbo';

export interface Doubt {
  col: number;
  why: CellDoubt;
  either?: readonly [string, string];
  /** What it would come to, where that is doubted. Of `cores`: how many. */
  kw?: number;
  /** It is taken as it is: only shown. */
  used?: true;
  /** To be decided before anything is pasted. */
  must?: true;
}

export interface PastedRow {
  /** Index in the rows of the table. */
  at: number;
  circuit: CircuitRow;
  /** A motor without its phases: three are taken, as for any new one. */
  asThree?: true;
  /** What the circuit is called. */
  tag?: string;
  /** "WP1~WP3": what each of them is. */
  tags?: readonly string[];
  /** The board or busbar it is on, by the list. */
  board?: string;
  rcd?: RcdText;
  /** It has none, by the list. */
  noRcd?: true;
  demand?: number;
  /** How many of it. */
  count: number;
  /** Cells to be asked about, by column. */
  doubts: Doubt[];
  /** Those nothing is taken from. */
  unread: number[];
  /** What a cell nobody read was about: it stays open, and is not worked out. */
  open: ('breaker' | 'cable' | 'phase' | 'rcd')[];
  /** Of the breaker and the cable, what the list has as automatic. */
  auto: ('breaker' | 'cable')[];
  /** The power was apparent power. */
  va?: true;
  /** Words in a cell that was read: the type of a breaker, the conduit. */
  left: string[];
  /** `total`: the sum at the end. `heading`: a line over a part of the list.
   *  `section`: a line over others, whose power is theirs. `empty`: a number
   *  and nothing behind it. `below`: what is worked out under the total. `nameless`: a circuit nobody named. */
  is: 'circuit' | 'total' | 'below' | 'heading' | 'section' | 'empty' | 'nameless';
  /** What the rows under it come to, in kW. */
  parts?: number;
  /** The power of all of them, where the list has it as well. */
  allKw?: number;
  /** The power of a total, in kW or kVA. */
  sum?: { value: number; va: boolean };
}

/** The whole of a cell: "Summer kitchen" and "总配电箱" are loads. */
const TOTAL =
  /^(?:connected load|total connected load|connected|合计|总计|小计|共计|计|合計|小計|総計|計|總計|总和|(?:sub ?-?|grand )?totals?|sum|summe|gesamt(?:summe)?|zwischensumme|sous-total|suma|soma|subtotal|итого|всего|сумма|جمع|مجموع|المجموع|الإجمالي|إجمالي|סה"?כ|סך הכל)(?: ?(?:功率|负荷|容量|电流|設備容量|load|power|connected|installed|demand|kw|kva|va|w|a|amps|watts|general|général|generale?|puissance|potencia|potência|leistung|мощность|по щиту|\(?(?:kw|kva|w|квт)\)?))*[ :：.]*$/iu;
/** "总功率：8kW" */
const WITH_VALUE = /\s*[:：=]\s*[\d.,]+\s*(?:k?w|k?va|квт|千瓦|瓦)$/iu;
export const isTotal = (cell: string | undefined): boolean => !!cell && (TOTAL.test(plainText(cell)) || (WITH_VALUE.test(plainText(cell)) && /^(?:总|總|合计|合計|total|summe|gesamt|итого|suma|сумма)/iu.test(plainText(cell))));
const SUBTOTAL = /小计|小計|sub ?-?total|zwischensumme|sous-total|subtotal/iu;
/** A figure of the whole board, and no load. */
const DERIVED = /^(?:(?:maximum |max\.? )?demand(?: load| power| factor| current| va| kva| kw)?|(?:计算|計算|进线|進線|总|總)(?:电流|電流|负荷|負荷|功率|容量)|(?:同时|同時|需要|需用|功率)(?:系数|係數|因数)|puissance (?:foisonnée|appelée|totale)|gleichzeitigkeits\p{L}*|(?:calculated|design|total|diversified) (?:current|load|demand)|diversity(?: factor)?|power factor|spare capacity|potencia (?:simultánea|de cálculo)|расч[её]тн\p{L}* (?:ток|мощность)|коэффициент спроса)\s*[:：=]?\s*[\d.,%]*\s*(?:k?w|k?va|a|%)?$/iu;

/** Real power for apparent power, as the drawing takes it for the current. */
const cosphiFor = (kind: string | undefined) => (kind === 'heater' || kind === 'ev-charger' ? 1 : 0.9);
const FINE: ReadonlySet<PasteField> = new Set<PasteField>(['powerW', 'powerVA', 'powerAllW']);
const inWatts = (c: PasteColumn) => FINE.has(c.field) || (/^power[ABC]$/.test(c.field) && (c.unit === 'VA' || c.unit === 'W'));

/** What the rows say, for the columns as they are now taken. */
export function readRows(table: PasteTable, supply: BoardSupply, names: readonly string[], locale: Locale, ansi = false): PastedRow[] {
  const { columns, rows, own } = table;
  const col = (field: PasteField) => columns.findIndex((c) => c.field === field);
  const full = (r: string[]) => r.filter((c) => !isBlank(c)).length;
  const usual = Math.max(0, ...rows.map(full));
  const numbers = new Map<number, Numbers>();
  const numbersIn = (i: number) => {
    let n = numbers.get(i);
    if (!n) numbers.set(i, (n = readNumbers(rows.map((r) => r[i]), { fine: inWatts(columns[i]), three: own ? 'decimal' : columns[i].three })));
    return n;
  };
  const [nameCol, loadCol, boardCol] = [col('name'), col('load'), col('board')];
  // Written once for the rows under it: merged cells.
  let board: string | undefined;
  const ok = new Set(table.ok);
  const mixed = columns.map((c, i) => (c.field === 'power' && !c.unit && !c.picked && !own && unitsIn(rows, i).has('W')));
  /** "2.2" beside "500 W" is no load of two watts; beside "7 W" it may be. */
  const wattsIn = (r: string[], i: number): number[] => {
    const p = /\d\s*(?:w|瓦|вт)$/iu.test(plainText(r[i])) ? readPower(r[i], locale) : null;
    return p && !isUnclear(p) ? [p.kw * 1000] : [];
  };
  const leastWatts = columns.map((_, i) => (mixed[i] ? Math.min(...rows.flatMap((r) => wattsIn(r, i))) : 0));
  /** The power in a line of sums, as the columns have it. */
  const sumIn = (r: string[]): PastedRow['sum'] => {
    const has = (['powerAll', 'powerAllW', ...POWERS] as const).map((f) => col(f)).filter((i) => i >= 0);
    const i = has.find((k) => !isBlank(r[k]));
    const of = (k: number, text = r[k], c = columns[k]): PastedRow['sum'] => {
      const v = numbersIn(k).plain(text);
      const m = typeof v === 'string' ? /^([\d.]+)\s*(k?)(va|w|ква|ва|квт|вт|千瓦|瓦)?$/iu.exec(v) : null;
      if (!m || !(Number(m[1]) > 0)) return undefined;
      if (m[3]) return { value: Number(m[1]) / (m[2] || /^к|千/iu.test(m[3]) ? 1 : 1000), va: /va|ва/iu.test(m[3]) };
      if (c.field === 'hp' || c.field === 'powerMixed') return undefined;
      return { value: Number(m[1]) / (inWatts(c) ? 1000 : 1), va: c.field === 'powerVA' || c.field === 'powerKVA' || c.unit === 'VA' || c.unit === 'kVA' };
    };
    if (i !== undefined) return of(i);
    const lines = (['powerA', 'powerB', 'powerC'] as const).flatMap((f) => (col(f) >= 0 && !isBlank(r[col(f)]) ? (of(col(f)) ?? []) : []));
    if (lines.length) return { value: lines.reduce((a, x) => a + x.value, 0), va: lines[0].va };
    const inText = r.map((c) => /[:：=]\s*([\d.,]+\s*(?:k?w|k?va|千瓦|瓦|квт))$/iu.exec(plainText(c))?.[1]).find(Boolean);
    if (inText && has.length) return of(has[0], inText);
    // "CONNECTED LOAD 8600", wherever it stands.
    const figures = r.filter((c) => !isBlank(c) && /^[\d.,\s]+(?:k?va|k?w)?$/iu.test(plainText(c)));
    return figures.length === 1 && has.length ? of(has[0], figures[0]) : undefined;
  };
  const read = rows.map((r, at): PastedRow => {
    const doubts: Doubt[] = [];
    const out: PastedRow = { at, circuit: {}, count: 1, doubts, unread: [], open: [], auto: [], left: [], is: 'circuit' };
    const { circuit } = out;
    const first = r.findIndex((c) => !isBlank(c));
    if ([nameCol, loadCol, first < Math.max(loadCol, 1) ? first : -1].some((i) => isTotal(r[i]))) {
      const sum = sumIn(r);
      return { ...out, is: 'total', ...(sum ? { sum } : {}) };
    }
    if (boardCol >= 0 && !isBlank(r[boardCol])) board = plainText(r[boardCol]);
    if (board) out.board = board;
    const doubt = (i: number, why: CellDoubt, more: Partial<Doubt> = {}) => {
      if (i >= 0 && !doubts.some((d) => d.col === i) && !(more.must && ok.has(`${at}.${i}`))) doubts.push({ col: i, why, ...more });
    };
    /** It is taken, and one looks twice. */
    const odd = (i: number) => !own && doubt(i, 'odd', { must: true });
    /** The cell of a field, read; undefined when it is empty or not there. */
    const cell = <T>(field: PasteField, read: (text: string) => T | Unclear | null): T | undefined => {
      const i = col(field);
      if (i < 0 || isBlank(r[i])) return undefined;
      const v = read(r[i]);
      if (isUnclear(v)) doubt(i, 'two', { either: v.ambiguous });
      else if (v !== null) return v as T;
      else doubt(i, 'unread');
      return undefined;
    };
    /** With the numbers as they are written in this column. */
    const measured = <T>(field: PasteField, read: (text: string) => T | Unclear | null) =>
      cell(field, (s) => {
        const v = numbersIn(col(field)).plain(s);
        return typeof v === 'string' ? read(v) : v;
      });
    const count = cell('count', (s) => {
      const n = readNumber(plainText(s).replace(/\s*(?:台|个|個|套|只|盏|组|шт\.?|pcs|nos?|x|×)$/iu, ''), locale);
      return n && 'value' in n && Number.isInteger(n.value) && n.value > 0 && n.value <= 200 ? n.value : null;
    });
    if (count) out.count = count;

    const said = cell('load', (s) => s);
    // Without a column for it the power may stand behind the name.
    const inName = said !== undefined ? readLoadText(said, locale) : undefined;
    const noPower = [...POWERS, 'powerAll' as const, 'powerAllW' as const].every((f) => col(f) < 0) && !columns.some((c) => c.why === 'unit' || c.why === 'calc');
    let name = said;
    if (inName && noPower && (inName.kw !== undefined || columns.length === 1)) {
      if (inName.kw !== undefined) circuit.kw = inName.kw;
      if (inName.hp !== undefined) circuit.hp = inName.hp;
      if (inName.metres !== undefined && col('length') < 0) circuit.metres = inName.metres;
      if (inName.phases && col('phase') < 0) circuit.phases = inName.phases;
      if (inName.phase && col('phase') < 0) circuit.phase = inName.phase;
      if (inName.breaker && col('breaker') < 0) Object.assign(circuit, { breaker: inName.breaker, ...(inName.tripCurve ? { tripCurve: inName.tripCurve } : {}) });
      if (inName.size && col('cable') < 0) circuit.size = inName.size;
      name = inName.name;
      if (inName.notUnderstood.length) doubt(loadCol, 'unread');
    }
    if (name) circuit.name = name;
    const tag = cell('name', (s) => s);
    if (tag) out.tag = tag;
    const range = tag ? rangeOf(tag, count) : undefined;
    if (range) {
      out.tags = range;
      out.count = range.length;
    }
    const kind = name ? readLoadText(name, locale).kind : undefined;

    let apparent = false;
    const kva = (field: PasteField, unit: 1 | 1000) =>
      measured(field, (s) => {
        const m = /^(.+?)\s*(k?va)$/i.exec(plainText(s));
        const n = readNumber(m ? m[1] : s, 'en');
        if (!n || 'ambiguous' in n) return readPower(s, 'en');
        apparent = true;
        return n.value > 0 ? { kw: Number(((n.value / (m ? (/^k/i.test(m[2]) ? 1 : 1000) : unit)) * cosphiFor(kind)).toPrecision(4)) } : null;
      });
    const real = (field: PasteField, unit?: 'W' | 'hp') =>
      measured(field, (s) => {
        const p = readPower(s, 'en', unit);
        const m = p === null && /^([\d.]+)\s*(k?)va$/i.exec(plainText(s));
        if (!m) return p;
        apparent = true;
        return { kw: Number(((Number(m[1]) / (m[2] ? 1 : 1000)) * cosphiFor(kind)).toPrecision(4)) };
      });
    let from: PasteField | undefined;
    const power = (() => {
      for (const [f, read] of [
        ['power', () => real('power')], ['powerW', () => real('powerW', 'W')], ['hp', () => real('hp', 'hp')],
        ['powerMixed', () => measured('powerMixed', (s) => {
          const n = Number(s);
          return readPower(s, 'en', isNumber(s) && (n >= 100 || unusual(n, kind, name)) ? 'W' : 'kW');
        })],
        ['powerKVA', () => kva('powerKVA', 1)], ['powerVA', () => kva('powerVA', 1000)],
      ] as const) {
        const p = read();
        if (p) {
          from = f;
          return p;
        }
      }
      return undefined;
    })();
    // One, two or three lines have a load: that is how many it is on.
    const lines = power ? [] : (['powerA', 'powerB', 'powerC'] as const).flatMap((f, line) => {
      const unit = columns[col(f)]?.unit;
      const p = unit === 'kVA' ? kva(f, 1) : unit === 'VA' ? kva(f, 1000) : real(f, unit === 'W' ? 'W' : undefined);
      return p ? [{ kw: p.kw, line, col: col(f) }] : [];
    });
    const p3 = columns[col('power3')]?.unit;
    const three = power || lines.length ? undefined : p3 === 'kVA' ? kva('power3', 1) : p3 === 'VA' ? kva('power3', 1000) : real('power3', p3 === 'W' ? 'W' : undefined);
    const all = measured('powerAll', (s) => readPower(s, 'en')) ?? measured('powerAllW', (s) => readPower(s, 'en', 'W'));
    if (all) out.allKw = all.kw;
    if (power && from) {
      const i = col(from);
      const c = columns[i];
      /** It has the breaker for it. */
      const fits = fitsBreaker(power.kw, r[col('breaker')], supply, locale);
      const odd = !fits && !c.picked && !own && (tooBig(power.kw, kind) || power.kw < 0.002) && !ok.has(`${at}.${i}`);
      // "350" between "7W" and "15kW"
      if (mixed[i] && isNumber(r[i]) && !(power.kw < 10 && leastWatts[i] >= 100)) doubt(i, 'mixed', { either: [`${plainText(r[i])} W`, `${plainText(r[i])} kW`], must: true });
      else if (odd) doubt(i, 'size', { kw: power.kw, must: true });
      else {
        Object.assign(circuit, { kw: power.kw, ...('hp' in power && power.hp !== undefined ? { hp: power.hp } : {}) });
        if (apparent) out.va = true;
        if (!own && !c.picked && !fits && !ok.has(`${at}.${i}`) && unusual(power.kw, kind, name)) doubt(i, 'size', { kw: power.kw, used: true });
        // "300 W" under "kW": it may well be right, but then its neighbours?
        if (!c.picked && from === 'power' && c.unit === 'kW' && /(?<![kк])(?:w|вт|瓦)$/iu.test(plainText(r[i]))) doubt(i, 'unit', { used: true });
      }
    } else if (three) {
      circuit.kw = three.kw;
      if (apparent) out.va = true;
    } else if (lines.length) {
      circuit.kw = Number(lines.reduce((sum, x) => sum + x.kw, 0).toPrecision(4));
      if (apparent) out.va = true;
    } else if (all) circuit.kw = Number((all.kw / out.count).toPrecision(6));
    const metres = measured('length', (s) => readLength(s, 'en')) ?? measured('feet', (s) => readLength(s, 'en', 'ft'));
    if (metres !== undefined) circuit.metres = metres;
    if (metres !== undefined && (metres > 2000 || metres < 0.5)) odd(col('length') >= 0 ? col('length') : col('feet'));

    // How many phases there are may be said four times over.
    const said4: { col: number; phases: 1 | 3; poles?: number }[] = [];
    if (three) said4.push({ col: col('power3'), phases: 3 });
    if (lines.length) said4.push({ col: lines[0].col, phases: lines.length === 3 ? 3 : 1, ...(lines.length === 2 ? { poles: 2 } : {}) });
    const between = ansi && /^(?:a\W*b|b\W*c|a\W*c|c\W*a|l1\W*l2|l2\W*l3|l1\W*l3|l3\W*l1)$/i;
    const phase =
      cell('phase', (s) => (between && between.test(plainText(s)) ? { phases: 1 as const, poles: 2, line: undefined } : readPhase(s, locale))) ??
      cell('phaseCount', (s) => readPhase(s, locale)) ??
      cell('phaseLine', (s) => (/^[123]$/.test(plainText(s)) ? { phases: 1 as const, line: (Number(plainText(s)) - 1) as 0 | 1 | 2, poles: undefined } : readPhase(s, locale)));
    if (phase) said4.push({ col: [col('phase'), col('phaseCount'), col('phaseLine')].find((i) => i >= 0)!, phases: phase.phases, poles: phase.poles });
    // "RS" where there are three lines and a neutral: nobody knows what it is on.
    const pair = !phase && !ansi ? (['phase', 'phaseCount', 'phaseLine'] as const).map(col).find((i) => i >= 0 && twoLines(r[i] ?? '')) : undefined;
    if (pair !== undefined) {
      const d = doubts.find((x) => x.col === pair);
      if (d) d.why = 'lines';
    }
    const on = (['onA', 'onB', 'onC'] as const).flatMap((f, line) => (col(f) >= 0 && !isBlank(r[col(f)]) && plainText(r[col(f)]) !== '0' ? [{ line, col: col(f) }] : []));
    if (on.length === 1 || on.length === 3) said4.push({ col: on[0].col, phases: on.length === 3 ? 3 : 1 });
    if (on.length === 2) doubt(on[0].col, 'lines');
    const poles = cell('poles', readPoles);
    if (poles) said4.push({ col: col('poles'), phases: poles >= 3 ? 3 : 1, poles });
    const automatic = (field: 'breaker' | 'cable') => {
      const i = col(field);
      if (i < 0 || !isAutoWord(r[i])) return false;
      out.auto.push(field);
      return true;
    };
    const breaker = automatic('breaker') ? undefined : cell('breaker', (s) => readBreaker(s, locale));
    if (breaker) {
      circuit.breaker = breaker.amps;
      if (breaker.curve) circuit.tripCurve = breaker.curve;
      if (breaker.poles) said4.push({ col: col('breaker'), phases: breaker.poles >= 3 ? 3 : 1, poles: breaker.poles });
      if (breaker.rest) {
        out.left.push(breaker.rest);
        if (!own) doubt(col('breaker'), 'part', { either: [[(breaker.curve ?? '') + breaker.amps + (breaker.curve ? '' : ' A'), breaker.poles && `${breaker.poles}P`, breaker.mA && `${breaker.mA} mA`, breaker.rcdType].filter(Boolean).join(' '), breaker.rest], used: true });
      } else if (breaker.asRcbo && !own) doubt(col('breaker'), 'rcbo', { either: [[`${breaker.amps} A`, breaker.poles && `${breaker.poles}P`, `${breaker.mA} mA`, breaker.rcdType].filter(Boolean).join(' '), ''], used: true });
      if (!AMPS.has(breaker.amps)) odd(col('breaker'));
    }
    const curve = cell('curve', readCurve);
    if (curve && breaker?.curve && breaker.curve !== curve) doubt(col('curve'), 'against');
    else if (curve) circuit.tripCurve = curve;
    const volts = cell('volts', (s) => phasesOfVolts(plainText(s), supply, ansi));
    if (volts && volts !== 'same') said4.push({ col: col('volts'), phases: volts });
    // "L1" on three poles, "three-phase" on two: one of them is wrong.
    const against = said4.find((a) => said4.some((b) => a.phases !== b.phases || (a.poles && b.poles && a.poles !== b.poles && Math.min(a.poles, b.poles) < 3 && ansi)));
    if (pair !== undefined) {
      delete circuit.phases;
      delete circuit.phase;
    } else if (against) for (const x of said4) doubt(x.col, 'against');
    else if (said4.length) {
      circuit.phases = said4[0].phases;
      if (phase && phase.line !== undefined) circuit.phase = names[phase.line];
      else if (lines.length === 1) circuit.phase = names[lines[0].line];
      else if (on.length === 1) circuit.phase = names[on[0].line];
      const n = Math.max(0, ...said4.map((x) => x.poles ?? 0));
      if (n === 1 || n === 2 || n === 4) circuit.poles = n;
    } else if (/^\d+ ?L[123]$/i.test(tag ?? '')) {
      // A British board counts its ways so: 3L2.
      circuit.phases = 1;
      circuit.phase = names[Number(tag!.slice(-1)) - 1];
    } else if (inName?.phases && volts !== 'same') {
      // "Heat pump 3ph"
      circuit.phases = inName.phases;
    } else if (volts === 'same' && ansi && (circuit.kw ?? 0) > 0) doubt(col('volts'), 'poles');

    // "无" and "/" are an answer: it has none.
    // So is an empty cell of this table itself.
    const none = col('rcd') >= 0 && (isNone(r[col('rcd')]) || (own && isBlank(r[col('rcd')])));
    const rcd = none ? undefined : cell('rcd', (s) => readRcd(s, locale));
    if (none && breaker?.mA !== undefined) doubt(col('rcd'), 'against');
    else if (none) out.noRcd = true;
    if (none) {
      // The breaker is a plain one.
    } else if (rcd) {
      const { rest, ...is } = rcd;
      out.rcd = { ...(breaker?.mA !== undefined ? { mA: breaker.mA } : {}), ...(breaker?.rcdType ? { type: breaker.rcdType } : {}), ...is };
      // The one in the cell of the breaker says something else.
      if (breaker?.mA !== undefined && ((is.mA !== undefined && is.mA !== breaker.mA) || (is.type && breaker.rcdType && is.type !== breaker.rcdType))) {
        delete out.rcd;
        for (const f of ['rcd', 'breaker'] as const) {
          const old = doubts.findIndex((d) => d.col === col(f) && d.used);
          if (old >= 0) doubts.splice(old, 1);
        }
        doubt(col('rcd'), 'against');
        doubt(col('breaker'), 'against');
      } else if (rest) {
        out.left.push(rest);
        if (!own) doubt(col('rcd'), 'part', { either: [[is.mA && `${is.mA} mA`, is.type].filter(Boolean).join(' '), rest], used: true });
      }
    } else if (breaker?.mA !== undefined && !doubts.some((d) => d.col === col('rcd'))) out.rcd = { mA: breaker.mA, ...(breaker.rcdType ? { type: breaker.rcdType } : {}) };
    if (out.rcd?.mA !== undefined && !RCD_MA.has(out.rcd.mA)) odd(col(rcd ? 'rcd' : 'breaker'));
    const demand = cell('demand', (s) => readShare(s, locale));
    if (demand) out.demand = demand;
    const cable = automatic('cable') ? undefined : cell('cable', readCable);
    const cores = cell('cores', (s) => (/^[1-7](?:\.0)?\s*(?:c|根|芯|本|心|adrig|жил\p{L}*)?$/iu.test(plainText(s)) ? parseInt(plainText(s)) : null));
    if (cable) {
      const alone = /^[\d.]+$/.test(cable.size);
      circuit.size = cores && alone && !ansi ? `${cores}×${cable.size}` : cable.size;
      const given = Number(/^(\d+)[×G]/.exec(cable.size)?.[1]);
      if (cores && given && given !== cores) doubt(col('cores'), 'against', { used: true });
      if (cable.round) doubt(col('cable'), 'round', { either: cable.round, used: true });
      else if (!ansi && !MM2.has(Number(/^(?:\d+×\(|\d+[×G])*(\d+(?:\.\d+)?)/.exec(cable.size)?.[1]))) odd(col('cable'));
      const earth = cell('earth', (s) => (/^[\d.,]+$/.test(plainText(s).replace(/\s*mm[²2]$/i, '')) ? (readCable(s)?.size ?? null) : null));
      if (earth && /^[\d.]+$/.test(circuit.size) && Number(earth) <= Number(circuit.size)) circuit.size = `${circuit.size}/${Number(earth)}`;
      else if (earth) out.left.push(earth);
      if (cable.type) circuit.cableType = cable.type;
      if (cable.rest) {
        out.left.push(cable.rest);
        if (!own) doubt(col('cable'), 'part', { either: [[cable.type, cable.size].filter(Boolean).join(' '), cable.rest], used: true });
      }
    }
    const type = cell('cableType', (s) => s);
    if (type) circuit.cableType = type;
    // Nobody wrote how many phases it has: what its cable and its breaker say.
    const lostPhase = (['phase', 'phaseLine', 'phaseCount', 'poles', 'volts'] as const).some((f) => doubts.some((d) => d.col === col(f) && !d.used));
    if (!own && !ansi && !said4.length && !circuit.phases && pair === undefined && on.length !== 2 && supply.phases === 3 && !supply.high && !lostPhase) {
      const volts = name ? /(?<![\d.,])(\d{3})\s*v(?!\p{L}|\d)/iu.exec(name) : null;
      const written = volts && phasesOfVolts(volts[1], supply, ansi);
      if (written === 1 || written === 3) circuit.phases = written;
      else {
        const size = cable ? (circuit.size ?? '') : '';
        const cores = (coresIn(size) ?? 0) / (readCableSize(size)?.runs ?? 1);
        const guess = phasesUnsaid({ kw: circuit.kw, kind, size, cores, amps: breaker?.amps }, supply.kv ?? 0.4);
        if (guess === 'usual') out.asThree = true;
        else if (guess) {
          circuit.phases = guess.phases;
          if (guess.say) {
            const by = guess.by === 'cable' ? { why: 'cores' as const, kw: cores } : { why: guess.phases === 3 ? ('three' as const) : ('one' as const) };
            // On the cell that says so, or on the next that has no note yet.
            const at = [guess.by === 'cable' ? col('cable') : -1, breaker ? col('breaker') : -1, from ? col(from) : -1, loadCol].find((c) => c >= 0 && !doubts.some((d) => d.col === c));
            if (at !== undefined) doubt(at, at === col('cable') ? by.why : guess.phases === 3 ? 'three' : 'one', { ...('kw' in by && at === col('cable') ? { kw: by.kw } : {}), used: true });
          }
        }
      }
    }

    // The symbol of a sub-board has no power of its own to write down.
    if (!own && from !== undefined && circuit.phases === 1 && !fitsBreaker(circuit.kw ?? 0, r[col('breaker')], supply, locale, 1) && (circuit.kw ?? 0) > (ansi && circuit.poles === 2 ? 50 : ONE_PHASE_MOST)) doubt(col(from), 'single', { kw: circuit.kw!, must: true });
    if (kind && !(kind === 'panelboard' && circuit.kw !== undefined)) circuit.kind = kind;
    const filled = r.flatMap((c, i) => (isBlank(c) || i === boardCol ? [] : [i]));
    const numbered = (i: number) => (i === nameCol ? isTag(r[i]) || (ansi && /^[\d\s,/-]+$/.test(r[i])) : columns[i].field === 'other' && isNumber(r[i]));
    if (filled.length && filled.every(numbered)) out.is = 'empty';
    else if (usual > 2 && (filled.length === 1 || (!filled.length && first === boardCol))) out.is = 'heading';
    else if (!name) out.is = 'nameless';
    out.unread = doubts.filter((d) => !d.used && !(d.must && d.why !== 'size' && d.why !== 'mixed')).map((d) => d.col);
    const lost = (f: PasteField) => out.unread.includes(col(f)) && col(f) >= 0;
    if (lost('breaker') && !breaker) out.open.push('breaker');
    if (lost('cable')) out.open.push('cable');
    if (lost('rcd')) out.open.push('rcd');
    if (pair !== undefined || on.length === 2 || (!circuit.phases && (['phase', 'phaseLine', 'phaseCount', 'poles', 'volts'] as const).some(lost))) out.open.push('phase');
    return out;
  });
  if (!own) {
    farOff((r) => fitsBreaker(r.circuit.kw!, rows[r.at][col('breaker')], supply, locale), read, table, ok, POWERS.map(col).find((i) => i >= 0) ?? -1);
    overOthers(read, table, ok, { nameCol, loadCol, power: ([...POWERS, 'powerAll', 'powerAllW'] as const).map(col).find((i) => i >= 0) ?? -1, sumIn, ansi });
  }
  return read;
}

/** The units the powers of a column have behind them. */
const unitsIn = (rows: readonly string[][], i: number): Set<'W' | 'kW'> =>
  new Set(rows.flatMap((r) => (/\d\s*(?:kw|w|千瓦|瓦|квт|вт)$/iu.test(plainText(r[i])) ? [/(?:kw|千瓦|квт)$/iu.test(plainText(r[i])) ? 'kW' as const : 'W' as const] : [])));

const plainRow = (r: PastedRow) => r.is === 'circuit' || r.is === 'nameless';

/** One power twenty times all the others is mostly a slip. */
function farOff(fits: (r: PastedRow) => boolean, read: PastedRow[], table: PasteTable, ok: ReadonlySet<string>, col: number): void {
  const all = read.filter((r) => plainRow(r) && r.circuit.kw).sort((a, b) => b.circuit.kw! - a.circuit.kw!);
  const [first, second] = all;
  if (col < 0 || all.length < 3 || table.columns[col].picked || first.circuit.kw! < 50 || first.circuit.kw! <= 20 * second.circuit.kw! || ok.has(`${first.at}.${col}`) || fits(first) || first.doubts.some((d) => d.col === col)) return;
  first.doubts.push({ col, why: 'far', kw: first.circuit.kw!, must: true });
}

/** Lines over a section, and those whose parts stand below them. */
function overOthers(
  read: PastedRow[],
  table: PasteTable,
  ok: ReadonlySet<string>,
  { nameCol, loadCol, power, sumIn, ansi }: { nameCol: number; loadCol: number; power: number; sumIn: (r: string[]) => PastedRow['sum']; ansi: boolean },
): void {
  // The number stands in the column of the circuits, or before the names.
  const serial = table.columns.findIndex((c, i) => i !== nameCol && c.field === 'other' && i < Math.max(loadCol, 1) && !table.rows.some((r) => /[a-z]{3}|,/i.test(plainText(r[i])) && !isTotal(r[i])));
  const noOf = (i: number) => plainText((nameCol >= 0 ? table.rows[i][nameCol] : '') || (serial >= 0 ? table.rows[i][serial] : ''));
  const says = (r: PastedRow) => table.rows[r.at].filter((c, i) => !isBlank(c) && i !== power && i !== loadCol && i !== nameCol && i !== serial).length;
  // The last line without a name that is the sum of all.
  const last = read.filter((r) => r.is !== 'empty').at(-1);
  // What stands under the total is worked out from it, unless it is wired.
  const total = read.map((r) => r.is === 'total' && !SUBTOTAL.test(table.rows[r.at].join(' '))).lastIndexOf(true);
  const wired = table.columns.flatMap((c, i) => (['breaker', 'cable', 'length', 'name'].includes(c.field) ? [i] : []));
  read.forEach((r, i) => {
    const cells = table.rows[r.at];
    const words = cells.findIndex((c) => /\p{L}{2}/u.test(c));
    const figure = words >= 0 && (DERIVED.test(plainText(cells[words])) || /\d\s*%/.test(cells[words]));
    // With a name and a power it may have been added to the list later.
    const later = r.is === 'circuit' && !!r.circuit.name && r.circuit.kw !== undefined && !figure;
    if (plainRow(r) && !wired.some((k) => !isBlank(cells[k]) && !(figure && k === words)) && (figure || (total >= 0 && i > total && !later))) Object.assign(r, { is: 'below', doubts: [], unread: [], open: [] });
  });
  if ((last?.is === 'nameless' || last?.is === 'heading') && !last.circuit.name && !last.tag && !says(last) && last.circuit.kw !== undefined) {
    const others = read.filter((r) => r !== last && plainRow(r));
    if (others.length > 1 && sameKw(last.circuit.kw, others.reduce((a, r) => a + (r.circuit.kw ?? 0) * r.count, 0))) {
      const sum = sumIn(table.rows[last.at]);
      Object.assign(last, { is: 'total', doubts: [], unread: [], open: [], ...(sum ? { sum } : {}) });
    }
  }
  const over = rowsOver(
    read.map((r) => ({
      no: noOf(r.at),
      name: loadCol < 0 ? '' : table.rows[r.at][loadCol],
      indent: table.indent?.[r.at] ?? 0,
      says: says(r),
      skip: r.is === 'total' || r.is === 'empty' || r.is === 'below',
      ...(r.circuit.kw !== undefined ? { kw: r.circuit.kw * r.count } : {}),
    })),
    ansi,
  );
  for (const o of over) {
    const r = read[o.at];
    if (r.is === 'heading') continue;
    if (o.is === 'section') Object.assign(r, { is: 'section', ...(o.sum !== undefined ? { parts: o.sum } : {}) });
    else {
      const col = [power, loadCol, nameCol].find((i) => i >= 0) ?? 0;
      if (ok.has(`${r.at}.${col}`)) continue;
      r.doubts = [...r.doubts.filter((d) => d.col !== col), { col, why: 'parts', ...(o.sum !== undefined ? { kw: o.sum } : {}), must: true }];
    }
  }
}

const AMPS: ReadonlySet<number> = new Set([
  0.5, 1, 1.6, 2, 2.5, 3, 4, 5, 6, 6.3, 7, 8, 10, 12, 12.5, 13, 14, 15, 16, 18, 20, 23, 24, 25, 30, 32, 35, 36, 40, 45, 50, 60, 63, 65, 70, 75, 80, 90, 100, 110, 125, 140, 150, 160, 175, 180, 200,
  224, 225, 250, 280, 300, 315, 320, 350, 355, 400, 450, 500, 600, 630, 700, 800, 1000, 1200, 1250, 1400, 1600, 2000, 2500, 3000, 3150, 3200, 4000, 5000, 6000, 6300,
]);
const RCD_MA: ReadonlySet<number> = new Set([5, 6, 10, 15, 30, 50, 75, 100, 200, 300, 500, 1000, 3000]);
const MM2: ReadonlySet<number> = new Set([0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3.5, 4, 5.5, 6, 8, 10, 14, 16, 22, 25, 35, 38, 50, 60, 70, 95, 100, 120, 150, 185, 200, 240, 300, 325, 400, 500, 630, 800, 1000]);

/** "RS", "L1/L2": two different lines. */
function twoLines(text: string): boolean {
  const s = plainText(text).replace(/\s*[+/、,]?\s*(?:n|pe)$/i, '');
  const m = ['l[123]', '[abc]', '[rst]', '[uvw]'].map((x) => new RegExp(`^(${x})[\\s,、/+&-]*(${x})$`, 'i').exec(s)).find(Boolean);
  return !!m && m[1].toLowerCase() !== m[2].toLowerCase();
}

/** "WP1~WP3" as WP1, WP2, WP3. Where a number of them is given it has to be so
 *  many. "AL1-3" is a name: a hyphen counts only between two whole ones. */
function rangeOf(tag: string, count: number | undefined): string[] | undefined {
  const m = /^(.*?)(\d+)\s*(~|～|〜|…|\.{2,3}|至|到|to|bis|a|à|до|[-–—])\s*(.*?)(\d+)$/iu.exec(plainText(tag));
  if (!m) return undefined;
  const [, prefix, from, mark, again, to] = m;
  if (again ? again !== prefix : /[-–—a-zàдо]/iu.test(mark)) return undefined;
  if (/[-–—]/.test(mark) && !prefix) return undefined;
  const n = Number(to) - Number(from) + 1;
  if (n < 2 || n > 200 || (count !== undefined && count !== n && count !== 1)) return undefined;
  if (count === 1) return undefined;
  return Array.from({ length: n }, (_, i) => prefix + String(Number(from) + i).padStart(from.length, '0'));
}

/** One phase or three, by a voltage of this board: 230 V on one of 400 V.
 *  'same': what there is is no choice. Null: it is no voltage of it. */
function phasesOfVolts(text: string, supply: BoardSupply, ansi: boolean): 1 | 3 | 'same' | null {
  // "AC 380 V", "208V 3PH"
  // "3x400 V", "3/N/PE 400V", "3N~400V"
  const net = /^([13])\s*(?:[x×*~]|(?:[/+]?\s*(?:n|pe)\b\s*)+[~,/ ]*|ac\s+)\s*(?=\d{3})/i.exec(text);
  if (net && phasesOfVolts(text.slice(net[0].length), supply, ansi) !== null) return Number(net[1]) === 3 ? 3 : 1;
  const ph = /(?<!\d)([13])\s*(?:ph(?:ases?)?|φ|ø|~|相|ф)\.?$/iu.exec(text);
  const m = /^(\d+(?:[.,]\d+)?)\s*(k?v|k?в|伏|伏特)?(?:\s*\/\s*(\d+)\s*v?)?$/iu.exec((ph ? text.slice(0, ph.index) : text).replace(/^\s*(?:ac|~)\s*|\s*(?:ac|~|,|\/)\s*$/gi, '').trim());
  if (!m) return null;
  if (ph) return Number(ph[1]) === 3 ? 3 : 1;
  const n = Number(m[1].replace(',', '.'));
  const v = /^k/i.test(m[2] ?? '') || n < 1 ? n * 1000 : n;
  // "400/230 V": the system, not the load.
  if (m[3]) return 'same';
  if (ansi) return (v >= 110 && v <= 127) || (v === 277 && supply.kv === 0.48) || (v === 347 && supply.kv === 0.6) ? 1 : [208, 240, 277, 480, 600].includes(v) ? 'same' : null;
  const near = (a: number, b: number) => Math.abs(a - b) <= b * 0.1;
  const line = (supply.kv ?? 0.4) * 1000;
  if (supply.phases === 1) return near(v, line) || near(v, 230) ? 1 : null;
  // 100 V between a line and the middle of a Japanese 200 V.
  if (near(line, 200) && near(v, 100)) return 1;
  return near(v, line) ? 3 : near(v, line / Math.sqrt(3)) ? 1 : null;
}

/** What several of one thing are on the drawing: a circuit for each, with the
 *  power that is given or its share of it; or one circuit, with the power of
 *  them all added up or as it is given. */
export type Each = 'each' | 'split' | 'one' | 'all';

/** Whether the list says so itself. Undefined: it is to be asked. */
export function eachBy(table: PasteTable, rows: readonly PastedRow[]): Each | undefined {
  // "WP1~WP3" are three circuits.
  const several = rows.filter((r) => plainRow(r) && r.count > 1 && !r.tags);
  if (!several.length) return 'each';
  const count = table.columns.find((c) => c.field === 'count');
  const [each, all] = [table.columns.find((c) => POWERS.includes(c.field)), table.columns.findIndex((c) => c.field === 'powerAll' || c.field === 'powerAllW')];
  const powers = several.filter((r) => r.circuit.kw !== undefined);
  // The total beside it says that the power is that of one.
  const told = !powers.length || !each || !!each.each || (all >= 0 && powers.every((r) => r.allKw !== undefined && sameKw(r.circuit.kw! * r.count, r.allKw)));
  if (!told) return undefined;
  // Two ovens of 3 kW are two circuits; twenty lamps of 18 W are not.
  return count?.circuits || (all >= 0 && !!each && powers.length > 0 && powers.every((r) => r.circuit.kw! >= 0.5)) ? 'each' : undefined;
}

/** Rows that are no circuits as they stand. */
export const isAside = (r: PastedRow): boolean => !plainRow(r);

const cosOf = (r: PastedRow) => (r.va ? cosphiFor(r.circuit.kind) : 1);
/** The total the list gives, where it is another than that of `rows`. */
export function otherTotal(all: readonly PastedRow[], rows: readonly PastedRow[]): { value: number; va: boolean } | null {
  const sums = all.flatMap((r) => r.sum ?? []);
  if (!sums.length || !rows.length) return null;
  // Compared as it is written, apparent power with apparent power.
  const ours = (va: boolean) => rows.reduce((a, r) => a + (r.circuit.kw ?? 0) / (va ? cosOf(r) : 1), 0);
  const last = sums[sums.length - 1];
  const parts = sums.reduce((a, s) => a + s.value, 0);
  return sums.some((s) => sameKw(s.value, ours(s.va))) || sameKw(parts, ours(last.va)) ? null : last;
}

/** What of it has no place on the drawing: columns, words in cells, the lines
 *  that were left out with all they say, titles. */
export function unused(table: PasteTable, rows: readonly PastedRow[], taken: ReadonlySet<number>): string[] {
  const has = (...f: PasteField[]) => table.columns.some((c) => f.includes(c.field));
  const idle = (c: PasteColumn) => c.field === 'other' || c.field === 'unknown' || ((c.field === 'powerAll' || c.field === 'powerAllW') && has('power', 'powerW'));
  const columns = table.columns.flatMap((c, i) => {
    const sample = table.rows.map((r) => r[i]).find((x) => !isBlank(x));
    // What this editor worked out is worked out again.
    return idle(c) && sample && !table.own ? [c.title || sample] : [];
  });
  const lines = rows.filter((r) => !taken.has(r.at)).map((r) => table.rows[r.at].filter((x) => !isBlank(x)).join(' '));
  return [...new Set([...columns, ...rows.filter((r) => taken.has(r.at)).flatMap((r) => r.left), ...lines, ...table.above].filter(Boolean))];
}

/** One line for each circuit: several of one thing as so many circuits, or as
 *  one with the power of them all. */
export function spreadCounts(rows: readonly PastedRow[], each: Each): PastedRow[] {
  return rows.flatMap((r) => {
    if (r.count === 1) return [r];
    if (each === 'all') return [{ ...r, count: 1 }];
    const { hp: _hp, ...rest } = r.circuit;
    const times = (by: number) => ({ ...rest, ...(rest.kw !== undefined ? { kw: Number((rest.kw * by).toPrecision(6)) } : {}) });
    if (each === 'one') return [{ ...r, count: 1, circuit: times(r.count) }];
    const one = each === 'split' ? times(1 / r.count) : r.circuit;
    return Array.from({ length: r.count }, (_, i) => {
      const { tag: whole, tags, ...rest } = r;
      // The next ones are numbered on from it.
      const tag = tags ? tags[i] : i ? undefined : whole;
      return { ...rest, ...(tag ? { tag } : {}), count: 1, circuit: { ...one, ...(r.circuit.name ? { name: `${r.circuit.name} ${i + 1}` } : {}) } };
    });
  });
}

/** One circuit that was typed as a line. */
export const typedRow = (circuit: CircuitRow): PastedRow => ({ at: 0, circuit, count: 1, doubts: [], unread: [], open: [], auto: [], left: [], is: 'circuit' });
