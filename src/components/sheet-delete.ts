/**
 * Deleting a sheet. The frame owns nothing, so what is drawn on it needs a
 * decision, and only the user can make it: ask when there is something, right
 * where the delete was triggered; an empty sheet just goes.
 */

import { sheetContentIds } from '../canvas/sheet-hit';
import { goToSheet, sheetInView } from '../canvas/sheet-nav';
import { t } from '../i18n';
import { useEditorStore } from '../store';
import type { ContextMenuEntry } from './ContextMenu';

type Ask = (x: number, y: number, items: ContextMenuEntry[]) => void;

let ask: Ask | null = null;

/** The mounted editor's menu; the question is shown with it. */
export function setSheetDeletePrompt(fn: Ask | null): void {
  ask = fn;
}

/** Where the view was on that sheet, it goes on to the one that is marked now. */
function remove(id: string, contents?: 'delete'): void {
  const st = useEditorStore.getState();
  const here = st.diagram.sheets?.[sheetInView()]?.id === id;
  st.removeSheet(id, contents);
  if (here) goToSheet(sheetInView());
}

/** Delete the sheet, asking first when something is drawn on it. `at` is a
 *  client point next to what was pressed; default: the middle of the sheet. */
export function requestSheetDelete(id: string, at?: { x: number; y: number }): void {
  const { diagram, internal } = useEditorStore.getState();
  const sheet = diagram.sheets?.find((s) => s.id === id);
  if (!sheet) return;
  const on = sheetContentIds(diagram, internal, sheet);
  if (!ask || on.elements.length + on.annotations.length === 0) {
    remove(id);
    return;
  }
  const p = at ?? sheetMiddle(id);
  ask(p.x, p.y, [
    { type: 'label', label: t('sheet.deleteAsk') },
    {
      label: t('sheet.deleteKeep'),
      // Pages are what an export prints, so off every page means left out.
      hint: diagram.sheets!.length > 1 ? t('sheet.deleteKeepHint') : undefined,
      onSelect: () => remove(id),
    },
    {
      label: t('sheet.deleteAll'),
      destructive: true,
      onSelect: () => remove(id, 'delete'),
    },
  ]);
}

/** The middle of the visible part of the sheet, client px. */
function sheetMiddle(id: string): { x: number; y: number } {
  const canvas = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  const frame = document.querySelector(`[data-sheet-id="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  if (!canvas) return { x: 0, y: 0 };
  const middle = (a0: number, a1: number, b0: number, b1: number) =>
    b1 < a0 || b0 > a1 ? (a0 + a1) / 2 : (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
  const f = frame ?? canvas;
  return {
    x: middle(canvas.left, canvas.right, f.left, f.right),
    y: middle(canvas.top, canvas.bottom, f.top, f.bottom),
  };
}
