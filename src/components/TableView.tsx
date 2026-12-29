/** The circuits of the drawing in a table, one to a row. The cells are the
 *  drawing's own values: what is written here changes there, in the same undo. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { revealSoon, showOnDrawing } from '../canvas/reveal';
import { useSheetInView } from '../canvas/sheet-nav';
import { issueText } from '../health/present';
import { useProblems } from '../health/problems';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { useLocale, useT, type LocaleKey } from '../i18n';
import { decimalText, numberText } from '../i18n/number';
import { applyFix } from './FixBar';
import { branchesOf } from '../lib/circuit-branches';
import { shownName, type Circuit } from '../lib/circuit-list';
import { isTextEntry, latinKey } from '../lib/text-entry';
import { sheetIndexAt, wireParams } from '../model';
import { useEditorStore } from '../store';
import { useCardOverride } from '../store/card-override';
import { addLineOf, resetTableView, useTableView } from '../store/table-view';
import { checkOf, COLUMN_LABEL, COLUMN_UNIT, columnName, copyHtml, copyText, fitsColumns, overwriteWith, pasteCircuits, readClip, refusals, removeRows, rowsNow, say, writeCells, writeRow, type RowIssues } from './table/actions';
import { fixOf } from './table/row-fixes';
import { problemText } from './handin/items';
import { AddLine } from './table/AddLine';
import { COLUMNS, COMPUTED, FIRST_TO_GO, hasDemand, type CellEdit, type Column, type TableRow } from './table/cells';
import type { Draft, Editing } from './table/CellInput';
import { JustAdded } from './table/JustAdded';
import { MainSwitchLine, UndoBar } from './table/Lines';
import { optionsFor } from './table/options';
import { RoomWays } from './feeder/RoomWays';
import { PasteCheck } from './table/PasteCheck';
import { RowsCard, unmark } from './table/RowsCard';
import { Row, type RowActions } from './table/Row';
import { goTo, linesOf, markedRows, markRow, rangeOf, step, tab, type GridShape } from './table/use-grid';
import { sentences } from '../lib/utils';

export function TableView() {
  useEffect(() => resetTableView, []);
  return usePanels((s) => s.mainView === 'table') ? <CircuitTable /> : null;
}

const CARD = 'table-rows';

/** Go to a circuit on the drawing. */
function go(c: Circuit): void {
  usePanels.getState().setMainView('drawing');
  const st = useEditorStore.getState();
  if (st.activeTool !== 'select' && st.activeTool !== 'pan') st.setActiveTool('select');
  // A viewer selects one thing at a time, like a press on the drawing.
  st.setSelection(c.ids);
  revealSoon(c.ids, { flash: true });
}

/** The least a column takes, px. Its header may take more, by language. */
const ROOM: Record<Column, number> = { name: 85, load: 100, power: 60, demand: 60, phase: 75, breaker: 75, rcd: 85, cable: 80, length: 60, current: 60, ampacity: 60, drop: 60, limit: 60, check: 110 };
/** With a fault and the way out of it. */
const ROOM_FAULT = 250;
const headerRoom = (text: string) => 22 + [...text].reduce((n, c) => n + (c > '\u2e7f' ? 13 : 7.2), 0);

const head = (c: Column) => [columnName(c), COLUMN_UNIT[c]].filter(Boolean).join(' ');

