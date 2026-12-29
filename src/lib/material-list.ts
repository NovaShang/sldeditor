/**
 * The material list, counted from the drawing. No text of its own: words come
 * from the caller.
 *
 * What counts, and as what:
 *
 *  - Every symbol of the document is one piece, on whatever sheet it stands and
 *    whether or not it is inside a frame or an enclosure. Nothing is taken
 *    times a number that is only written in a name ("Panel ×4").
 *  - One device drawn in several places is one piece. On a circuit diagram the
 *    tag says what belongs together: coil, contacts and main contacts of -KM1,
 *    the poles and trip contacts of an overload relay, the contacts of a
 *    push-button, the parts of a controller, and symbols of the same kind with
 *    the same tag. With different ratings they are different pieces, whatever
 *    the tag says. Single-pole fuses are bought one by one.
 *  - A contact belongs to the device with its tag, whatever that is: a relay, a
 *    breaker, a drive. "KM1 seal-in" and "FR1 95-96" are contacts of KM1 and
 *    FR1. Contacts whose device is not drawn are one device.
 *  - On a single-line diagram names repeat freely ("Lighting", F1 of each
 *    board), so there only coils and contacts are put to the device of their
 *    tag. A contact tagged S or B is a push-button or switch of its own.
 *  - The arrows to another sheet are no material, and neither are the supply
 *    network, a group of supply conductors and the earth sign.
 *  - The incoming switch of a board on another sheet (`fedFrom`) is a switch of
 *    its own, and so is the box that stands for that board.
 *  - Terminals are counted one by one: they share the tag of their strip.
 *  - A busbar is one piece per section; the rails of a circuit diagram are
 *    potentials and none.
 *  - Enclosures are counted. Of all annotations they are the only thing that is
 *    there in the building. One with the name of a board is that board.
 *  - Cables: `cable-runs.ts`. Lengths of the same type and size are added up,
 *    and how many have none is said: a length is never guessed.
 *  - Pieces are of one row when kind and all entered ratings are the same, and
 *    the voltage where one kind is used at several. A rating that is only in
 *    the name ("Main 400 A", "CT 600/5") counts as entered.
 *  - What a name or note says is there already is listed by itself.
 */

