/** Going from sheet to sheet: which one the view is on, and the way to another.
 *  One of them always is: the column at the side, the table and "add a circuit"
 *  go by it. */

import { useEffect } from 'react';
import { create } from 'zustand';
import type { Sheet } from '../model';
import { sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { fitToContent, fitToWorldRect, soon, visibleArea } from './fit-to-content';
import type { Viewport } from './useViewport';
import { getViewportApi } from './viewport-bus';

/** Another one has to fill this much more of the view: two sheets seen half and
 *  half do not take turns while the view is dragged. */
const CLEARLY = 1.15;

/** `at`: the view that was made for it. As long as it is that one, the sheet
 *  that was gone to is the one, however large its neighbour. */
const useCurrent = create<{ id: string | null; at: Viewport | null }>(() => ({ id: null, at: null }));

interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The index of the sheet that fills most of `view`; none in it, the nearest.
 *  `was`: the one until now, which stays unless another is clearly the one. */
export function sheetFilling(sheets: readonly Sheet[], view: Area, was = -1): number {
  const rects = sheets.map(sheetRect);
  const pick = (of: readonly number[], best: number) => (was in of && best <= of[was] * CLEARLY ? was : of.indexOf(best));
  const seen = rects.map(
    (r) =>
      Math.max(0, Math.min(r.x + r.w, view.x + view.w) - Math.max(r.x, view.x)) *
      Math.max(0, Math.min(r.y + r.h, view.y + view.h) - Math.max(r.y, view.y)),
  );
  const most = Math.max(...seen);
  if (most > 0) return pick(seen, most);
  const [x, y] = [view.x + view.w / 2, view.y + view.h / 2];
  const near = rects.map((r) => 1 / (1 + Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))));
  return pick(near, Math.max(...near));
}

const sameView = (a: Viewport, b: Viewport) => a.tx === b.tx && a.ty === b.ty && a.scale === b.scale;

/** The index of the sheet the view is on. -1 without sheets. */
export function sheetInView(): number {
  const { sheets } = useEditorStore.getState().diagram;
  if (!sheets?.length) return -1;
  const { id, at } = useCurrent.getState();
  const was = sheets.findIndex((s) => s.id === id);
  const api = getViewportApi();
  const rect = api && document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  if (!api || !rect || !rect.width) return Math.max(0, was);
  if (was >= 0 && at && sameView(at, api.getViewport())) return was;
  const a = visibleArea(rect);
  const [x, y] = api.screenToSvg(rect.left + a.x0, rect.top + a.y0);
  const [x1, y1] = api.screenToSvg(rect.left + a.x1, rect.top + a.y1);
  const now = sheetFilling(sheets, { x, y, w: x1 - x, h: y1 - y }, was);
  if (now !== was) useCurrent.setState({ id: sheets[now].id, at: null });
  return now;
}

let raf = 0;
/** Once a frame, however many follow it. */
function look(): void {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => void sheetInView());
}

export function useSheetInView(): number {
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const id = useCurrent((s) => s.id);
  useEffect(() => {
    if (!sheets?.length) return;
    look();
    return getViewportApi()?.subscribe(look);
  }, [sheets]);
  return Math.max(0, sheets?.findIndex((s) => s.id === id) ?? 0);
}

function show(sheet: Sheet): boolean {
  if (!fitToWorldRect(sheetRect(sheet))) return false;
  useCurrent.setState({ id: sheet.id, at: getViewportApi()?.getViewport() ?? null });
  return true;
}

/** Frame what is being looked at: one of several sheets (`first`: the first of
 *  them, for a drawing just opened), else the whole drawing. For whoever
 *  changes the room there is, e.g. a host's panel beside the canvas. */
export function fitToSheetSoon({ first = false } = {}): void {
  soon(() => {
    const { sheets } = useEditorStore.getState().diagram;
    if (!sheets || sheets.length < 2) return fitToContent();
    return show(sheets[first ? 0 : Math.max(0, sheetInView())]);
  });
}

/** Show a whole sheet, or with the table open its circuits. */
export function goToSheet(index: number): void {
  const sheet = useEditorStore.getState().diagram.sheets?.[index];
  if (sheet) show(sheet);
}

export function turnSheet(step: -1 | 1): void {
  const n = useEditorStore.getState().diagram.sheets?.length ?? 0;
  const next = sheetInView() + step;
  if (next >= 0 && next < n) goToSheet(next);
}
