/** Everything the table does to the drawing. Each is one undo step. */

import { compile } from '../../compiler/compile';
import type { InternalModel } from '../../compiler/internal-model';
import { healthFor } from '../../health/use-health';
import { t, useLocale, type Locale, type useT } from '../../i18n';
import { troubleText } from '../../lib/circuit-trouble';
import { addCircuits, boardSupply, phasesForLoad, type AddedCircuit, type AddedCircuits, type BoardSupply, type NotAdded } from '../../lib/add-circuits';
import { onLargerPaper, onNextSheets, type MadeRoom, type RoomWay } from '../../lib/more-room';
import { gapText, roomLabel, roomText } from '../feeder/room-said';
import { autoParamsOf, setAutoParams } from '../../lib/auto-params';
import { givenParam } from '../../lib/param-labels';
import { listCircuits, shownName, type Circuit } from '../../lib/circuit-list';
import { busbarsOf, matchBoards, type BusbarChoice } from '../../lib/paste-boards';
import { phaseNames } from '../../lib/phases';
import { supplyIndex } from '../../lib/supply-graph';
import { isAutoWord } from '../../lib/cell-text';
import { ownHeader, readHeader, type PasteField } from '../../lib/table-headers';
import { eachBy, isAside, readGrid, readRows, readTable, spreadCounts, unused, type PastedRow, type PasteTable } from '../../lib/table-paste';
import { sentences } from '../../lib/utils';
import type { DiagramFile, Element, ParamValue, Wire } from '../../model';
import { useEditorStore } from '../../store';
import { watchBoard } from '../../store/circuit-draft';
import { useTableView, type Ask, type RoomAct, type SaidList } from '../../store/table-view';
import { cableOfText, COLUMNS, COMPUTED, editCells, tableRows, type CellEdit, type Column, type Refused, type TableRow } from './cells';

const localeNow = (): Locale => useLocale.getState().locale;

let last: { d: DiagramFile; m: InternalModel; locale: Locale; circuits: Circuit[]; rows: TableRow[] } | undefined;
/** The rows of the whole drawing: worked out once, for the table and its card. */
export function rowsNow(d: DiagramFile, m: InternalModel): { circuits: Circuit[]; rows: TableRow[] } {
  const locale = localeNow();
  if (last?.d === d && last.m === m && last.locale === locale) return last;
  const circuits = listCircuits(d, m, healthFor(d, m).issues);
  const rows = tableRows(d, m, circuits, { three: t('tbl.three'), single: t('tbl.one'), twoLines: t('feed.twoLines'), none: t('circ.rcdNone') });
  last = { d, m, locale, circuits, rows };
  return last;
}

export const say = (said: string | null, room: readonly RoomAct[] = []): void => useTableView.setState({ said, room });

export const columnName = (col: Column): string => t(COLUMN_LABEL[col]);
export const COLUMN_LABEL = {
  name: 'tbl.circuit',
  load: 'circ.load',
  power: 'circ.power',
  demand: 'tbl.demand',
  phase: 'circ.phase',
  breaker: 'circ.breaker',
  rcd: 'tbl.rcd',
  cable: 'circ.cable',
  length: 'circ.length',
  current: 'circ.current',
  ampacity: 'tbl.ampacity',
  drop: 'feed.drop',
  limit: 'tbl.limit',
  check: 'tbl.check',
} as const satisfies Record<Column, string>;
export const COLUMN_UNIT: Partial<Record<Column, string>> = { power: 'kW', length: 'm', current: 'A', ampacity: 'A', drop: '%', limit: '%' };

/** In words, what of an edit was not made. */
export function refusals(refused: readonly Refused[]): string | null {
  if (!refused.length) return null;
  const { rows } = rowsNow(useEditorStore.getState().diagram, useEditorStore.getState().internal);
  const sep = t('feed.sep');
  const list = (all: readonly Refused[], of: (r: Refused) => string) => {
    const each = [...new Set(all.map(of))];
    return each.slice(0, 6).join(sep) + (each.length > 6 ? ' …' : '');
  };
  const unread = refused.filter((r) => r.why === 'unread' && !r.either);
  const either = refused.find((r) => r.either);
  const nowhere = refused.filter((r) => r.why === 'noPlace');
  const several = refused.filter((r) => r.why === 'several');
  const pieces = refused.filter((r) => r.why === 'pieces');
  const twice = refused.filter((r) => r.why === 'twice');
  const computed = refused.filter((r) => r.why === 'computed');
  const at = (r: Refused) => `${rows.find((x) => x.id === r.id)?.cells.name || r.id} ${columnName(r.col)}`;
  return sentences([
    unread.length > 0 && t('tbl.notRead', { list: list(unread, (r) => `${columnName(r.col)} ${r.text}`) }),
    either && t('tbl.either', { text: either.text, a: either.either![0], b: either.either![1] }),
    nowhere.length > 0 && t('tbl.noPlace', { list: list(nowhere, at) }),
    several.length > 0 && t('tbl.several', { list: list(several, at) }),
    pieces.length > 0 && t('tbl.pieces', { list: list(pieces, at) }),
    twice.length > 0 && t('tbl.twice', { list: list(twice, (r) => r.text) }),
    computed.length > 0 && t('tbl.computed', { list: list(computed, (r) => columnName(r.col)) }),
  ]);
}