import type { InternalModel } from '../compiler/internal-model';
import { namedValues, UNIT_SCALE } from '../health/check';
import { isActuatedTag, leadingTag, LOAD_KINDS, normalizeTag, OPERATED_KINDS, OPERATOR_KINDS, VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import type { DiagramFile, Element, LibraryParamField, ParamValue, Wire } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { cableRuns } from './cable-list';
import { plainCable } from './cable-runs';
import { listCircuits } from './circuit-list';
import { isContinuation } from './kind-families';
import { countText, devicesOf, formOf, type ContactCount } from './operators';
import { fieldsForStandard, givenParam, paramLines } from './param-labels';
import { formatParamValueAuto } from './power-units';
import { supplyIndex } from './supply-graph';

export type MaterialGroup = 'gear' | 'load' | 'cable' | 'bar' | 'case' | 'existing';
export const MATERIAL_GROUPS: readonly MaterialGroup[] = ['gear', 'cable', 'bar', 'case', 'load', 'existing'];

export interface MaterialRow {
  key: string;
  group: MaterialGroup;
  /** Library id; or 'relay', 'bus', 'cable', 'enclosure'. */
  kind: string;
  /** Ratings as they are printed: "C16 3P 6kA". Empty: none entered. */
  spec: string;
  /** Of a lamp, as entered: "green". */
  color?: string;
  /** Pieces; of a cable the runs. */
  count: number;
  /** Of a cable: all entered lengths together, and the runs without one. */
  meters?: number;
  noLength?: number;
  /** Runs whose length stood on both sides of a device, and counts once. */
  bothSides?: number;
  /** Runs of which only the length is given. */
  noSize?: number;
  /** Runs of several wires taken as one cable: the cores are not said. */
  coresOpen?: number;
  /** Symbols of the pieces, where one of them is drawn in several places. */
  places?: number;
  /** What the pieces are called on the drawing, each name once. */
  names: string[];
  /** All that is drawn of them. */
  ids: string[];
}

/** Not material, whatever it is called. */
const NONE: ReadonlySet<string> = new Set(['grid-source', 'supply-3ph', 'earth']);
/** About where it is used, not what is bought. */
const NOT_A_RATING: ReadonlySet<string> = new Set(['phase', 'demand', 'cosphi', 'target', 'length', 'contacts', 'color']);
/** What the size of a device goes by. A motor has a power and a current; one of
 *  the two says it. */
const MAIN_RATING = ['P', 'In', 'Ir', 'S', 'Prated'] as const;
const ratingsIn = (fields: readonly LibraryParamField[]) => MAIN_RATING.flatMap((n) => fields.find((f) => f.name === n) ?? []);

/** The field to enter it in. */
export const mainRatingOf = (fields: readonly LibraryParamField[]): LibraryParamField | undefined => ratingsIn(fields)[0];

/** The rating of a device as entered, else as its name has it: "QF1 32 A". */
export function ratingOf(e: Element, fields: readonly LibraryParamField[]): { name: string; value: ParamValue } | undefined {
  const own = ratingsIn(fields);
  for (const { name } of [...own, { name: 'hp' }]) {
    const value = givenParam(e.params, name);
    if (value !== undefined) return { name, value };
  }
  const ratio = own.length ? undefined : ratioOf(e, fields);
  if (ratio) return ratio;
  // "14–20 A" is what it can be set to.
  if (/\d[-–~]\d+([.,]\d+)?\s*[a-z]/i.test(e.name ?? '')) return undefined;
  const values = namedValues(e.name ?? '');
  for (const { name, unit } of own) {
    const u = UNIT_SCALE[(unit ?? '').toLowerCase()];
    const said = u && values.get(u.dim);
    if (said?.length === 1 && Number.isFinite(said[0])) return { name, value: Number((said[0] / u.scale).toPrecision(9)) };
  }
  return undefined;
}

/** Of an instrument transformer whose name has it: "CT1 — 600/5". */
export function ratioOf(e: Element, fields: readonly LibraryParamField[]): { name: string; value: ParamValue } | undefined {
  if ((e.kind !== 'ct' && e.kind !== 'pt') || !fields.some((f) => f.name === 'ratio')) return undefined;
  const value = givenParam(e.params, 'ratio') ?? /(?<![\d.,/])\d+(?:[.,]\d+)?\s*\/\s*\d+(?:[.,]\d+)?(?:\s*[kK]?[AV]\b)?(?![\d/])/.exec(e.name ?? '')?.[0].replace(/\s+/g, '');
  return value === undefined ? undefined : { name: 'ratio', value };
}

/** Peak power of a solar array and energy of a battery, which the library
 *  prints nowhere: entered, else out of the name. */
function sizeInName(e: Element): string {
  const p = Number(givenParam(e.params, 'P'));
  if (e.kind === 'pv' && p > 0) return `${formatParamValueAuto(p, 'MW')}p`;
  const unit = e.kind === 'pv' ? /(\d+(?:[.,]\d+)?)\s*([kM]?Wp)\b/i : e.kind === 'battery' && givenParam(e.params, 'E') === undefined ? /(\d+(?:[.,]\d+)?)\s*([kM]Wh)\b/i : null;
  const said = unit?.exec(e.name ?? '');
  return said ? `${said[1]}${said[2]}` : '';
}

/** Said of a device: it is there already. */
const THERE = '现有|既有|原有|已有|既設|既存|利旧|existing|bestehend(?:e[rsnm]?)?|vorhanden(?:e[rsnm]?)?|bestand|existente|existant(?:e)?|существующ\\p{L}*|موجود مسبقا?|قائم حاليا?|از قبل موجود|موجود|קיים|קיימת';
/** Whose it is: not bought here. */
const THEIRS =
  '由?(?:供电公司|供電公司|供电局|电业局|電力会社)(?:提供|安装|资产|负责|支給)?|(?:by|from) (?:the )?utility|utility[- ]owned|bauseits|du distributeur|da concession[áa]ria|de la distribuidora|энергосбыт\\p{L}*|сетевой организации|شركة الكهرباء|شرکت برق|חברת (?:ה)?חשמל';
/** The words that follow are where it goes to or comes from. */
const ELSEWHERE =
  /[至到接去往给給供引]|(?<![\p{L}\p{N}])(?:to|towards|for|feeds?|feeding|fed|supply|supplies|supplied|powered|from|nach|zum?|zur|für|von|vom|an|vers|pour|depuis|à|au|a|al|hacia|para|desde|от|до|для|к|на|إلى|الى|من|به|از|ל|אל)(?![\p{L}\p{N}])/iu;
const NEW = /(?:非|不是|不属于?|未)\s*$|(?<![\p{L}\p{N}])(?:new|not|non|no|neu\p{L}*|nicht|nuev\p{L}*|nouv\p{L}*|nov\p{L}*|не|нов\p{L}*|جديد|غير|חדש|לא)[\s-]*$/iu;
/** It is going to be bought after all. */
const REPLACED = /新增|新装|新建|新设|更换|替换|换新|交換|取替|replac|ersetz|ersatz|austausch|remplac|reemplaz|substitu|замен|استبدال|تعویض|החלפ/iu;
const [WHOLE, FIRST, LAST] = [`^(?:${THERE}|${THEIRS})$`, `^(?:(?:${THERE})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])|bestands-?\\p{L}{3,})`, `(?<![\\p{Script=Latin}\\p{Script=Cyrillic}])(?:${THERE}|${THEIRS})$`].map((x) => new RegExp(x, 'iu'));

/**
 * Whether a name or note says that this very device is there already: "existing
 * meter", "-Q0 (existing)", "供电公司，现有". Not for what it feeds ("F7 to
 * existing DB-3"), nor where the word is in the middle and may be about either
 * ("F2 existing pump"). In doubt it is to be bought.
 */
export const isExisting = (e: { name?: string; note?: string }): boolean =>
  !REPLACED.test(`${e.name ?? ''}\n${e.note ?? ''}`) &&
  [e.name, e.note].some((text) =>
    (text ?? '').split(/[\r\n;；。]+/).some((line) => {
      let before = '';
      return line.split(/[,，、()（）[\]/:：]|\s[-–—]\s|—/).some((raw) => {
        const part = raw.trim();
        const at = WHOLE.exec(part) ?? FIRST.exec(part) ?? LAST.exec(part);
        const lead = `${before} ${at ? part.slice(0, at.index) : ''}`;
        before = `${before} ${part}`;
        // Beside something that is there, it is itself new.
        if (at && /^.{0,8}[旁侧]|^.{0,8}附近/u.test(part.slice(at.index + at[0].length))) return false;
        return !!at && !ELSEWHERE.test(lead) && !NEW.test(lead);
      });
    }));

const oneLine = (s: string | undefined) => (s ?? '').trim().replace(/\s*[\r\n]+\s*/g, ' ');

function specOf(fields: readonly LibraryParamField[], params: Record<string, ParamValue>): string {
  const shown = fields.filter((f) => !NOT_A_RATING.has(f.name)).map((f) => ({ ...f, showOnCanvas: true }));
  const known = new Set(fields.map((f) => f.name));
  const model = known.has('model') ? undefined : givenParam(params, 'model');
  return [...paramLines(shown, { params, labelParams: shown.map((f) => f.name) }), ...(model === undefined ? [] : [String(model)])].join(' ');
}

interface Piece {
  group: MaterialGroup;
  kind: string;
  spec: string;
  name: string;
  ids: string[];
  /** Of a device: how many it is drawn as. The frame around a board is none. */
  symbols?: number;
  meters?: number;
  cable?: true;
  bothSides?: true;
  coresOpen?: true;
  color?: string;
  kv?: number;
  existing?: boolean;
}

const PLC = /^plc/;
/** Bought pole by pole. */
const ONE_BY_ONE: ReadonlySet<string> = new Set(['terminal', 'terminal-block', 'fuse']);
/** What a contact named after it is still no part of. */
const NO_DEVICE: ReadonlySet<string> = new Set(['indicator-light', 'bell', 'buzzer', 'siren', 'terminal', 'terminal-block']);
/** A piece that is worked by something else: a contact, or on a single-line
 *  diagram the coil of a contactor. */
const isContact = (kind: string) => !!OPERATED_KINDS[kind] && !kind.startsWith('contactor');

/** Ratings of a symbol that say something else than those of another. */
function differs(m: InternalModel, a: Element, b: Element): boolean {
  const fields = m.elements.get(a.id)?.libraryDef?.params ?? [];
  return fields.some((f) => {
    if (NOT_A_RATING.has(f.name)) return false;
    const [x, y] = [givenParam(a.params, f.name), givenParam(b.params, f.name)];
    return x !== undefined && y !== undefined && String(x).trim().toLowerCase() !== String(y).trim().toLowerCase();
  });
}

/** Symbols of one kind and tag by what their ratings make of them. */
function clusters(m: InternalModel, list: readonly Element[]): Element[][] {
  const out: Element[][] = [];
  const given = (e: Element) => Object.keys(e.params ?? {}).length;
  for (const e of [...list].sort((a, b) => given(b) - given(a))) {
    const same = out.find((c) => c.every((x) => !differs(m, x, e)));
    if (same) same.push(e);
    else out.push([e]);
  }
  return out;
}

/** The symbols of the drawing, put together to devices. */
function devices(d: DiagramFile, m: InternalModel): Element[][] {
  const all = [...m.elements.values()].map((r) => r.element).filter((e) => !NONE.has(e.kind) && !isContinuation(e.kind));
  const byId = new Map(all.map((e) => [e.id, e]));
  const out: Element[][] = [];
  const done = new Set<string>();
  const put = (ids: readonly string[], owned: readonly string[] = ids) => {
    const list = ids.flatMap((id) => (done.has(id) ? [] : (byId.get(id) ?? [])));
    if (list.length) out.push(list);
    for (const id of owned) done.add(id);
  };
  const circuit = isCircuitDiagram(d);
  const loose: Element[] = [];

  if (circuit) {
    for (const x of devicesOf(m, d.sheets)) {
      const contacts = x.contacts.map((c) => c.id);
      if (!x.clash) put([...x.operators, ...contacts]);
      else if (x.operators.length) {
        for (const id of x.operators) put([id]);
        for (const id of contacts) done.add(id);
      } else for (const id of contacts) put([id]);
    }
    const byTag = new Map<string, Element[]>();
    for (const e of all) {
      if (done.has(e.id)) continue;
      const tag = normalizeTag(e.name);
      if (tag && isContact(e.kind)) {
        loose.push(e);
        continue;
      }
      const key = !tag || ONE_BY_ONE.has(e.kind) ? `\u0000${e.id}` : `${PLC.test(e.kind) ? 'plc' : OPERATED_KINDS[e.kind] ? 'contacts' : e.kind}\u0000${tag}`;
      byTag.set(key, [...(byTag.get(key) ?? []), e]);
    }
    for (const [key, list] of byTag) for (const c of key.startsWith('plc\u0000') ? [list] : clusters(m, list)) put(c.map((e) => e.id));
  } else {
    for (const e of all) {
      if ((isContact(e.kind) || e.kind === 'relay-coil') && leadingTag(e.name)) loose.push(e);
      else put([e.id]);
    }
  }

  // To the device of their tag; those of none are one device by themselves.
  const owners = new Map<string, Element[][]>();
  const own = (list: Element[], by: (n: string | undefined) => string) => {
    if (NO_DEVICE.has(list[0].kind) || (LOAD_KINDS.has(list[0].kind) && !circuit)) return;
    const tag = by(list[0].name);
    if (tag) owners.set(tag, [...(owners.get(tag) ?? []), list]);
  };
  for (const list of out) own(list, circuit ? normalizeTag : leadingTag);
  const left = new Map<string, Element[]>();
  for (const e of loose) {
    const tag = leadingTag(e.name);
    const of = owners.get(normalizeTag(e.name)) ?? owners.get(tag);
    if (of) of[0].push(e);
    else left.set(tag, [...(left.get(tag) ?? []), e]);
  }
  for (const list of left.values()) {
    const coils = list.filter((e) => e.kind === 'relay-coil');
    if (coils.length < 2) out.push([...coils, ...list.filter((e) => e.kind !== 'relay-coil')]);
    // Two coils of one name are two relays; whose a contact is nobody knows.
    else out.push(...coils.map((e, i) => (i ? [e] : [e, ...list.filter((x) => x.kind !== 'relay-coil')])));
  }
  return out;
}

/** Devices of one kind that share a tag and cannot be the same: their ratings
 *  differ. On a circuit diagram, where the tag is what tells them apart. */
export function sameTagTwice(d: DiagramFile, m: InternalModel): { tag: string; ids: string[] }[] {
  if (!isCircuitDiagram(d)) return [];
  const byTag = new Map<string, Element[]>();
  for (const { element: e } of m.elements.values()) {
    const tag = normalizeTag(e.name);
    if (!tag || NONE.has(e.kind) || isContinuation(e.kind) || OPERATED_KINDS[e.kind] || OPERATOR_KINDS[e.kind] || PLC.test(e.kind) || /^terminal/.test(e.kind)) continue;
    const key = `${e.kind}\u0000${tag}`;
    byTag.set(key, [...(byTag.get(key) ?? []), e]);
  }
  return [...byTag.values()].flatMap((list) => {
    const parts = clusters(m, list);
    return parts.length > 1 ? [{ tag: oneLine(list[0].name?.split(/[\r\n]/)[0]), ids: parts.map((c) => c[0].id) }] : [];
  });
}

const HAND: ReadonlySet<string> = new Set(['push-button', 'push-button-break', 'limit-switch', 'limit-switch-break', 'emergency-stop', 'selector-switch', 'proximity-switch']);

/** What a device of these symbols is called and rated by. */
function deviceOf(d: DiagramFile, m: InternalModel, symbols: readonly Element[]): Piece {
  const defOf = (e: Element) => m.elements.get(e.id)?.libraryDef;
  const main = symbols.find((e) => formOf(e.kind) === 'main');
  const operator = symbols.find((e) => OPERATOR_KINDS[e.kind]);
  const contactsOnly = symbols.every((e) => OPERATED_KINDS[e.kind]);
  // A breaker or a drive with its contacts goes by itself.
  const host = symbols.find((e) => !OPERATED_KINDS[e.kind] && !OPERATOR_KINDS[e.kind]);
  const lead = host ?? operator ?? main ?? symbols[0];
  const byHand = isCircuitDiagram(d) ? HAND.has(lead.kind) : contactsOnly && !main && isActuatedTag(leadingTag(lead.name));
  let kind = lead.kind;
  let extra = '';
  if (main && (contactsOnly || operator?.kind === 'relay-coil')) {
    kind = 'contactor';
    extra = main.kind === 'contactor-3p' ? '3P' : main.kind === 'contactor-2p' ? '2P' : '';
  } else if (!byHand && (kind === 'relay-coil' || (contactsOnly && symbols.some((e) => normalizeTag(e.name))))) kind = 'relay';
  else if (kind === 'overload-relay-3p') kind = 'thermal-overload';
  else if (PLC.test(kind)) kind = 'plc';
  else if (byHand) {
    // One button may have several contacts, and is bought by them.
    const has: ContactCount = { no: 0, nc: 0, co: 0 };
    for (const e of symbols) {
      const form = formOf(e.kind);
      if (form && form !== 'main') has[form]++;
    }
    kind = HAND.has(kind) ? kind.replace(/-break$/, '') : /^s[a-z]?\d/.test(leadingTag(lead.name)) ? 'push-button' : kind;
    extra = countText(has);
  }
  // Ratings may be entered on any of the symbols; the coil or the main contact goes first.
  const params: Record<string, ParamValue> = {};
  const fields: LibraryParamField[] = [];
  for (const e of [lead, ...(main ? [main] : []), ...symbols]) {
    const own = fieldsForStandard(defOf(e)?.params ?? [], d.meta?.symbolStandard);
    for (const f of own) if (!fields.some((x) => x.name === f.name)) fields.push(f);
    for (const [k, v] of Object.entries(e.params ?? {})) if (givenParam(params, k) === undefined) params[k] = v;
  }
  const rating = ratingOf({ ...lead, params }, fields);
  if (rating) params[rating.name] = rating.value;
  const category = defOf(lead)?.category;
  const bar = lead.kind === 'busbar' || lead.kind === 'busduct';
  return {
    group: bar ? 'bar' : LOAD_KINDS.has(lead.kind) || category === 'load' ? 'load' : 'gear',
    kind: lead.kind === 'busbar' ? 'bus' : kind,
    spec: [specOf(fields, params), sizeInName({ ...lead, params }), extra].filter(Boolean).join(' '),
    ...(givenParam(params, 'color') !== undefined ? { color: String(params.color).trim().toLowerCase() } : {}),
    existing: symbols.some(isExisting),
    name: oneLine(symbols.map((e) => e.name).find((n) => n?.trim())),
    ids: symbols.map((e) => e.id),
    symbols: symbols.length,
  };
}

/** What a cable is for: the device of its circuit, else what it joins. */
export function cableNames(d: DiagramFile, m: InternalModel): (w: Wire) => string {
  const byWire = new Map<string, string>();
  for (const c of listCircuits(d, m)) for (const id of c.wireIds) if (!byWire.has(id)) byWire.set(id, c.device?.name ?? c.load ?? '');
  const nameOf = (end: string) => {
    const id = end.split('.')[0];
    return oneLine(m.elements.get(id)?.element.name ?? m.buses.get(id)?.bus.name);
  };
  return (w) => byWire.get(w.id) || [...new Set(w.ends.map(nameOf).filter(Boolean))].join(' / ');
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** Where one kind is used at several voltages, a piece for 10 kV is not one for
 *  400 V, and says so. Below 1 kV they are the same. */
function addVoltages(d: DiagramFile, m: InternalModel, pieces: readonly Piece[]): void {
  const ix = supplyIndex(d, m);
  const of = (p: Piece) => {
    const kind = m.elements.get(p.ids[0])?.element.kind ?? '';
    if (p.group !== 'gear' || (VOLTAGE_BOUNDARY_KINDS.has(kind) && kind !== 'ct')) return undefined;
    const kv = (ix.points.get(p.ids[0]) ?? []).flatMap((x) => ix.kvAt(x) ?? []);
    return kv.length ? Math.max(...kv) : undefined;
  };
  const kinds = new Map<string, { p: Piece; kv: number }[]>();
  for (const p of pieces) {
    const kv = of(p);
    if (kv) kinds.set(p.kind, [...(kinds.get(p.kind) ?? []), { p, kv }]);
  }
  for (const list of kinds.values()) {
    if (new Set(list.map(({ kv }) => (kv > 1 ? kv : 0))).size < 2) continue;
    for (const { p, kv } of list) if (kv > 1) p.kv = kv;
  }
}

export function materialList(d: DiagramFile, m: InternalModel): MaterialRow[] {
  const circuit = isCircuitDiagram(d);
  const pieces: Piece[] = devices(d, m).map((symbols) => deviceOf(d, m, symbols));
  if (!circuit) addVoltages(d, m, pieces);
  const names = cableNames(d, m);
  for (const run of cableRuns(d, m)) {
    pieces.push({ group: 'cable', kind: 'cable', spec: run.spec, name: names(run.wires[0]), ids: run.wires.map((w) => w.id), meters: run.meters, cable: true, ...(run.bothSides && { bothSides: true }), ...(run.coresOpen && { coresOpen: true }) });
  }
  if (!circuit) {
    const fields = fieldsForStandard([...(m.library.get('busbar')?.params ?? [])], d.meta?.symbolStandard);
    for (const { bus } of m.buses.values()) {
      pieces.push({ group: 'bar', kind: 'bus', spec: specOf(fields, bus.params ?? {}), name: oneLine(bus.name), ids: [bus.id], existing: isExisting(bus) });
    }
  }
  const boards = new Map(pieces.filter((p) => p.kind === 'panelboard' && normalizeTag(p.name)).map((p) => [normalizeTag(p.name), p]));
  for (const a of d.annotations ?? []) {
    if (a.type !== 'enclosure') continue;
    const board = boards.get(normalizeTag(a.name));
    if (board) board.ids.push(a.id);
    else pieces.push({ group: 'case', kind: 'enclosure', spec: '', name: oneLine(a.name), ids: [a.id], existing: isExisting({ name: a.name }) });
  }

  const rows = new Map<string, MaterialRow>();
  /** Symbols of each row. */
  const drawn = new Map<MaterialRow, number>();
  for (const p of pieces) {
    const group = p.existing ? 'existing' : p.group;
    const spec = [p.spec, p.kv && `${Number(p.kv.toPrecision(6))}kV`].filter(Boolean).join(' ');
    const key = [group, p.kind, p.cable ? plainCable(p.spec) : spec, p.color ?? ''].join('\u0000');
    let row = rows.get(key);
    if (!row) rows.set(key, (row = { key, group, kind: p.kind, spec, ...(p.color ? { color: p.color } : {}), count: 0, names: [], ids: [], ...(p.cable ? { meters: 0, noLength: 0 } : {}) }));
    row.count++;
    drawn.set(row, (drawn.get(row) ?? 0) + (p.symbols ?? 1));
    if (p.cable) {
      if (!p.spec) row.noSize = (row.noSize ?? 0) + 1;
      if (p.coresOpen) row.coresOpen = (row.coresOpen ?? 0) + 1;
      if (p.bothSides) row.bothSides = (row.bothSides ?? 0) + 1;
      if (p.meters === undefined) row.noLength!++;
      else row.meters = round(row.meters! + p.meters);
    }
    if (p.name && !row.names.includes(p.name)) row.names.push(p.name);
    row.ids.push(...p.ids);
  }
  // By kind as they come on the drawing, and within a kind by rating.
  const list = [...rows.values()];
  for (const r of list) if (drawn.get(r)! > r.count) r.places = drawn.get(r);
  const first = new Map<string, number>();
  list.forEach((r, i) => first.has(r.kind) || first.set(r.kind, i));
  return list.sort(
    (a, b) =>
      MATERIAL_GROUPS.indexOf(a.group) - MATERIAL_GROUPS.indexOf(b.group) ||
      first.get(a.kind)! - first.get(b.kind)! ||
      a.spec.localeCompare(b.spec, 'en', { numeric: true }),
  );
}
