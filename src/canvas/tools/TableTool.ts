/**
 * Table. Two gestures, Word-style:
 *   - Drag: sweep out an area; the live preview shows the grid and a
 *     "cols × rows" badge (cell count derives from the default cell size).
 *   - Click (below the drag threshold): drop a default 3×3 table.
 *
 * Cells start empty; double-click a cell (select tool) to type into it.
 */

import { draftTable, makeTableBody } from '../../lib/annotation-geom';
import { shapeTool } from './shape-tool';

/** Drags smaller than this (both axes) count as a click → default table. */
const CLICK_THRESHOLD = 15;
const DEFAULT_COLS = 3;
const DEFAULT_ROWS = 3;

export const TableTool = shapeTool('table', (draft) => {
  const w = Math.abs(draft.current[0] - draft.start[0]);
  const h = Math.abs(draft.current[1] - draft.start[1]);
  const { at, cols, rows } =
    w < CLICK_THRESHOLD && h < CLICK_THRESHOLD
      ? { at: draft.start, cols: DEFAULT_COLS, rows: DEFAULT_ROWS }
      : draftTable(draft);
  return { type: 'table', at, ...makeTableBody(cols, rows) };
});