/** What the drawing check has to say of a circuit. */
export interface RowIssues {
  /** In full. */
  text: string;
  /** The first of them in a few words. */
  short: string;
  n: number;
}
export interface RowCheck {
  /** In full, all of it. */
  text: string;
  /** For the narrow column: the first fault. */
  short: string;
  /** So many more. */
  more: number;
  bad: boolean;
  /** Another breaker or cable may put it right. */
  fixable: boolean;
}

/** What the check says of a circuit: the breaker and the cable by the sizing
 *  tables, which there is a way out of, then the drawing check. "Fine" only
 *  when all of it was looked at. */
export function checkOf(tr: ReturnType<typeof useT>, row: TableRow, issues: RowIssues | null): RowCheck {
  const one = (text: string, bad: boolean): RowCheck => ({ text, short: text, more: 0, bad, fixable: false });
  const wrong = row.wrong.map((w) => troubleText([w], tr));
  if (row.trouble.length && !row.accepted) {
    return { text: sentences([...wrong, issues?.text]), short: tr(`fault.${row.wrong[0].sort}`), more: wrong.length - 1 + (issues?.n ?? 0), bad: true, fixable: true };
  }
  if (issues) return { text: issues.text, short: issues.short, more: issues.n - 1, bad: true, fixable: false };
  if (row.trouble.length) {
    const own = tr('health.sectionDismissed');
    return { ...one(`${own}${tr('handin.colon')}${sentences(wrong)}`, false), short: `${own}${tr('handin.colon')}${tr(`fault.${row.wrong[0].sort}`)}` };
  }
  if (row.red.has('demand')) return one(tr('feed.factorUnread'), true);
  const lack = row.unchecked;
  // Nothing to say of it.
  if (lack === 'noUse') return one('', false);
  return one(!lack ? tr('tbl.fine') : lack === 'power' ? tr('feed.noPowerShort') : lack === 'length' ? tr('tbl.part.length') : lack === 'noLoad' ? tr('trace.noLoad') : tr(`tbl.lacks.${lack}`), false);
}

/** Write cells: one undo step for all of them. What was refused comes back. */
export function writeCells(edits: readonly CellEdit[]): Refused[] {
  const { diagram, internal, dispatch, readOnly } = useEditorStore.getState();
  if (readOnly || !edits.length) return [];
  const { circuits } = rowsNow(diagram, internal);
  const made = editCells(diagram, internal, circuits, edits, localeNow());
  if (made.buses.length) {
    dispatch((d) => (d === diagram ? made : editCells(d, internal, circuits, edits, localeNow(), diagram)).diagram);
    watchBoard(made.buses[made.buses.length - 1]);
  }
  return made.refused;
}

/** Take circuits off the drawing, in one undo step. */
export function removeRows(ids: readonly string[]): void {
  const st = useEditorStore.getState();
  if (st.readOnly) return;
  const { circuits } = rowsNow(st.diagram, st.internal);
  const gone = circuits.filter((c) => ids.includes(c.id));
  if (!gone.length) return;
  st.setSelection([...new Set(gone.flatMap((c) => c.ids))]);
  st.deleteSelection();
  const { diagram } = useEditorStore.getState();
  if (diagram === st.diagram) return;
  useTableView.setState({ rows: [], at: null, from: null, said: null, fresh: { diagram, ids: [], text: gone.length === 1 ? t('tbl.removedOne') : t('tbl.removed', { n: gone.length }) } });
}

/** Where circuits go on from a busbar: its supply and the names of its phases. */
function boardOf(busId: string | undefined) {
  const { diagram, internal } = useEditorStore.getState();
  if (!busId || !internal.buses.has(busId)) return { supply: { high: false, dc: false } as BoardSupply, names: ['L1', 'L2', 'L3'] as readonly string[] };
  const ix = supplyIndex(diagram, internal);
  const used = ix.circuits.flatMap((c) => (c.busId === busId && c.device ? [givenParam(internal.elements.get(c.device.id)?.element.params, 'phase')] : []));
  return { supply: boardSupply(ix, busId), names: phaseNames(diagram, internal.buses.get(busId)?.bus, used.map((x) => (x === undefined ? undefined : String(x)))) };
}
const isAnsi = () => useEditorStore.getState().diagram.meta?.symbolStandard === 'ansi';