function CircuitTable() {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const phone = usePhoneShell();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const problems = useProblems();
  // Those of the sheet in view; what stands beside the sheets goes with the first.
  const sheet = useSheetInView();
  const { all, rows, buses } = useMemo(() => {
    const all = rowsNow(diagram, internal).rows;
    const paged = (diagram.sheets?.length ?? 0) > 1;
    const rows = paged ? all.filter((r) => (r.circuit.sheetIndex ?? 0) === sheet) : all;
    // A busbar nothing hangs on yet has its line to add to.
    const own = [...branchesOf(diagram, internal).keys()].filter((id) => !paged || Math.max(0, sheetIndexAt(diagram.sheets, internal.buses.get(id)!.geometry.at)) === sheet);
    const buses = [...new Set([...rows.map((r) => r.busId), ...(readOnly ? [] : own)])];
    return { all, rows: buses.flatMap((b) => rows.filter((r) => r.busId === b)), buses };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagram, internal, sheet, readOnly, locale]);
  const nameOf = (busId: string) => shownName(internal.buses.get(busId)?.bus ?? { id: busId });
  const several = buses.length > 1;
  // The cards of the end column stand beside it, not over it.
  const beside = usePanels((s) => s.cardHeight + s.healthHeight > 0) && !phone;

  // Besides what the sizing tables say of it (`checkOf`).
  const issuesOf = (r: TableRow): RowIssues | null => {
    const own = problems.flatMap((p) => {
      if (p.dismissed || p.sort === 'circuit') return [];
      if (p.sort === 'issue') return r.circuit.issueIds.includes(p.id) ? [{ text: issueText(t, internal, p.issue), short: t(`health.label.${p.issue.code}` as LocaleKey) }] : [];
      if (!p.ids.some((id) => r.circuit.ids.includes(id))) return [];
      const text = problemText(p, diagram, internal, t, (n, digits) => numberText(n, locale, digits));
      return [{ text, short: text }];
    });
    return own.length ? { text: sentences(own.map((i) => i.text)), short: own[0].short, n: own.length } : null;
  };

  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const { at, from, rows: marks, fresh, said, room, ask, wide } = useTableView();
  const { columns, away, over } = useMemo(() => {
    // Hidden where nobody uses it and there is nothing it is usual for.
    const rcd = rows.some((r) => r.cells.rcd !== '' || (r.touched && r.open.has('rcd')));
    const there = COLUMNS.filter(
      (c) =>
        (c !== 'rcd' || rcd) &&
        (c !== 'demand' || hasDemand(internal)) &&
        (c !== 'length' || wireParams(diagram.meta?.symbolStandard).some((f) => f.name === 'length')),
    );
    const roomFor = (c: Column) => Math.max(c === 'check' && rows.some((r) => r.trouble.length || r.circuit.issueIds.length) ? ROOM_FAULT : ROOM[c], headerRoom(head(c)));
    let room = width - there.filter((c) => !FIRST_TO_GO.includes(c)).reduce((n, c) => n + roomFor(c), 0);
    const gone = new Set<Column>();
    for (const c of [...FIRST_TO_GO].reverse()) {
      if (!there.includes(c)) continue;
      room -= roomFor(c);
      if (room < 0) gone.add(c);
    }
    const columns = wide ? there : there.filter((c) => !gone.has(c));
    return { columns, away: gone.size, over: columns.reduce((n, c) => n + roomFor(c), 0) > width };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the headers go by the locale
  }, [rows, internal, diagram.meta?.symbolStandard, width, wide, locale]);
  const shape: GridShape = useMemo(() => ({ rows, columns, buses }), [rows, columns, buses]);

  const empty = rows.length === 0 && (readOnly || buses.length === 0);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [empty]);

  // ── the cell one is in ────────────────────────────────────────────────
  const [editing, setEditing] = useState<Editing | null>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const draft = useRef<Draft>({ text: '', touched: false });
  const touch = useRef(false);
  const pressed = useRef(false);
  /** Where Tab began: Enter goes back under it. */
  const home = useRef<string | null>(null);
  const active = at && rows.some((r) => r.id === at.row) ? at : null;
  const live = useRef({ shape, active, editing, phone, readOnly });
  live.current = { shape, active, editing, phone, readOnly };

  const focusCell = () => boxRef.current?.querySelector<HTMLElement>('input.ole-cell')?.focus({ preventScroll: true });
  // Moved by a key or a press in here: the field of that cell has the focus.
  // Not when the drawing changed and somebody types elsewhere.
  const spot = active && `${active.row}|${active.col}`;
  const wants = useRef(false);
  useLayoutEffect(() => {
    if (!wants.current) return;
    wants.current = false;
    if (!spot) return;
    focusCell();
    boxRef.current?.querySelector('td[data-at]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
  const move = (fn: () => void) => {
    wants.current = true;
    fn();
  };

  /** What was typed goes into the drawing. False: it could not be read, and is
   *  still there with the reason. */
  const finish = (gentle = false): boolean => {
    const { active: a, editing: e } = live.current;
    if (!a || !e) return true;
    const { text, touched } = draft.current;
    if (touched) {
      const refused = writeCells([{ id: a.row, col: a.col as Column, text }]);
      const why = refusals(refused);
      // A name that is there twice is written, and said.
      if (refused.some((r) => r.why !== 'twice') && !gentle) {
        setWrong(why);
        return false;
      }
      say(why);
    }
    draft.current = { text: '', touched: false };
    live.current.editing = null;
    setEditing(null);
    setWrong(null);
    return true;
  };
  /** What was typed goes into every marked cell, as in a spreadsheet. */
  const fill = () => {
    if (!range || !cellsMarked) return void finish();
    const { text } = draft.current;
    const edits = rows.slice(range.r0, range.r1 + 1).flatMap((r) => columns.slice(range.c0, range.c1 + 1).flatMap((col): CellEdit[] => (COMPUTED.has(col) ? [] : [{ id: r.id, col, text }])));
    const refused = writeCells(edits);
    // None of it could be read: it is still there to be put right.
    if (edits.length && refused.filter((r) => r.why === 'unread').length === edits.length) return setWrong(refusals(refused));
    cancel();
    say(refusals(refused));
  };
  const cancel = () => {
    draft.current = { text: '', touched: false };
    live.current.editing = null;
    setEditing(null);
    setWrong(null);
  };
  const open = (mode: Editing['mode']): boolean => {
    const { active: a, shape: s } = live.current;
    const row = a && s.rows.find((r) => r.id === a.row);
    if (!row || live.current.readOnly) return false;
    if (!row.open.has(a.col as Column)) {
      // Said before one has typed it all.
      const why = COMPUTED.has(a.col as Column) ? 'computed' : row.circuit.loadIds.length > 1 && ['load', 'power', 'demand'].includes(a.col) ? 'several' : 'noPlace';
      say(refusals([{ id: row.id, col: a.col as Column, text: '', why }]));
      draft.current = { text: '', touched: false };
      setEditing(null);
      return false;
    }
    say(null);
    const next = { mode, touch: touch.current };
    live.current.editing = next;
    setEditing(next);
    return true;
  };
  // The circuit one is typing in was taken off the drawing by something else.
  const orphan = editing !== null && !active;
  useEffect(() => {
    if (!orphan) return;
    const { text, touched } = draft.current;
    cancel();
    if (touched && text) say(t('tbl.gone', { text: `\u2068${text}\u2069` }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orphan]);
  // Nothing typed is lost when the view goes.
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => void finishRef.current(true), []);

  const marked = useMemo(() => markedRows(shape, active, from, marks), [shape, active, from, marks]);
  const range = marks.length ? null : rangeOf(shape, active, from);
  const cellsMarked = range && (range.r1 > range.r0 || range.c1 > range.c0);

  // The card of what is marked. Taken from the marks, so that it follows them.
  const cardIds = readOnly ? '' : marked.join('\n');
  useEffect(() => {
    if (!cardIds) return useCardOverride.getState().close(CARD);
    const ids = cardIds.split('\n');
    const one = ids.length === 1 ? rowsNow(useEditorStore.getState().diagram, useEditorStore.getState().internal).rows.find((r) => r.id === ids[0]) : undefined;
    useCardOverride.getState().open({
      id: CARD,
      title: one ? [one.cells.name, one.cells.load].filter(Boolean).join(' ') || one.id : t('tbl.many', { n: ids.length }),
      body: <RowsCard ids={ids} />,
      onClose: unmark,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardIds, locale]);
  useEffect(() => () => useCardOverride.getState().close(CARD), []);

  /** Written over, or emptied: the marked cells. */
  const markedCells = (text: string): CellEdit[] => {
    if (!active) return [];
    if (!range) return [{ id: active.row, col: active.col as Column, text }];
    return rows.slice(range.r0, range.r1 + 1).flatMap((r) => columns.slice(range.c0, range.c1 + 1).map((col) => ({ id: r.id, col, text })));
  };
  const clear = () => {
    if (marks.length) {
      wants.current = false;
      return removeRows(marks);
    }
    const cells = markedCells('').filter((e) => rows.find((r) => r.id === e.id)!.cells[e.col as 'load'] !== '');
    // In a range the cells that cannot be emptied stay; one alone says why.
    const can = cells.filter((e) => rows.find((r) => r.id === e.id)!.open.has(e.col));
    say(refusals(writeCells(can.length ? can : cells)));
  };

  const paste = (data: DataTransfer | null, line?: string) => {
    const [text, html] = [data?.getData('text/plain') ?? '', data?.getData('text/html') ?? ''];
    const { body, columns: theirs, header, list, own, whole } = readClip(text, html);
    if (readOnly || !(body.length || header)) return;
    say(null);
    const put = (edits: CellEdit[] | null) => say(edits ? refusals(writeCells(edits)) : t('tbl.tooMuch'));
    const w = Math.max(0, ...body.map((r) => r.length));
    if (active && !line && !list && body.length) {
      const single = !header && body.length === 1 && w === 1;
      const col = active.col as Column;
      if (marks.length) {
        // Whole circuits: only by columns that are the table's own, for as many
        // as are marked. Anything else comes in as new circuits.
        const mine = rows.filter((r) => marks.includes(r.id));
        if (single && !theirs) return put(mine.map((r) => ({ id: r.id, col, text: body[0][0] })));
        if (single && theirs) return put(mine.map((r) => ({ id: r.id, col: theirs[0] ?? col, text: body[0][0] })));
        if (body.length === mine.length) {
          if (theirs) return put(mine.flatMap((r, i) => writeRow(r, body[i], theirs)));
          if (fitsColumns(body, mine, columns)) return put(mine.flatMap((r, i) => writeRow(r, body[i], columns)));
        }
      } else {
        const r = range ?? { r0: rows.findIndex((x) => x.id === active.row), r1: 0, c0: columns.indexOf(col), c1: 0 };
        if (!range) [r.r1, r.c1] = [r.r0, r.c0];
        // Under a header: into its own columns, never the header itself.
        const under = header && theirs && (w === 1 ? theirs[0] === columns[r.c0] : cellsMarked && body.length === r.r1 - r.r0 + 1);
        if (under) {
          return put(r.r0 + body.length > rows.length ? null : body.flatMap((line, i) => writeRow(rows[r.r0 + i], line, theirs)));
        }
        // Cells copied here, a column, or as many as one marked.
        if (!header && (theirs || w === 1 || cellsMarked)) return put(overwriteWith(body, rows, columns, r));
      }
    }
    const source = /urn:schemas-microsoft-com:office:excel|ProgId content=["']?Excel/i.test(html) ? 'Excel' : /google-sheets-html-origin/i.test(html) ? 'Google Sheets' : undefined;
    const busId = line ?? rows.find((r) => r.id === active?.row)?.busId ?? (at?.row.startsWith('+') ? at.row.slice(1) : undefined) ?? (several ? undefined : buses[0]);
    if (!buses.length) return say(t('circ.noBus'));
    // Cells copied here know their columns, also without the header.
    if (own) pasteCircuits(header ? [header, ...body] : theirs ? [theirs.map((c) => (c ? [t(COLUMN_LABEL[c]), COLUMN_UNIT[c]].filter(Boolean).join(' ') : '')), ...body] : body, busId, source, true);
    else pasteCircuits(whole, busId, source);
  };
  const copy = (e: React.ClipboardEvent | ClipboardEvent): boolean => {
    if (!active && !marks.length) return false;
    const words = (r: TableRow) => checkOf(t, r, issuesOf(r)).text;
    const whole = marks.length > 0;
    const mine = whole ? rows.filter((r) => marks.includes(r.id)) : rows.slice(range!.r0, range!.r1 + 1);
    const cols = whole ? columns : columns.slice(range!.c0, range!.c1 + 1);
    const text = copyText(mine, cols, whole, words);
    e.clipboardData?.setData('text/plain', text);
    e.clipboardData?.setData('text/html', copyHtml(text, mine, cols, whole));
    e.preventDefault();
    return true;
  };
  const clip = useRef({ paste, copy });
  clip.current = { paste, copy };
  // Pasted with nothing in particular in hand, right after coming from Excel.
  useEffect(() => {
    const free = (e: Event) => !e.defaultPrevented && !isTextEntry(e.target) && !isTextEntry(document.activeElement) && !document.querySelector('dialog[open], [role=dialog][aria-modal=true]');
    const onPaste = (e: ClipboardEvent) => {
      if (!free(e)) return;
      e.preventDefault();
      clip.current.paste(e.clipboardData);
    };
    const onCopy = (e: ClipboardEvent) => {
      if (free(e) && !String(getSelection() ?? '')) clip.current.copy(e);
    };
    document.addEventListener('paste', onPaste);
    document.addEventListener('copy', onCopy);
    return () => {
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('copy', onCopy);
    };
  }, []);

  // ── keys ──────────────────────────────────────────────────────────────
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!(e.target instanceof HTMLElement) || !e.target.classList.contains('ole-cell') || e.nativeEvent.isComposing || !active) return;
    const done = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const ahead = getComputedStyle(boxRef.current!).direction === 'rtl' ? -1 : 1;
    const arrows: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, ahead], ArrowLeft: [0, -ahead] };
    const mod = e.metaKey || e.ctrlKey;
    if (editing) {
      if (e.key === 'Escape') {
        done();
        cancel();
      } else if (e.key === 'Enter' && mod && !e.altKey) {
        done();
        fill();
      } else if (e.key === 'Enter' && !e.altKey) {
        done();
        if (finish()) down(e.shiftKey ? -1 : 1);
      } else if (e.key === 'Tab') {
        done();
        if (finish()) along(e.shiftKey);
      } else if (arrows[e.key] && editing.mode === 'type' && !mod && !e.altKey) {
        done();
        if (finish()) move(() => step(live.current.shape, ...arrows[e.key], false));
      } else if (editing.mode === 'edit' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        done();
        const options = optionsHere();
        const now = options.findIndex((o) => o.text === draft.current.text || o.label === draft.current.text);
        const next = options[Math.max(0, Math.min(options.length - 1, now + arrows[e.key][0]))];
        if (next) typeInto(next.text);
      }
      return;
    }
    if (mod) {
      const key = latinKey(e.nativeEvent).toLowerCase();
      const st = useEditorStore.getState();
      if (key === 'z') (e.shiftKey ? st.redo : st.undo)();
      else if (key === 'y') st.redo();
      else if (key === 'a') useTableView.setState({ rows: rows.map((r) => r.id) });
      else if (e.key === 'Enter') go(rows.find((r) => r.id === active.row)!.circuit);
      else if (arrows[e.key]) move(() => step(shape, arrows[e.key][0] * rows.length, arrows[e.key][1] * columns.length, e.shiftKey));
      else if (e.key === 'Home') move(() => goTo(rows[0].id, columns[0]));
      else if (e.key === 'End') move(() => goTo(rows[rows.length - 1].id, columns[columns.length - 1]));
      else return;
      return done();
    }
    if (e.altKey && e.key !== 'ArrowDown') return;
    const checked = active.col === 'check' && !readOnly && (e.altKey || e.key === 'F2') ? rows.find((r) => r.id === active.row) : undefined;
    const fix = checked && fixOf(checked);
    if (fix) applyFix(fix);
    else if (e.altKey || e.key === 'F2') open('edit');
    else if (arrows[e.key]) {
      home.current = null;
      move(() => step(shape, ...arrows[e.key], e.shiftKey));
    } else if (e.key === 'Tab') {
      if (!along(e.shiftKey)) return;
    } else if (e.key === 'Enter') down(e.shiftKey ? -1 : 1);
    else if (e.key === 'Home') move(() => goTo(active.row, columns[0]));
    else if (e.key === 'End') move(() => goTo(active.row, columns[columns.length - 1]));
    else if (e.key === 'PageDown' || e.key === 'PageUp') move(() => step(shape, e.key === 'PageDown' ? 10 : -10, 0, e.shiftKey));
    else if (e.key === 'Delete' || e.key === 'Backspace') clear();
    else if (e.key === 'Escape') {
      if (marks.length || cellsMarked) unmark();
      else usePanels.getState().setMainView('drawing');
    } else {
      // A letter begins the cell anew, by way of its field.
      if (e.key.length === 1) say(null);
      return;
    }
    done();
  };
  const along = (back: boolean): boolean => {
    home.current ??= live.current.active?.col ?? null;
    let moved = false;
    move(() => (moved = tab(live.current.shape, back)));
    if (!moved) wants.current = false;
    return moved;
  };
  const down = (by: number) => {
    const { shape: s, active: a } = live.current;
    const col = home.current ?? a!.col;
    home.current = null;
    if (useTableView.getState().rows.length > 1) return move(() => void tabDown(s, by));
    const lines = linesOf(s);
    const row = lines[Math.max(0, Math.min(lines.length - 1, lines.indexOf(a!.row) + by))];
    move(() => goTo(row, col));
  };
  /** Enter within marked circuits goes round in them. */
  const tabDown = (s: GridShape, by: number) => {
    const { rows: ids, at: a } = useTableView.getState();
    const lines = s.rows.filter((r) => ids.includes(r.id)).map((r) => r.id);
    const row = lines[(lines.indexOf(a!.row) + by + lines.length) % lines.length];
    useTableView.setState({ at: { row, col: a!.col }, from: { row, col: a!.col } });
  };
  /** As if it had been typed: the field shows it. */
  const typeInto = (text: string) => {
    const el = boxRef.current?.querySelector<HTMLInputElement>('input.ole-cell');
    if (!el) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const optionsHere = () => {
    const row = active && rows.find((r) => r.id === active.row);
    return row ? optionsFor(t, diagram, internal, row, active.col as Column) : [];
  };

  // ── presses ───────────────────────────────────────────────────────────
  const drag = useRef<'rows' | 'cells' | null>(null);
  const hit = (target: EventTarget) => {
    const td = target instanceof Element ? target.closest<HTMLElement>('td[data-col]') : null;
    const row = td?.closest<HTMLElement>('tr[data-row]')?.dataset.row;
    return td && row ? { row, col: td.dataset.col as Column } : null;
  };
  const onMouseDown = (e: React.MouseEvent) => {
    const to = hit(e.target);
    if (!to || readOnly || touch.current || (e.target as Element).closest('button')) return;
    const here = active?.row === to.row && active.col === to.col;
    if (editing && here) return;
    e.preventDefault();
    if (!finish()) return;
    say(null);
    home.current = null;
    if (e.button !== 0) {
      if (!here && !marked.includes(to.row)) move(() => goTo(to.row, to.col));
      return;
    }
    const also = e.ctrlKey || e.metaKey;
    const head = to.col === columns[0];
    if (head || also) {
      drag.current = also ? null : 'rows';
      move(() => markRow(shape, to.row, e.shiftKey ? 'to' : also ? 'also' : 'one'));
    } else {
      drag.current = 'cells';
      move(() => {
        if (e.shiftKey && active) useTableView.setState({ at: to, from: from ?? active, rows: [] });
        // In a marked circuit one goes to its cell, and they stay marked.
        else if (marks.includes(to.row)) useTableView.setState({ at: to, from: to });
        else goTo(to.row, to.col);
      });
    }
    window.addEventListener('mouseup', () => (drag.current = null), { once: true });
  };
  const onMouseOver = (e: React.MouseEvent) => {
    if (!drag.current || !(e.buttons & 1)) return;
    const to = hit(e.target);
    if (!to || (to.row === at?.row && (drag.current === 'rows' || to.col === at.col))) return;
    move(() => {
      if (drag.current === 'rows') markRow(shape, to.row, 'to');
      else useTableView.setState({ at: to, rows: [] });
    });
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    const to = hit(e.target);
    if (to && active && !editing && !(e.target as Element).closest('button')) open('edit');
  };
  // A finger: a tap opens the cell, one on the circuit marks it, as many as one
  // taps.
  const onClick = (e: React.MouseEvent) => {
    if (!touch.current || readOnly || (e.target as Element).closest('button')) return;
    const to = hit(e.target);
    if (!to || (editing && active?.row === to.row && active.col === to.col)) return;
    if (!finish()) return;
    say(null);
    if (to.col === columns[0]) {
      const { rows: now } = useTableView.getState();
      useTableView.setState({ at: null, from: null, rows: now.includes(to.row) ? now.filter((r) => r !== to.row) : [...now, to.row] });
      return;
    }
    // The keyboard only comes up for a field that is there within the tap.
    flushSync(() => goTo(to.row, to.col));
    flushSync(() => open('edit'));
    focusCell();
  };

  // The same object for the life of the table, so that a row is only drawn
  // again when something about it changed.
  const now = { open, finish, pick: (text: string) => {
    cancel();
    say(refusals(writeCells([{ id: active!.row, col: active!.col as Column, text }])));
  } };
  const latest = useRef(now);
  latest.current = now;
  const actions = useMemo<RowActions>(
    () => ({
      type: () => latest.current.open('type'),
      leave: () => void latest.current.finish(true),
      pick: (text) => latest.current.pick(text),
      go: (row) => go(row.circuit),
    }),
    [],
  );

  // ── asked for from elsewhere ──────────────────────────────────────────
  // Its row, once the view has gone to its sheet. What is in no circuit has
  // none, and is shown on the drawing.
  const goal = usePanels((s) => s.tableGoal);
  const holds = (r: TableRow) => !!goal && (r.circuit.ids.includes(goal.id) || r.circuit.wireIds.includes(goal.id));
  const goalRow = goal ? rows.find(holds)?.id : undefined;
  const absent = goal !== null && !all.some(holds);
  useEffect(() => {
    if (!goal) return;
    if (absent) {
      usePanels.getState().setMainView('drawing');
      requestAnimationFrame(() => showOnDrawing([goal.id]));
    } else boxRef.current?.querySelector('tr[data-on]')?.scrollIntoView?.({ block: 'nearest' });
  }, [goal, absent, goalRow]);

  const isFresh = !!fresh && fresh.diagram === diagram;
  const newIds = useMemo(() => new Set(isFresh ? fresh!.ids : []), [isFresh, fresh]);
  // What was just pasted is what one wants to see.
  const firstNew = isFresh ? fresh!.ids[fresh!.ids.length - 1] : undefined;
  useEffect(() => {
    if (firstNew) boxRef.current?.querySelector('tr[data-new-last]')?.scrollIntoView?.({ block: 'nearest' });
  }, [firstNew]);

  if (empty) {
    return (
      <div className="ole-table">
        <p>{said ?? t('tbl.empty')}</p>
      </div>
    );
  }
  const kw = rows.reduce((n, r) => n + (r.kw ?? 0), 0);
  const without = rows.filter((r) => r.kw === undefined && !r.board).length;
  const markedSet = new Set(marks);
  const options = editing?.mode === 'edit' ? optionsHere() : [];
  return (
    <div className="ole-table" data-phone={phone || undefined} data-beside={beside || undefined} data-over={over || undefined}>
      <div className="over">
        {isFresh ? (
          <JustAdded key={fresh!.text} fresh={fresh!} />
        ) : (
          <p className="now">
            <span>
              {sentences([
                t(rows.length === 1 ? 'tbl.sumOne' : without ? 'tbl.sumPart' : 'tbl.sum', { n: rows.length, kw: decimalText(String(Number(kw.toFixed(2)))), k: without }),
                rows.length === 1 && without > 0 && t('tbl.without', { k: 1 }),
                readOnly && t('tbl.hint'),
              ])}
            </span>
          </p>
        )}
        {!readOnly && <MainSwitchLine />}
        {said && !ask && (
          <p className="said" role="alert">
            {said}
            <RoomWays acts={room} />
          </p>
        )}
        {ask && <PasteCheck ask={ask} buses={buses.map((id) => ({ id, name: nameOf(id) }))} />}
      </div>
      <div
        ref={boxRef}
        className="grid-box"
        // Tab comes in here, and goes on from the cell one is in.
        tabIndex={readOnly || active ? undefined : 0}
        onFocus={(e) => {
          if (e.target !== e.currentTarget || readOnly || !rows.length || pressed.current) return;
          move(() => goTo(rows[0].id, columns[0]));
        }}
        data-list={options.length > 0 || undefined}
        onPointerDownCapture={(e) => {
          touch.current = e.pointerType === 'touch';
          pressed.current = true;
          setTimeout(() => (pressed.current = false));
        }}
        onMouseDown={onMouseDown}
        onMouseOver={onMouseOver}
        onDoubleClick={onDoubleClick}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          const el = e.target as HTMLElement;
          const text = e.clipboardData.getData('text/plain');
          const many = /[\t\n]/.test(text.replace(/[\r\n]+$/, ''));
          if (el.classList.contains('ole-cell')) {
            // Into the text one is typing, unless it is cells.
            if (editing && !many) return;
            e.preventDefault();
            cancel();
            paste(e.clipboardData);
          } else if (many) {
            e.preventDefault();
            paste(e.clipboardData, el.closest<HTMLElement>('tr[data-row]')?.dataset.row?.slice(1));
          }
        }}
        onCopy={(e) => !editing && (e.target as HTMLElement).classList.contains('ole-cell') && copy(e)}
        onCut={(e) => {
          if (editing || !(e.target as HTMLElement).classList.contains('ole-cell') || !copy(e)) return;
          clear();
        }}
      >
        <table aria-rowcount={rows.length}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" data-col={c}>
                  {head(c)}
                </th>
              ))}
            </tr>
          </thead>
          {buses.map((b) => (
            <tbody key={b}>
              {several && (
                <tr className="bus">
                  <th colSpan={columns.length} scope="rowgroup">
                    <span>
                      {t('props.bus')} <bdi>{nameOf(b)}</bdi>
                    </span>
                  </th>
                </tr>
              )}
              {rows
                .filter((r) => r.busId === b)
                .map((r) => {
                  const here = active?.row === r.id;
                  const i = range && cellsMarked ? rows.indexOf(r) : -1;
                  return (
                    <Row
                      key={r.id}
                      row={r}
                      columns={columns}
                      issues={JSON.stringify(issuesOf(r))}
                      goal={r.id === goalRow}
                      marked={markedSet.has(r.id)}
                      fresh={newIds.has(r.id)}
                      last={r.id === firstNew}
                      at={here ? (active!.col as Column) : null}
                      first={i >= 0 && i >= range!.r0 && i <= range!.r1 ? range!.c0 : -1}
                      end={i >= 0 && i >= range!.r0 && i <= range!.r1 ? range!.c1 : -1}
                      editing={here ? editing : null}
                      wrong={here ? wrong : null}
                      options={here ? options : NONE}
                      draft={draft}
                      readOnly={readOnly}
                      on={actions}
                    />
                  );
                })}
              {!readOnly && (
                <AddLine
                  busId={b}
                  name={several ? nameOf(b) : null}
                  focused={at?.row === addLineOf(b)}
                  span={columns.length}
                  onFocus={() => at?.row !== addLineOf(b) && goTo(addLineOf(b), at?.col ?? columns[1])}
                  onStep={(by) => move(() => step(shape, by, 0, false))}
                />
              )}
            </tbody>
          ))}
        </table>
      </div>
      {(away > 0 || wide) && (
        <button type="button" className="cols" aria-expanded={wide} onClick={() => useTableView.setState({ wide: !wide })}>
          {wide ? t('tbl.fewer') : away === 1 ? t('tbl.moreOne') : t('tbl.more', { n: away })}
        </button>
      )}
      {!readOnly && <UndoBar />}
    </div>
  );

}

const NONE: readonly never[] = [];
