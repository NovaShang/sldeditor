/**
 * Cursor quick-insert: where the palette is open and what it will drop onto.
 *
 * Opened by "/" (at the mouse) or "Insert symbol…" in the right-click menu
 * (at the click). The world point and the pin under the cursor are taken
 * when it opens, not when the pick is made: the user aimed before typing.
 */

import { create } from 'zustand';
import { getViewportApi } from '../canvas/viewport-bus';
import { middleOfCanvas, pointerOnCanvas } from '../canvas/pointer';
import { hitBus, hitTerminal } from '../canvas/hit-test';
import type { DiagramType, ElementId, WireEnd } from '../model';
import type { LibraryEntry } from '../model/library';
import { entryFitsDiagramType } from '../model/diagram-type';
import { dropElement, dropElementFromTerminal } from '../canvas/drop-on-bus';
import { familyOf } from '../lib/kind-families';
import { useEditorStore } from '../store';
import { looseWires } from '../store/replace-kind';
import { emitGesture } from '../store/gesture-events';

export interface QuickInsertAt {
  /** Screen point the palette opens at. */
  screen: [number, number];
  /** Canvas point the pick is placed at. */
  world: [number, number];
  /** Pin or junction under the cursor: the pick is placed wired to it. */
  source: WireEnd | null;
  /** Set when the pick is the new type of this device. */
  replaces?: ElementId;
}

interface QuickInsertState {
  at: QuickInsertAt | null;
}

export const useQuickInsert = create<QuickInsertState>(() => ({ at: null }));

/** Open the palette for screen point (`clientX`, `clientY`). */
export function openQuickInsert(clientX: number, clientY: number): void {
  const api = getViewportApi();
  if (!api) return;
  const world = api.screenToSvg(clientX, clientY);
  let source: WireEnd | null = null;
  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    const target = document.elementFromPoint(clientX, clientY);
    const hit = hitTerminal(target);
    // A bus is left to the free drop, which taps it the way a click does.
    if (hit && !hitBus(target)) source = hit;
  }
  useQuickInsert.setState({ at: { screen: [clientX, clientY], world, source } });
}

/** Open the palette to choose another type for a device. */
export function openChangeKind(id: ElementId, clientX: number, clientY: number): void {
  useQuickInsert.setState({ at: { screen: [clientX, clientY], world: [0, 0], source: null, replaces: id } });
}

/** What a device can become without a wire coming loose, the nearest first:
 *  the same group of the library, then as many ratings kept as possible. */
export function kindSuggestions(id: ElementId, entries: readonly LibraryEntry[]): LibraryEntry[] {
  const { diagram, internal } = useEditorStore.getState();
  const old = internal.elements.get(id)?.libraryDef;
  if (!old) return [];
  const params = (e: LibraryEntry) => (e.params ?? []).filter((p) => old.params?.some((q) => q.name === p.name)).length;
  const rank = (e: LibraryEntry) =>
    (familyOf(e.id)?.kinds.includes(old.id) ? 100 : 0) +
    (e.category === old.category ? 10 : 0) +
    (!!e.series === !!old.series ? 5 : 0) +
    params(e) +
    (e.terminals.length === old.terminals.length ? 2 : 0);
  return entries
    .filter((e) => e.id !== old.id && looseWires(diagram, internal, id, e.id) === 0)
    .sort((a, b) => rank(b) - rank(a));
}

export function closeQuickInsert(): void {
  useQuickInsert.setState({ at: null });
}

/** Open at the mouse when it is over the canvas, else in the middle of it. */
export function openQuickInsertAtPointer(): void {
  const at = pointerOnCanvas() ?? middleOfCanvas();
  if (at) openQuickInsert(...at);
}

/** Kinds picked here this session, latest first: shown before typing. */
const recent: string[] = [];
const MAX_RECENT = 8;

export function recentQuickInserts(): readonly string[] {
  return recent;
}

/** Symbols the palette offers on this drawing type (the busbar has a tool). */
export function quickInsertEntries(
  library: ReadonlyMap<string, LibraryEntry>,
  diagramType: DiagramType,
): LibraryEntry[] {
  return [...library.values()].filter((e) => e.id !== 'busbar' && entryFitsDiagramType(e, diagramType));
}

/** Place `kind` the way a click at the palette's spot would. */
export function quickInsertPlace(kind: string, at: QuickInsertAt): void {
  const placed = at.source ? dropElementFromTerminal(kind, at.source, at.world) : null;
  if (!placed) dropElement(kind, at.world);
  emitGesture('quick_insert');
  const i = recent.indexOf(kind);
  if (i >= 0) recent.splice(i, 1);
  recent.unshift(kind);
  if (recent.length > MAX_RECENT) recent.length = MAX_RECENT;
}