const rowsOn = (table: PasteTable, busId: string | undefined): PastedRow[] => {
  const { supply, names } = boardOf(busId);
  return readRows(table, supply, names, localeNow(), isAnsi());
};

/** A board the list names. */
export interface AskedBoard {
  name: string;
  /** Null: its rows are left out. Undefined: nobody knows yet. */
  to: string | null | undefined;
}
export interface AskRows {
  rows: PastedRow[];
  /** The busbar of each row, by its place. */
  to: (string | null | undefined)[];
  boards: AskedBoard[];
}

/** The rows of a list, each read for the busbar it goes to. */
export function rowsOfAsk(ask: Pick<Ask, 'table' | 'busId' | 'boards'>): AskRows {
  const { diagram, internal } = useEditorStore.getState();
  const first = rowsOn(ask.table, ask.busId);
  const named = [...new Set(first.flatMap((r) => r.board ?? []))];
  if (!named.length) return { rows: first, to: first.map(() => ask.busId), boards: [] };
  const found = matchBoards(diagram, internal, named);
  const boards = named.map((name): AskedBoard => {
    const said = ask.boards && Object.hasOwn(ask.boards, name) ? ask.boards[name] : undefined;
    return { name, to: said === null || (said && internal.buses.has(said)) ? said : found.get(name) };
  });
  const by = new Map(boards.map((b) => [b.name, b.to]));
  const to = first.map((r) => (r.board ? by.get(r.board) : ask.busId));
  const read = new Map<string, PastedRow[]>(ask.busId ? [[ask.busId, first]] : []);
  for (const id of to) if (id && !read.has(id)) read.set(id, rowsOn(ask.table, id));
  return { rows: first.map((r) => read.get(to[r.at] ?? '')?.[r.at] ?? r), to, boards };
}

/** The busbars of the drawing by name, with the sheet where there are several. */
export function busbarNames(): (BusbarChoice & { text: string })[] {
  const { diagram, internal } = useEditorStore.getState();
  return busbarsOf(diagram, internal).map((b) => ({ ...b, text: b.sheet === undefined ? b.name : `${b.name} (${t('sheet.nameN', { n: b.sheet })})` }));
}

/** Whether a row stays off the drawing: as the user says, else a total or a
 *  heading does. */
export const isOff = (ask: Pick<Ask, 'off' | 'on'>, r: PastedRow): boolean => ask.off.includes(r.at) || (isAside(r) && !ask.on?.includes(r.at));

/** What is still to be decided before anything is pasted. */
export const mustDecide = (rows: readonly PastedRow[]): boolean => rows.some((r) => r.doubts.some((d) => d.must));

/** Cells from a spreadsheet as circuits at the end of a busbar. A list from
 *  elsewhere is always looked at first; `own`: it was copied from this table. */
export function pasteCircuits(from: string | string[][], busId: string | undefined, source?: string, own = false): void {
  const grid = typeof from === 'string' ? readGrid(from, true) : from;
  if (!grid.length) return;
  const table = readTable(grid, localeNow(), isAnsi(), own);
  const { rows, boards } = rowsOfAsk({ table, busId });
  if (rows.every(isAside)) return say(t('tbl.nothing'));
  const ask: Ask = { table, busId, ...(source ? { from: source } : {}), off: [] };
  if (own && busId && !boards.length) takeAsk(ask);
  else useTableView.setState({ ask, said: null, fresh: null });
}

/** The rows of a paste, as they were decided, on the drawing. `way`: making
 *  room for them first where they need it. */
