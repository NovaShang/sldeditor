/**
 * Supply symbols that stand for something on the same drawing. A board on a
 * sheet of its own is often drawn with a source at the top called "From F6":
 * that is no second supply but the end of the line from F6. It is only told by
 * the name, so it is offered to be linked (`fedFrom`) and never taken for
 * linked: until then it counts as a supply wherever something might go off.
 */

import { LOAD_KINDS, OFF_SUPPLY_KINDS, SERIES_PINS } from '../health/roles';
import type { Element } from '../model';
import { isFeedingBus } from './circuit-branches';
import { shownName } from './circuit-list';
import { normalizeSearch } from './library-search';
import { flood, isOrigin, sheetOf, type SupplyIndex } from './supply-graph';

export interface HandOver {
  /** As the drawing calls what it comes from. */
  name: string;
  /** The device of the circuit; several where the name is there more than once,
   *  none where it says only the board or the sheet. */
  circuits: string[];
  buses: string[];
  sheets: number[];
}

/** The grid as a symbol, or one of somebody's own: a generator is where it is. */
export const isGridSymbol = (kind: string): boolean => kind === 'grid-source' || kind === 'supply-3ph' || kind.startsWith('custom:');

/** What comes before the name: "from". */
const FROM =
  /(?<!\p{L})(?:from|ex|(?:fed|supplied|powered) by|desde|viene de|proced(?:e|ente) de|provien[et]e? de|aliment(?:ad[oa]|e|ee) (?:desde|por|par|depuis)|depuis|(?:venant|provenant|en provenance) d[eu]|a partir d[eoa]|vem d[eoa]|proveniente d[eoa]|aus|ab|gespeist (?:von|aus)|kommt von|от|из|من|از|מתוך|ניזון מ)(?=[\s:：\-–>→"'(（]|\p{Script=Han})|引自|来自|來自|接自|取自|进自|由|从|從|上级|上級|(?<!\p{L})מ(?=[\s\-־]?[a-z\p{N}])/giu;
/** "Of" as much as "from": "Alimentation du TGBT" is what feeds it. */
const OF = /(?<!\p{L})(?:de|du|del|da|do|des|dos|das|von|vom|z|ze)(?=\s)|(?<!\p{L})מ(?=\p{L})/giu;
/** What comes after the name. */
const AFTER = /から|より|引来|引來|引入|接入/gu;

/** Before the name, and between two: "from the feeder F6 (DB-1)". */
const FILLER =
  /^(?:[\s:：\-–—>→"'“”«»„(（)）,，、;/|·.＃#]+|(?:the|feeder|breaker|circuit|panel|board|switchboard|way|sheet|page|la|le|l|el|les|los|der|dem|den|das|o|a|depart|disjoncteur|tableau|circuito|cuadro|interruptor|salida|quadro|disjuntor|saida|abgang|verteiler|verteilung|schalter|leitung|щита?|автомата?|линии|фидера|القاطع|قاطع|اللوحه|لوحه|کلید|فیدر|تابلو|לוח|מפסק)(?=[\s:"'(（-]))/iu;
const CIRCUIT_WORD = /^(?:回路|开关|開關|断路器|斷路器|柜|櫃|箱|盘|盤|屏|段|出线|出線|号|引|供|的|の|ブレーカ|開閉器)/u;
const SHEET = /^(?:第\s*(\p{N}+)\s*[张張页頁]|(?:sheet|page|blatt|seite|hoja|pagina|folha|folio|feuille|лист|صفحه|صفحة|برگه|شیت|גיליון|シート)\s*(\p{N}+)(?!\p{N}))/iu;

const plain = (s: string) => normalizeSearch(s.normalize('NFKC')).replace(/\s+/g, ' ').trim();

interface Named {
  text: string;
  shown: string;
  device?: string;
  bus?: string;
  sheet?: number;
}

/** Everything a supply can be said to come from, longer names first. */
function namesOn(ix: SupplyIndex): Named[] {
  const { m, d } = ix;
  const out: Named[] = [];
  const add = (shown: string | undefined, of: Omit<Named, 'text' | 'shown'>) => {
    const text = plain(shown ?? '');
    // "1" may be anything, and so may one letter that is no board.
    if (!text || /^[\p{N}\s.]+$/u.test(text) || (text.length < 2 && of.bus === undefined)) return;
    out.push({ text, shown: shown!.trim(), ...of });
    // "-F6" is F6.
    const bare = text.replace(/^[-=+]+/, '');
    if (bare !== text && bare.length > 1) out.push({ text: bare, shown: shown!.trim(), ...of });
  };
  for (const [id, re] of m.elements) {
    const { element: e } = re;
    if (isOrigin(m, id) || OFF_SUPPLY_KINDS.has(e.kind)) continue;
    if (SERIES_PINS[e.kind] || re.libraryDef?.series || e.kind.startsWith('transformer') || (LOAD_KINDS.has(e.kind) && ix.circuitOf.has(id))) add(shownName(e), { device: id });
  }
  for (const [id, { bus }] of m.buses) if (isFeedingBus(m, id)) add(shownName(bus), { bus: id });
  d.sheets?.forEach((s, sheet) => [s.title, s.number].forEach((x) => add(x, { sheet })));
  return out.sort((a, b) => b.text.length - a.text.length);
}

/** Those `s` begins with, as a whole: "F6" is not in "F61", "F6.1" or "F6-1". */
function startsWith(s: string, names: readonly Named[]): Named[] {
  const fits = (n: Named) => {
    if (!s.startsWith(n.text)) return false;
    const rest = s.slice(n.text.length);
    if (!rest) return true;
    if (/\p{Script=Han}$/u.test(n.text)) return !/^[\p{L}\p{N}]/u.test(rest) || CIRCUIT_WORD.test(rest);
    if (/^[^\p{L}\p{N}]?[\p{Script=Latin}\p{Script=Cyrillic}\p{N}]/u.test(rest) && !/^[\s/|,:(（]/u.test(rest)) return names.some((x) => x.device && rest.slice(1) === x.text);
    return true;
  };
  const first = names.find(fits);
  return first ? names.filter((n) => n.text === first.text) : [];
}

/** What a text after "from" says: the first thing has to be a name. */
function read(text: string, names: readonly Named[], sheets: number): Named[] {
  const out: Named[] = [];
  let rest = text;
  for (let i = 0; i < 12 && rest; i++) {
    const page = SHEET.exec(rest);
    const n = page ? Number(page[1] ?? page[2]) : 0;
    if (page && n >= 1 && n <= sheets) {
      out.push({ text: page[0], shown: page[0], sheet: n - 1 });
      rest = rest.slice(page[0].length);
      continue;
    }
    const found = startsWith(rest, names);
    if (found.length) {
      out.push(...found);
      rest = rest.slice(found[0].text.length);
      continue;
    }
    const skip = FILLER.exec(rest) ?? (out.length ? CIRCUIT_WORD.exec(rest) : null);
    if (!skip) break;
    rest = rest.slice(skip[0].length);
  }
  return out;
}

const cache = new WeakMap<SupplyIndex, Map<string, HandOver>>();

/** Those not linked yet, by the symbol. */
export function handOvers(ix: SupplyIndex): ReadonlyMap<string, HandOver> {
  const was = cache.get(ix);
  if (was) return was;
  const out = new Map<string, HandOver>();
  cache.set(ix, out);
  let names: Named[] | undefined;
  for (const [id, { element: e }] of ix.m.elements) {
    if (!e.name?.trim() || !isGridSymbol(e.kind) || !isOrigin(ix.m, id)) continue;
    const text = plain(e.name);
    const texts = [
      ...[...text.matchAll(FROM)].map((x) => ({ of: text.slice(x.index + x[0].length), sure: true })),
      ...[...text.matchAll(AFTER)].map((x) => ({ of: text.slice(0, x.index), sure: true })),
      ...[...text.matchAll(OF)].map((x) => ({ of: text.slice(x.index + x[0].length), sure: false })),
    ];
    if (!texts.length) continue;
    names ??= namesOn(ix);
    for (const { of, sure } of texts) {
      const found = resolve(ix, e, read(of, names, ix.d.sheets?.length ?? 0), sure);
      if (!found) continue;
      out.set(id, found);
      break;
    }
  }
  return out;
}

function resolve(ix: SupplyIndex, self: Element, said: readonly Named[], sure: boolean): HandOver | null {
  if (!said.length) return null;
  const { m } = ix;
  const pins = ix.points.get(self.id) ?? [];
  if (pins.some((p) => p.endsWith('~in'))) return null;
  // Up to the first busbar it is its own board, and never what feeds it.
  const own = new Set(pins);
  for (const p of own) if (!m.buses.has(p)) for (const e of ix.edges.get(p) ?? []) own.add(e.to);
  const below = flood(ix, pins, {}, true);
  const others = ix.mains.filter((x) => x !== self.id).flatMap((x) => ix.points.get(x) ?? []);
  const elsewhere = flood(ix, others, { dev: self.id }, true);
  const can = (points: readonly string[]) => !points.some((p) => own.has(p)) && (!points.some((p) => below.has(p)) || (sure && points.some((p) => elsewhere.has(p))));
  const home = sheetOf(ix, self.id);
  const buses = said.flatMap((n) => (n.bus !== undefined && can([n.bus]) ? [n.bus] : []));
  const sheets = said.flatMap((n) => (n.sheet !== undefined && n.sheet !== home ? [n.sheet] : []));
  let devices = [...new Set(said.flatMap((n) => (n.device !== undefined && can(ix.points.get(n.device) ?? []) ? [n.device] : [])))];
  if (!devices.length && !buses.length && !sheets.length) return null;
  // Every board has an F1: by the board that is named with it, then not the
  // one on this sheet.
  const narrow = (is: (id: string) => boolean) => {
    const some = devices.filter(is);
    if (some.length) devices = some;
  };
  if (buses.length) narrow((x) => buses.includes(ix.circuitOf.get(x)?.busId ?? ''));
  if (sheets.length) narrow((x) => sheets.includes(sheetOf(ix, x) ?? -1));
  if (home !== undefined) narrow((x) => sheetOf(ix, x) !== home);
  const circuits = devices.flatMap((x) => {
    if (m.elements.get(x)!.element.kind.startsWith('transformer')) return [];
    const c = ix.circuitOf.get(x);
    return [c?.device?.id ?? x];
  });
  const known = said.find((n) => (n.device ? devices.includes(n.device) : n.bus ? buses.includes(n.bus) : sheets.includes(n.sheet!)));
  return { name: known!.shown, circuits: [...new Set(circuits)], buses, sheets };
}

/** Says nothing about which supply it is: none, "Grid", "进线 400 V", "G2". */
const ANY = new RegExp(
  String.raw`^(?:[\s\p{N}.,/~=\-–:()+#№°øØ]|(?<!\p{L})(?:[kм]?v(?:ac)?|к?в)(?!\p{L})|\b(?:l[123]|n|pe|pen|\d?ph?|hz|a)\b|\b(?:ac|dc|[a-z]\p{N}{0,2})\b|` +
    String.raw`(?<!\p{L})(?:grid|mains?|utility|supply|power|source|network|incom(?:er|ing)|feed|line|in|netz|einspeisung|versorgung|zuleitung|quelle|red|acometida|suministro|alimentacion|entrada|fuente|rede|alimentacao|fonte|reseau|arrivee|alimentation|source|сеть|ввод|питание|источник|شبکه|برق|ورودی|تغذیه|منبع|شبكه|الشبكه|مصدر|تغذيه|مدخل|רשת|הזנה|מקור|כניסה)(?!\p{L})|` +
    String.raw`系统|系統|交流|三相|单相|低压|电源|電源|市电|市電|进线|進線|电网|電網|总|主|引込|商用|受電|受电)*$`,
  'iu',
);
export const isAnySupply = (name: string | undefined): boolean => (name?.length ?? 0) < 60 && ANY.test(plain(name ?? ''));

/** The part of the drawing it supplies, past open switches. */
export const partOfSource = (ix: SupplyIndex, id: string): Set<string> => flood(ix, ix.points.get(id) ?? [], {}, true);
