/**
 * What is selected stays in sight. A selection opens the properties, which may
 * come up right over it; the view then slides just far enough for it to stand
 * clear. Once per selection and per panel: from there on the view is the
 * user's.
 */

import { useEffect } from 'react';
import { isDragging } from '../canvas/gesture';
import { freeOf, isSliding, slideTo } from '../canvas/reveal';
import { getViewportApi } from '../canvas/viewport-bus';
import { useEditorStore } from '../store';
import { scanCanvasCover } from './canvas-cover';
import type { ScreenBox } from './contextual-toolbar-place';
import { arePointersDown } from './inspector-sheet';
import { measureSelection } from './selection-box';

/** The panels that open with a selection. */
const PANELS = '.ole-right-panel, .ole-inspector-peek, .ole-bottom-sheet';
/** Kept between the selection and a panel. */
const AIR_PX = 20;
/** Closer than this it reads as covered. */
const TOUCHES_PX = 6;
/** A mouse press may be the first half of a double-click: nothing moves away
 *  from under it. */
const DOUBLE_CLICK_MS = 320;

const meet = (a: ScreenBox, b: ScreenBox, by: number) =>
  a.left < b.right + by && a.right > b.left - by && a.top < b.bottom + by && a.bottom > b.top - by;

/** The shortest way for `box` out from under `panels`, into what `covers`
 *  leave free of `area`. Along an axis it does not fit it stays. */
export function clearShift(
  box: ScreenBox,
  panels: readonly ScreenBox[],
  covers: readonly ScreenBox[],
  area: ScreenBox,
): [number, number] {
  if (!panels.some((p) => meet(box, p, TOUCHES_PX))) return [0, 0];
  const free = freeOf(area, covers);
  const along = (lo: number, hi: number, from: number, to: number) => {
    if (hi - lo > to - from - 2 * AIR_PX) return 0;
    if (lo < from + AIR_PX) return from + AIR_PX - lo;
    if (hi > to - AIR_PX) return to - AIR_PX - hi;
    return 0;
  };
  return [along(box.left, box.right, free.left, free.right), along(box.top, box.bottom, free.top, free.bottom)];
}

/** Runs `read` with the panels where they are about to stand: a sheet that is
 *  still sliding in would be measured half way, and leave the device under
 *  it. Nothing is painted in between. */
function whereTheyStand<T>(panels: readonly Element[], read: () => T): T {
  const moving = panels.flatMap((el) => el.getAnimations?.() ?? []).map((a) => {
    const at = a.currentTime;
    const end = a.effect?.getComputedTiming().endTime;
    if (at != null && typeof end === 'number' && Number.isFinite(end)) a.currentTime = end - 0.01;
    return () => {
      a.currentTime = at;
    };
  });
  try {
    return read();
  } finally {
    for (const back of moving) back();
  }
}

function moveClear(): void {
  const api = getViewportApi();
  const canvas = document.querySelector('.ole-canvas-root');
  // On its way there already, from the outline or the checks.
  if (!api || !canvas || isSliding() || isDragging()) return;
  const els = [...document.querySelectorAll(PANELS)];
  if (els.length === 0) return;
  const s = useEditorStore.getState();
  const box = measureSelection({
    elements: s.selection,
    wire: s.selectedWire,
    node: s.selectedNode,
    annotations: s.selectedAnnotations,
  });
  if (!box) return;
  // A plain object: a DOMRect cannot be spread.
  const { left, top, right, bottom } = canvas.getBoundingClientRect();
  const { panels, covers } = whereTheyStand(els, () => ({
    panels: els.map((el) => el.getBoundingClientRect()),
    covers: scanCanvasCover(canvas, document.querySelector('.ole-selection-toolbar')).covers,
  }));
  const [dx, dy] = clearShift(box, panels, covers, { left, top, right, bottom });
  if (!dx && !dy) return;
  const { tx, ty } = api.getViewport();
  slideTo(tx + dx, ty + dy);
}

/** `panel`: which form of the properties is open, if any. */
export function useKeepSelectionClear(panel: string | null): void {
  const key = useEditorStore(
    (s) =>
      `${s.selection.join(',')}|${s.selectedWire ?? ''}|${s.selectedNode ?? ''}|${s.selectedAnnotations.join(',')}`,
  );
  useEffect(() => {
    if (!panel) return;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = (wait: number) => {
      clearTimeout(timer);
      // Two frames: the panel's own size has to land first.
      timer = setTimeout(() => {
        raf = requestAnimationFrame(() => {
          raf = requestAnimationFrame(moveClear);
        });
      }, wait);
    };
    // Pressed again: something else is going on.
    const onDown = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
    const onUp = (e: PointerEvent) => {
      if (arePointersDown()) return;
      window.removeEventListener('pointerup', onUp, true);
      go(e.pointerType === 'mouse' ? DOUBLE_CLICK_MS : 0);
    };
    if (arePointersDown()) window.addEventListener('pointerup', onUp, true);
    else go(0);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      onDown();
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [key, panel]);
}