export function takeAsk(ask: Ask, way?: RoomWay): void {
  const { diagram: before, internal } = useEditorStore.getState();
  if (ask.busId && !internal.buses.has(ask.busId)) return say(t('tbl.busGone'));
  const { rows: read, to, boards } = rowsOfAsk(ask);
  const kept = read.filter((r) => !isOff(ask, r) && to[r.at] !== null);
  const each = ask.each ?? eachBy(ask.table, kept);
  if (kept.some((r) => r.board && !to[r.at]) || mustDecide(kept) || !each) return;
  const rows = spreadCounts(kept, each);
  if (!rows.length) return;
  const on = new Map<string | undefined, PastedRow[]>();
  for (const r of rows) {
    const id = to[r.at] ?? undefined;
    on.set(id, [...(on.get(id) ?? []), r]);
  }
  const groups = [...on].map(([busId, rows]) => ({ busId, rows }));
  const done = addRows(groups, boards.length > 0, way);
  const names = boards.length ? new Map(busbarNames().map((b) => [b.id, b.text])) : undefined;
  if ('error' in done) {
    // Where nothing fits the second sentence says it all.
    const where = names && done.busId && `${names.get(done.busId)}${t('handin.colon')}`;
    const room = done.error === 'no-room' ? roomActs(groups, boards.length > 0, (w) => takeAsk(ask, w)) : [];
    const first = rows.length > 1 && done.fits > 0 && t('tbl.noRoom', { k: done.fits, n: rows.length });
    say(done.error === 'no-bus' ? t('circ.noBus') : (where ?? '') + sentences([first, room.length ? !first && t('room.full') : t(before.sheets?.length ? 'feed.noRoom' : 'feed.noRoomBus')]), room);
    return;
  }
  const high = [...on.keys()].some((id) => boardOf(id).supply.high);
  const lists: SaidList[] = [
    { key: 'tbl.onBoards', items: names ? [...on].map(([id, own]) => {
      const to = names.get(id!) ?? id!;
      const from = [...new Set(own.flatMap((r) => r.board ?? []))].filter((x) => x !== to);
      return `${from.length ? `\u2068${from.join(t('feed.sep'))}\u2069 → ` : ''}\u2068${to}\u2069: ${own.length}`;
    }) : [] },
    ...done.said,
    { key: 'tbl.leftOpen', items: kept.flatMap((r) => r.unread.filter((i) => !(ask.table.columns[i].field === 'breaker' && r.circuit.breaker !== undefined)).map((i) => `${r.tag ?? r.circuit.name ?? r.at + 1} ${ask.table.columns[i].title} ${ask.table.rows[r.at][i]}`.replace(/\s+/g, ' '))) },
    { key: 'tbl.renamed', items: done.renamed },
    // What the drawing has no place for first.
    { key: 'tbl.notUsed', items: [...new Set([...done.noPlace, ...unused(ask.table, read, new Set(kept.map((r) => r.at)))])] },
  ];
  const n = rows.length;
  // Nothing is said to be chosen that the list gave itself.
  const chosen = !done.auto ? '' : done.open ? t('tbl.chosenPart', { k: done.open }) : t(done.byHand ? 'tbl.chosenRest' : 'tbl.chosen');
  useTableView.setState({
    ask: null,
    said: null,
    room: [],
    fresh: {
      diagram: useEditorStore.getState().diagram,
      ids: done.ids,
      ask,
      lists: lists.filter((l) => l.items.length),
      text: sentences([
        [n === 1 ? t(ask.from ? 'tbl.pastedOneFrom' : 'tbl.pastedOne', { from: ask.from ?? '' }) : ask.from ? t('tbl.pastedFrom', { from: ask.from, n }) : t('tbl.pasted', { n }), high ? '' : chosen].filter(Boolean).join(t('feed.sep')) + t('tbl.stop'),
        high && t('feed.highNote'),
        rows.some((r) => r.va) && t('tbl.fromVA'),
        done.where,
      ]),
    },
  });
}

/** One circuit from a typed line. `after`: once it is there, which may be only
 *  after room was made for it. */
export function addTyped(row: PastedRow, busId: string, after: () => void, way?: RoomWay): void {
  const groups = [{ busId, rows: [row] }];
  const done = addRows(groups, false, way);
  if ('error' in done) {
    const room = done.error === 'no-room' ? roomActs(groups, false, (w) => addTyped(row, busId, after, w)) : [];
    return say(t(done.error === 'no-bus' ? 'circ.noBus' : room.length ? 'room.full' : useEditorStore.getState().diagram.sheets?.length ? 'feed.noRoom' : 'feed.noRoomBus'), room);
  }
  after();
  const { diagram, internal } = useEditorStore.getState();
  const name = rowsNow(diagram, internal).rows.find((r) => r.id === done.ids[0])?.cells.name ?? '';
  const { high } = boardOf(busId).supply;
  useTableView.setState({
    said: null,
    room: [],
    fresh: { diagram, ids: done.ids, lists: done.said, text: sentences([t('tbl.added', { name }), high ? t('feed.highNote') : done.open > 0 && t('tbl.chosenPart', { k: 1 }) + t('tbl.stop'), done.where]) },
  });
}

interface Added {
  ids: string[];
  /** Circuits whose breaker or cable is still open. */
  open: number;
  /** One of the two was worked out; one of them was given. */
  auto: boolean;
  byHand: boolean;
  /** "W1 → W3": the number was taken. */
  renamed: string[];
  /** Titles of what the new circuits have no device for. */
  noPlace: string[];
  /** Residual current: what came from the circuit beside, and the breakers
   *  that have one because the list says so. */
  said: SaidList[];
  /** Where they went, if not simply to the end of the busbar. */
  where: string;
}

