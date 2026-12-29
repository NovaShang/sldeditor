/** What is marked in the table of circuits, what was just pasted into it, and
 *  what is still to be asked about a paste. Kept while one looks at the drawing
 *  in between. */

import { create } from 'zustand';
import type { Each, PasteTable } from '../lib/table-paste';
import type { DiagramFile } from '../model';
import { useEditorStore } from './index';

/** A cell: the id of a circuit and a column. The line that adds a circuit to a
 *  busbar is `+` and the busbar. */
export interface Spot {
  row: string;
  col: string;
}
export const addLineOf = (busId: string): string => `+${busId}`;

export interface Ask {
  table: PasteTable;
  busId?: string;
  /** "Excel", where the clipboard says so. */
  from?: string;
  /** Rows the user leaves out, by their place, and lines that look like a
   *  heading or a total and are to be circuits. */
  off: readonly number[];
  on?: readonly number[];
  /** What three of one thing are, where the user said so. */
  each?: Each;
  /** Boards the list names, where the user said which busbar each is. Null: its
   *  rows are left out. */
  boards?: Readonly<Record<string, string | null>>;
}

export interface SaidList {
  key: 'tbl.onBoards' | 'tbl.rcdLike' | 'tbl.rcdDevice' | 'tbl.rcdUsual' | 'tbl.leftOpen' | 'tbl.renamed' | 'tbl.notUsed';
  items: readonly string[];
}

export interface JustAdded {
  /** The drawing right after it: with the next change the marks go. */
  diagram: DiagramFile;
  /** The circuits. */
  ids: readonly string[];
  text: string;
  /** What was left out, left open or changed: all of it, unfolded on a press. */
  lists?: readonly SaidList[];
  /** To look at the columns once more. */
  ask?: Ask;
}

/** A way to make room, and to go on with what was asked for. */
export interface RoomAct {
  label: string;
  take: () => void;
}

interface TableViewState {
  at: Spot | null;
  /** The other corner of the marked cells. */
  from: Spot | null;
  /** Whole circuits that are marked. */
  rows: readonly string[];
  fresh: JustAdded | null;
  /** What could not be done, in sentences. */
  said: string | null;
  /** What there is to press about it: ways to make room. */
  room: readonly RoomAct[];
  ask: Ask | null;
  /** Also the columns that make way when there is little room. */
  wide: boolean;
}

const REST: TableViewState = { at: null, from: null, rows: [], fresh: null, said: null, room: [], ask: null, wide: false };
export const useTableView = create<TableViewState>(() => REST);
export const resetTableView = (): void => useTableView.setState(REST);

// Another drawing, one without a past: a question or a mark is about the one
// before, whose circuits may have the same ids. A host that takes its own steps
// back to where they began is not on another one.
let seen = new WeakSet<DiagramFile>();
useEditorStore.subscribe((s, before) => {
  if (s.diagram === before.diagram) return;
  seen.add(before.diagram);
  if (s.past.length || s.future.length || seen.has(s.diagram)) return;
  seen = new WeakSet();
  resetTableView();
});
