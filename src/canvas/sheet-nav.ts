/** Going from sheet to sheet: which one the view is on, and the way to another. */

import { useEffect, useState } from 'react';
import { sheetIndexAt, sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { fitToContent, fitToWorldRect, soon, visibleArea } from './fit-to-content';
import { getViewportApi } from './viewport-bus';

/** The sheet in the middle of what is free of panels, else the nearest. -1
 *  without sheets. */
export function sheetInView(): number {
  const { sheets } = useEditorStore.getState().diagram;
  const api = getViewportApi();
  const rect = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  if (!sheets?.length) return -1;
  if (!api || !rect || !rect.width) return 0;
  const a = visibleArea(rect);
  const [x, y] = api.screenToSvg(rect.left + (a.x0 + a.x1) / 2, rect.top + (a.y0 + a.y1) / 2);
  const on = sheetIndexAt(sheets, [x, y]);
  if (on >= 0) return on;
  const far = sheets.map((s) => {
    const r = sheetRect(s);
    return Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h));
  });
  return far.indexOf(Math.min(...far));
}

export function useSheetInView(): number {
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (!sheets?.length) return;
    let raf = 0;
    const look = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setAt(sheetInView()));
    };
    look();
    const off = getViewportApi()?.subscribe(look);
    return () => {
      cancelAnimationFrame(raf);
      off?.();
    };
  }, [sheets]);
  return Math.min(at, Math.max(0, (sheets?.length ?? 1) - 1));
}

/** Frame what is being looked at: one of several sheets (`first`: the first of
 *  them, for a drawing just opened), else the whole drawing. For whoever
 *  changes the room there is, e.g. a host's panel beside the canvas. */
export function fitToSheetSoon({ first = false } = {}): void {
  soon(() => {
    const { sheets } = useEditorStore.getState().diagram;
    if (!sheets || sheets.length < 2) return fitToContent();
    return fitToWorldRect(sheetRect(sheets[first ? 0 : Math.max(0, sheetInView())]));
  });
}

/** Show a whole sheet, or with the table open its circuits. */
export function goToSheet(index: number): void {
  const sheet = useEditorStore.getState().diagram.sheets?.[index];
  if (!sheet) return;
  fitToWorldRect(sheetRect(sheet));
}

export function turnSheet(step: -1 | 1): void {
  const n = useEditorStore.getState().diagram.sheets?.length ?? 0;
  const next = sheetInView() + step;
  if (next >= 0 && next < n) goToSheet(next);
}

/** One more sheet, on the paper of the last one. */
export function addSheetLikeLast(): void {
  const st = useEditorStore.getState();
  const last = st.diagram.sheets?.at(-1);
  if (!last) return;
  st.addSheet(last.paper, last.orientation);
  goToSheet((useEditorStore.getState().diagram.sheets?.length ?? 1) - 1);
}