/** What the rows are called: as the list has it. A number that is taken, and a
 *  row without one, go on in the way the list counts. Undefined: the drawing's
 *  own next number. */
export function tagsFor(rows: readonly { tag?: string }[], taken: ReadonlySet<string>): (string | undefined)[] {
  const used = new Set([...taken, ...rows.flatMap((r) => r.tag ?? [])]);
  const given = new Set(taken);
  const parts = (tag: string | undefined) => /^((?:[^,;/~～]*\D)?)(\d+)$/u.exec(tag ?? '');
  let scheme = rows.map((r) => parts(r.tag)).find(Boolean) ?? null;
  return rows.map(({ tag }) => {
    scheme = parts(tag) ?? scheme;
    if (tag && !given.has(tag)) {
      given.add(tag);
      return tag;
    }
    if (!scheme) return undefined;
    const [, prefix, digits] = scheme;
    const highest = Math.max(...[...used].map((x) => (x.startsWith(prefix) && /^\d+$/.test(x.slice(prefix.length)) ? Number(x.slice(prefix.length)) : 0)));
    const next = prefix + String(highest + 1).padStart(digits.length, '0');
    used.add(next);
    given.add(next);
    return next;
  });
}

interface Group {
  busId: string | undefined;
  rows: readonly PastedRow[];
}

type Made = { deviceId: string; row: PastedRow; tag: string | undefined; rcbo: boolean; usual: string; like: string }[];
type Refusal = { error: NotAdded; fits: number; busId?: string };
interface Planned {
  diagram: DiagramFile;
  made: Made;
  noPlace: Set<string>;
  /** Busbars room was made for. */
  rooms: MadeRoom<AddedCircuits>[];
  /** Devices some of them stand before, for want of room at the end. */
  gaps: string[];
}

/** Ways to make room for all of them, each tried out before it is offered. */
const roomActs = (groups: readonly Group[], perBoard: boolean, take: (way: RoomWay) => void): RoomAct[] =>
  (['larger', 'sheet'] as const).flatMap((way) => {
    const plan = planRows(groups, perBoard, way);
    return 'error' in plan || !plan.rooms.length ? [] : [{ label: roomLabel(t, plan.rooms), take: () => take(way) }];
  });

/** All of them, or none. `perBoard`: circuits are counted on each board for
 *  itself, so W1 may be there twice. */
function planRows(groups: readonly Group[], perBoard: boolean, way?: RoomWay): Planned | Refusal {
  const { diagram, internal } = useEditorStore.getState();
  let [d, m] = [diagram, internal];
  const noPlace = new Set<string>();
  const made: Made = [];
  const rooms: Planned['rooms'] = [];
  const gaps: string[] = [];
  for (const { busId, rows } of groups) {
    if (d !== diagram) m = compile(d);
    const taken = perBoard
      ? supplyIndex(d, m).circuits.flatMap((c) => (c.busId === busId && c.device ? [shownName(m.elements.get(c.device.id)!.element)] : []))
      : [...d.elements, ...(d.buses ?? [])].map((e) => shownName(e));
    const tags = tagsFor(rows, new Set(taken));
    let plan = addTo(d, m, busId, rows, tags, noPlace);
    if (way && busId && plan.failed.some((f) => f.why === 'no-room')) {
      const room = addTo(d, m, busId, rows, tags, noPlace, way);
      if (room.room) rooms.push(room.room);
      plan = room;
    }
    if (plan.failed.length) return { error: plan.failed[0].why, fits: plan.added.length, ...(busId ? { busId } : {}) };
    const byId = new Map(plan.diagram.elements.map((e) => [e.id, e]));
    for (const a of plan.added) {
      const [row, device] = [rows[a.row], byId.get(a.deviceId)!];
      if (a.before) gaps.push(a.before);
      // What the row does not say of the residual current came from beside it.
      const { IDn, rcdType } = device.params ?? {};
      made.push({
        deviceId: a.deviceId,
        row,
        tag: tags[a.row],
        rcbo: !!a.rcbo,
        usual: a.usual ? rcdText(a.usual.mA, a.usual.type) : '',
        like: row.open.includes('rcd') || row.noRcd || a.usual ? '' : rcdText(row.rcd?.mA === undefined ? IDn : undefined, row.rcd?.type === undefined ? rcdType : undefined),
      });
    }
    d = plan.diagram;
  }
  return { diagram: d, made, noPlace, rooms, gaps };
}

