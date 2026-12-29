/** Moving and marking in the table, the way spreadsheets do it. */

import type { Spot } from '../../store/table-view';
import { addLineOf, useTableView } from '../../store/table-view';
import type { Column, TableRow } from './cells';

export interface GridShape {
  /** In their order; busbar by busbar. */
  rows: readonly TableRow[];
  columns: readonly Column[];
  buses: readonly string[];
}

/** The lines one goes through with the arrows: circuits, and the line that adds
 *  one after those of each busbar. */
export function linesOf({ rows, buses }: GridShape): string[] {
  return buses.flatMap((b) => [...rows.filter((r) => r.busId === b).map((r) => r.id), addLineOf(b)]);
}

export interface Range {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}
/** The marked cells, by their places among the rows and columns. */
export function rangeOf({ rows, columns }: GridShape, at: Spot | null, from: Spot | null): Range | null {
  if (!at) return null;
  const place = (s: Spot) => [rows.findIndex((r) => r.id === s.row), columns.indexOf(s.col as Column)];
  const [r, c] = place(at);
  if (r < 0) return null;
  const [fr, fc] = from ? place(from) : [r, c];
  const [a, b] = [fr < 0 ? r : fr, fc < 0 ? Math.max(0, c) : fc];
  return { r0: Math.min(r, a), r1: Math.max(r, a), c0: Math.min(Math.max(0, c), b), c1: Math.max(c, b, 0) };
}

/** The circuits a card is about: those marked whole, or those with marked cells
 *  when there are several. */
export function markedRows(shape: GridShape, at: Spot | null, from: Spot | null, rows: readonly string[]): string[] {
  if (rows.length) return shape.rows.filter((r) => rows.includes(r.id)).map((r) => r.id);
  const range = rangeOf(shape, at, from);
  return range && range.r1 > range.r0 ? shape.rows.slice(range.r0, range.r1 + 1).map((r) => r.id) : [];
}

const between = (shape: GridShape, a: string, b: string): string[] => {
  const [i, j] = [a, b].map((id) => shape.rows.findIndex((r) => r.id === id));
  return i < 0 || j < 0 ? [b] : shape.rows.slice(Math.min(i, j), Math.max(i, j) + 1).map((r) => r.id);
};

export const goTo = (row: string, col: string): void => useTableView.setState({ at: { row, col }, from: { row, col }, rows: [] });

/** Mark whole circuits: this one, up to this one, or this one as well. */
export function markRow(shape: GridShape, row: string, how: 'one' | 'to' | 'also'): void {
  const { rows, from, at } = useTableView.getState();
  const col = shape.columns[0];
  if (how === 'to') {
    const start = from?.row ?? at?.row ?? row;
    useTableView.setState({ at: { row, col }, from: { row: start, col }, rows: between(shape, start, row) });
  } else if (how === 'also') {
    // The one whose cell one is in counts as the first of them.
    const had = rows.length || !at || !shape.rows.some((r) => r.id === at.row) || at.row === row ? rows : [at.row];
    const next = had.includes(row) ? had.filter((r) => r !== row) : [...had, row];
    useTableView.setState({ at: { row, col }, from: { row, col }, rows: next });
  } else useTableView.setState({ at: { row, col }, from: { row, col }, rows: [row] });
}

/** One step; `stretch` marks what is passed. */
export function step(shape: GridShape, dr: number, dc: number, stretch: boolean): void {
  const { at, from, rows } = useTableView.getState();
  if (!at) return;
  const cols = shape.columns;
  const c = Math.max(0, Math.min(cols.length - 1, Math.max(0, cols.indexOf(at.col as Column)) + dc));
  const lines = stretch ? shape.rows.map((r) => r.id) : linesOf(shape);
  const i = lines.indexOf(at.row);
  if (i < 0) return;
  const row = lines[Math.max(0, Math.min(lines.length - 1, i + dr))];
  if (!stretch) return goTo(row, cols[c]);
  const start = from ?? at;
  useTableView.setState({ at: { row, col: cols[c] }, from: start, rows: rows.length ? between(shape, start.row, row) : [] });
}

/** Tab: along the row and on to the next one; inside marked circuits it stays
 *  within them, and they stay marked. */
export function tab(shape: GridShape, back: boolean): boolean {
  const { at, rows } = useTableView.getState();
  if (!at) return false;
  const lines = rows.length > 1 ? shape.rows.filter((r) => rows.includes(r.id)).map((r) => r.id) : shape.rows.map((r) => r.id);
  const n = shape.columns.length;
  const i = lines.indexOf(at.row);
  if (i < 0) return false;
  let k = i * n + Math.max(0, shape.columns.indexOf(at.col as Column)) + (back ? -1 : 1);
  if (rows.length > 1) k = (k + lines.length * n) % (lines.length * n);
  if (k < 0 || k >= lines.length * n) return false;
  const spot = { row: lines[Math.floor(k / n)], col: shape.columns[k % n] };
  useTableView.setState({ at: spot, from: spot, ...(rows.length > 1 ? {} : { rows: [] }) });
  return true;
}