/** The same on the drawing, in one step. */
function addRows(groups: readonly Group[], perBoard = false, way?: RoomWay): Added | Refusal {
  const plan = planRows(groups, perBoard, way);
  if ('error' in plan) return plan;
  const { made, noPlace } = plan;
  useEditorStore.getState().dispatch(() => plan.diagram);

  const now = useEditorStore.getState();
  const all = rowsNow(now.diagram, now.internal).rows;
  const rowOf = new Map(all.flatMap((r) => r.circuit.ids.map((id) => [id, r] as const)));
  const mine = made.flatMap((x) => rowOf.get(x.deviceId) ?? []);
  const nameOf = (x: (typeof made)[number]) => rowOf.get(x.deviceId)?.cells.name ?? x.tag ?? '';
  const bus = groups[groups.length - 1].busId ?? mine[0]?.busId;
  if (bus) watchBoard(bus);
  const like = [...new Set(made.map((x) => x.like))];
  const said: SaidList[] = [
    { key: 'tbl.rcdDevice', items: made.flatMap((x) => (x.rcbo ? [`${nameOf(x)} ${rcdText(x.row.rcd?.mA, x.row.rcd?.type)}`] : [])) },
    { key: 'tbl.rcdUsual', items: made.flatMap((x) => (x.usual ? [`${nameOf(x)} ${x.usual}`] : [])) },
    // One value for all of them is said once.
    { key: 'tbl.rcdLike', items: like.length === 1 ? like.filter(Boolean) : made.flatMap((x) => (x.like ? [`${nameOf(x)} ${x.like}`] : [])) },
  ];
  return {
    ids: mine.map((r) => r.id),
    open: mine.filter((r) => !r.cells.breaker || !r.cells.cable).length,
    auto: mine.some((r) => (r.auto.has('breaker') && r.cells.breaker) || (r.auto.has('cable') && r.cells.cable)) || mine.some((r) => !r.cells.breaker || !r.cells.cable),
    byHand: made.some(({ row: r }) => r.circuit.breaker !== undefined || r.circuit.size),
    renamed: made.flatMap((x) => (x.row.tag && x.tag !== x.row.tag ? [`\u2068${x.row.tag}\u2069 → \u2068${x.tag ?? nameOf(x)}\u2069`] : [])),
    noPlace: [...noPlace],
    said: said.filter((l) => l.items.length),
    where: sentences([roomText(t, plan.rooms), gapText(t, plan.gaps)]),
  };
}

/** "30 mA, type A" */
const rcdText = (mA: ParamValue | undefined, type: ParamValue | undefined): string =>
  [mA !== undefined && `${mA} mA`, type && t('tbl.rcdType', { type: String(type) })].filter(Boolean).join(' ');

/** The rows at the end of one busbar, on `d`. */
function addTo(d: DiagramFile, m: InternalModel, busId: string | undefined, rows: readonly PastedRow[], tags: readonly (string | undefined)[], noPlace: Set<string>, way?: RoomWay): AddedCircuits & { room?: MadeRoom<AddedCircuits> } {
  const field = (kind: string, name: string) => m.library.get(kind)?.params?.some((f) => f.name === name);
  /** What `addCircuits` does not write itself. */
  const finish = (drawn: DiagramFile, added: readonly AddedCircuit[]): DiagramFile => {
    const elements = new Map<string, (e: Element) => Element>();
    const wires = new Map<string, (w: Wire) => Wire>();
    const without = <O extends Element | Wire>(o: O, names: readonly string[]): O => setAutoParams(o, autoParamsOf(o).filter((x) => !names.includes(x)));
    const kinds = new Map(drawn.elements.map((e) => [e.id, e.kind]));
    for (const a of added) {
      const r = rows[a.row];
      const [device, load] = [kinds.get(a.deviceId)!, kinds.get(a.loadId)!];
      if ((r.rcd?.mA !== undefined && !field(device, 'IDn')) || (r.rcd?.type && !field(device, 'rcdType'))) noPlace.add(columnName('rcd'));
      elements.set(a.deviceId, (e) => {
        const next = tags[a.row] && tags[a.row] !== shownName(e) ? { ...e, name: tags[a.row] } : e;
        return r.open.includes('breaker') ? without(next, ['In', 'tripCurve']) : next;
      });
      if (r.demand !== undefined && r.demand !== 1) {
        if (field(load, 'demand')) elements.set(a.loadId, (e) => ({ ...e, params: { ...e.params, demand: r.demand! } }));
        else noPlace.add(columnName('demand'));
      }
      wires.set(a.wireId, (w) => (r.open.includes('cable') ? without(w, ['size']) : w));
    }
    return { ...drawn, elements: drawn.elements.map((e) => elements.get(e.id)?.(e) ?? e), wires: drawn.wires?.map((w) => wires.get(w.id)?.(w) ?? w) };
  };
  const { supply } = boardOf(busId);
  /** A spare that says nothing of its phases does not get those of its neighbour. */
  const open = (r: PastedRow) => r.open.includes('phase') || (!!supply.kv && !supply.high && !supply.dc && !phasesForLoad({ ...r.circuit, kind: r.circuit.kind ?? 'load' }, supply, isAnsi()));
  const given = rows.map((r) => ({
    ...r.circuit,
    ...(open(r) ? { openPhases: true as const } : {}),
    ...(r.noRcd ? { rcd: { none: true as const } } : r.open.includes('rcd') ? { rcd: {} } : r.rcd ? { rcd: { mA: r.rcd.mA, type: r.rcd.type } } : {}),
  }));
  // The earthing conductor of an American cable goes by the breaker.
  const opts = { finish, unsized: !isAnsi() };
  const larger = (x: DiagramFile, model: InternalModel, bus: string) => {
    const all = addCircuits(x, model, bus, given, { ...opts, untilFull: true });
    return all.failed.length ? { error: all.failed[0].why } : all;
  };
  const room = !way ? undefined : (way === 'larger' ? onLargerPaper(d, m, busId!, larger) : onNextSheets(d, m, busId!, given, opts)) ?? undefined;
  const plan = room ? { ...room.done, room } : addCircuits(d, m, busId, given, opts);
  if (plan.failed.length) return plan;
  // "2.5" is written out as "3G2.5" once the phases and the breaker are known.
  const made = new Map(plan.diagram.elements.map((e) => [e.id, e]));
  const sizes = new Map(plan.added.flatMap((a) => (rows[a.row].circuit.size ? [[a.wireId, cableOfText(rows[a.row].circuit.size!, plan.diagram, made.get(a.deviceId), made.get(a.loadId))] as const] : [])));
  return sizes.size ? { ...plan, diagram: { ...plan.diagram, wires: plan.diagram.wires!.map((w) => (sizes.has(w.id) ? { ...w, params: { ...w.params, size: sizes.get(w.id)! } } : w)) } } : plan;
}

// ── copied ───────────────────────────────────────────────────────────────

/** Marked rows as text this table and any spreadsheet can read. Whole circuits
 *  have their header. */
export function copyText(rows: readonly TableRow[], columns: readonly Column[], header: boolean, verdict: (r: TableRow) => string): string {
  const quote = (s: string) => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = rows.map((r) => columns.map((c) => quote(c === 'check' ? verdict(r) : r.cells[c])).join('\t'));
  const head = columns.map((c) => (COLUMN_UNIT[c] ? `${columnName(c)} ${COLUMN_UNIT[c]}` : columnName(c))).join('\t');
  return (header ? [head, ...lines] : lines).join('\n');
}

/** What only this table knows of the cells it copied. */
interface Mine {
  columns: Column[];
  /** Whole circuits, with a header. */
  whole: boolean;
  /** Those kept up to date by the editor: "row.column". */
  auto: string[];
}
const MARK = 'data-circuits';
/** The last copy: some ways to paste only hand over the text. */
let copied: { text: string; mine: Mine } | undefined;

/** The same cells as a table for spreadsheets, and for this one what is worked
 *  out in them. */
export function copyHtml(text: string, rows: readonly TableRow[], columns: readonly Column[], whole: boolean): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const mine: Mine = { columns: [...columns], whole, auto: rows.flatMap((r, i) => columns.flatMap((c, k) => (r.auto.has(c) ? [`${i}.${k}`] : []))) };
  copied = { text, mine };
  const lines = readGrid(text).map((r) => `<tr>${columns.map((_, k) => `<td>${esc(r[k] ?? '')}</td>`).join('')}</tr>`);
  return `<table ${MARK}="${esc(JSON.stringify(mine))}">${lines.join('')}</table>`;
}

function mineIn(html: string): Mine | null {
  const m = new RegExp(`${MARK}="([^"]*)"`).exec(html);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) as Mine;
    return Array.isArray(v.columns) && v.columns.every((c) => (COLUMNS as readonly string[]).includes(c)) && Array.isArray(v.auto) ? { ...v, whole: v.whole === true } : null;
  } catch {
    return null;
  }
}

/** Copied cells: what they are, as far as they say so themselves. */
export interface Clip {
  /** With "Auto" in the place of what the editor had worked out. */
  body: string[][];
  /** The columns of the table they belong to, by their header or because they
   *  were copied here. Null: they do not say. */
  columns: (Column | null)[] | null;
  /** The header that says so. */
  header: string[] | null;
  /** It has a header of another list: it is one, and nothing to write over cells. */
  list: boolean;
  /** Copied from this table, by the mark it leaves. */
  own: boolean;
  /** All of it as it was copied, set in as it was. */
  whole: string[][];
}

const ofKey = (key: string) => (Object.keys(COLUMN_LABEL) as Column[]).find((c) => COLUMN_LABEL[c] === key) ?? null;
/** Other lists: the column of the table a header means, and its unit. */
const OF_FIELD: Partial<Record<PasteField, [Column, string]>> = {
  name: ['name', ''], load: ['load', ''], power: ['power', ''], powerW: ['power', ' W'], hp: ['power', ' hp'], demand: ['demand', ''], phase: ['phase', ''],
  breaker: ['breaker', ''], rcd: ['rcd', ''], cable: ['cable', ''], length: ['length', ''], feet: ['length', ' ft'],
};

export function readClip(text: string, html: string): Clip {
  const grid = readGrid(text);
  const mine = mineIn(html) ?? (copied && copied.text === text.replace(/\r\n/g, '\n') ? copied.mine : null);
  const own = grid.length ? ownHeader(grid[0]) : null;
  const rest = { own: !!mine, whole: readGrid(text, true) };
  const auto = new Set(mine?.auto);
  const automatic = (body: string[][]) => (auto.size ? body.map((r, i) => r.map((c, k) => (auto.has(`${i}.${k}`) ? t('feed.auto') : c))) : body);
  if (own) return { body: automatic(grid.slice(1)), columns: own.map(ofKey), header: grid[0], list: false, ...rest };
  if (mine && grid.every((r) => r.length <= mine.columns.length)) return { body: automatic(grid), columns: mine.columns, header: null, list: false, ...rest };
  // One column of another list, under its title.
  const head = grid.length > 1 && grid[0].length === 1 ? readHeader(grid[0][0], isAnsi()) : null;
  const to = head?.sure && !/\d/.test(grid[0][0]) ? OF_FIELD[head.field] : undefined;
  if (to) return { body: grid.slice(1).map(([c]) => [/^[\d.,\s]+$/.test(c) ? c + to[1] : c]), columns: [to[0]], header: grid[0], list: false, ...rest };
  return { body: grid, columns: null, header: null, list: grid.length > 1 && readTable(grid, localeNow(), isAnsi()).header, ...rest };
}

/** A line of copied cells over a circuit: by the columns they say they are.
 *  What is worked out is worked out again. */
export const writeRow = (row: TableRow, cells: readonly string[], columns: readonly (Column | null)[]): CellEdit[] =>
  columns.flatMap((col, k) => {
    const text = cells[k] ?? '';
    return !col || COMPUTED.has(col) || row.cells[col as Exclude<Column, 'check'>] === text ? [] : [{ id: row.id, col, text }];
  });

/** Lines without a header over as many circuits, from the first column on: only
 *  when every cell can be read as what its column has, and one of them is more
 *  than words. */
export function fitsColumns(body: readonly string[][], rows: readonly TableRow[], columns: readonly Column[]): boolean {
  const w = Math.max(...body.map((r) => r.length));
  if (body.length !== rows.length || w > columns.length || w < 2) return false;
  const { diagram, internal } = useEditorStore.getState();
  const edits = rows.flatMap((r, i) => writeRow(r, body[i], columns.slice(0, w)));
  const { refused } = editCells(diagram, internal, rowsNow(diagram, internal).circuits, edits, localeNow());
  const figures = columns.slice(0, w).some((c, k) => c !== 'name' && c !== 'load' && !COMPUTED.has(c) && body.some((r) => r[k] && !isAutoWord(r[k])));
  return figures && refused.every((r) => r.why === 'twice');
}

/** Cells written over by copied ones, from `from` on; one cell fills them all.
 *  Null when they reach beyond the table. */
export function overwriteWith(grid: readonly string[][], rows: readonly TableRow[], columns: readonly Column[], range: { r0: number; r1: number; c0: number; c1: number }): CellEdit[] | null {
  const [h, w] = [grid.length, Math.max(...grid.map((r) => r.length))];
  const [rh, rw] = [range.r1 - range.r0 + 1, range.c1 - range.c0 + 1];
  // As often as it fits, as in a spreadsheet; else once.
  const [nh, nw] = [rh % h === 0 ? rh : h, rw % w === 0 ? rw : w];
  if (range.r0 + nh > rows.length || range.c0 + nw > columns.length) return null;
  const out: CellEdit[] = [];
  for (let r = 0; r < nh; r++) {
    for (let c = 0; c < nw; c++) {
      const [row, col, text] = [rows[range.r0 + r], columns[range.c0 + c], grid[r % h][c % w] ?? ''];
      // The same as there: also of a cell that cannot be changed.
      if (col === 'check' || row.cells[col] === text) continue;
      out.push({ id: row.id, col, text });
    }
  }
  return out;
}

export { COLUMNS };
