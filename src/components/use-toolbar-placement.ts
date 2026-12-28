/**
 * Keeps the selection toolbar beside the selection.
 *
 * Choosing a place and following the drawing are separate. The place is chosen
 * when the selection, the drawing or the page around it changes, and once the
 * view has come to rest; in between the bar keeps its side and moves with the drawing, so
 * nothing jumps under a pan or a zoom. It also stays put while the pointer is
 * on it: rotating three times must not need three different targets.
 *
 * Position and orientation are written to the node, never through React.
 */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { getViewportApi } from '../canvas';
import { isDragging, subscribeDragging } from '../canvas/gesture';
import { useEditorStore } from '../store';
import { createCoverReader, watchCanvasCover, type Cover } from './canvas-cover';
import {
  isUpright,
  placeContextualToolbar,
  spotRect,
  WEIGHT,
  type Obstacle,
  type ScreenBox,
  type ToolbarSpot,
} from './contextual-toolbar-place';
import {
  toolbarAnchor,
  toolbarObstacles,
  type ToolbarTarget,
  type ToScreen,
} from './contextual-toolbar-scene';

/** The view is at rest after this long without a change. */
const SETTLE_MS = 140;
/** Farthest the bar goes from the selection, bar included. */
const REACH_PX = 360;

/** A panel that slides or grows is followed for this long. */
const FOLLOW_MS = 500;
/** Air between the bar and anything over the canvas. */
const COVER_GAP_PX = 6;

/** Sent to the bar when its surroundings were looked at again, for what is
 *  attached to it. */
export const TOOLBAR_PLACED = 'ole-toolbar-placed';

const withGap = (b: ScreenBox): Obstacle => ({
  left: b.left - COVER_GAP_PX,
  right: b.right + COVER_GAP_PX,
  top: b.top - COVER_GAP_PX,
  bottom: b.bottom + COVER_GAP_PX,
  weight: WEIGHT.chrome,
});

const meet = (a: ScreenBox, b: ScreenBox) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const signature = (boxes: readonly ScreenBox[]) =>
  boxes.map((b) => `${b.left},${b.top},${b.right},${b.bottom}`).join(' ');

export function useToolbarPlacement(
  ref: RefObject<HTMLDivElement | null>,
  target: ToolbarTarget,
  visible: boolean,
  /** Changes when the bar is another element. */
  form: unknown = null,
): void {
  const { elements, wire, node, band } = target;
  const spot = useRef<ToolbarSpot | null>(null);
  // Outlives a selection: it knows the page from before a dialog opened.
  const reader = useRef<ReturnType<typeof createCoverReader> | null>(null);

  // Before paint: a new selection never shows the bar where the last one was.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!visible) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';
    spot.current = null;

    const wanted: ToolbarTarget = { elements, wire, node, band };
    let raf = 0;
    /** Pointer on the bar, or a finger's last tap was. */
    let held = false;
    let stale = true;
    let settleAt = 0;
    let seenView = '';
    let seenArea = '';
    let model = useEditorStore.getState().internal;
    let shown: ScreenBox | null = null;
    let cover: Cover[] = [];
    /** The page changed since the cover was read. */
    let coverStale = true;
    let followUntil = 0;
    let readThisFrame = false;
    const read = (reader.current ??= createCoverReader());

    const hide = () => {
      el.style.visibility = 'hidden';
      shown = null;
    };

    const place = () => {
      const root = document.querySelector('.ole-canvas-root');
      const api = getViewportApi();
      if (!root || !api) return;
      // A dragged selection is where its preview is, not where the model has
      // it, and the spot beside it is wanted for the drop.
      if (isDragging()) {
        stale = coverStale = true;
        return hide();
      }
      const r = root.getBoundingClientRect();
      const vp = api.getViewport();
      const view: ToScreen = { x: r.left + vp.tx, y: r.top + vp.ty, scale: vp.scale };
      const now = performance.now();
      const viewKey = `${vp.tx} ${vp.ty} ${vp.scale}`;
      const areaKey = `${r.left} ${r.top} ${r.width} ${r.height}`;
      const { diagram, internal } = useEditorStore.getState();
      if (viewKey !== seenView) {
        // Not the first look at it: something moves.
        if (seenView) settleAt = now + SETTLE_MS;
        seenView = viewKey;
        held = false;
      }
      if (areaKey !== seenArea) {
        // The page gave the canvas another place.
        seenArea = areaKey;
        held = false;
        stale = coverStale = true;
      }
      if (internal !== model) {
        model = internal;
        stale = coverStale = true;
      }
      if (settleAt && now >= settleAt) {
        settleAt = 0;
        stale = coverStale = true;
      }
      // Not while the view moves: its readout changes with every step.
      let looked = false;
      if ((coverStale || now < followUntil) && !(settleAt && spot.current)) {
        looked = true;
        const next = read(root, el, now);
        readThisFrame = true;
        coverStale = next.leaving;
        if (signature(next.covers) !== signature(cover)) {
          stale = true;
          // The pointer rests on a bar that something has come to lie over.
          if (shown && next.covers.some((c) => meet(c, shown!))) held = false;
        }
        cover = next.covers;
        watch?.track(cover);
      }
      if (held && shown) {
        if (looked) el.dispatchEvent(new Event(TOOLBAR_PLACED));
        return;
      }

      const area: ScreenBox = {
        left: Math.max(r.left, 0),
        right: Math.min(r.right, window.innerWidth),
        top: Math.max(r.top, 0),
        bottom: Math.min(r.bottom, window.innerHeight),
      };
      const box = toolbarAnchor(diagram, internal, wanted, view, area);
      if (!box) return hide();

      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const size = { long: Math.max(w, h), short: Math.min(w, h) };
      let moved = false;
      if (stale || !spot.current) {
        stale = false;
        const reach = {
          left: box.left - REACH_PX,
          right: box.right + REACH_PX,
          top: box.top - REACH_PX,
          bottom: box.bottom + REACH_PX,
        };
        const before = spot.current;
        spot.current = placeContextualToolbar(
          box,
          size,
          area,
          [...toolbarObstacles(diagram, internal, wanted, view, reach), ...cover.map(withGap)],
          before,
        );
        moved = before !== null && before !== spot.current;
      }
      const { side } = spot.current;
      if (el.dataset.side !== side) {
        el.dataset.side = side;
        el.style.flexDirection = isUpright(side) ? 'column' : 'row';
      }
      const at = spotRect(spot.current, box, size, area);
      if (!shown || at.left !== shown.left || at.top !== shown.top) {
        el.style.transform = `translate3d(${Math.round(at.left)}px, ${Math.round(at.top)}px, 0)`;
      }
      if (!shown) el.style.visibility = '';
      else if (moved) el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      shown = at;
      if (looked) el.dispatchEvent(new Event(TOOLBAR_PLACED));
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      readThisFrame = false;
      place();
    };
    const root = document.querySelector('.ole-canvas-root');
    const watch =
      root &&
      watchCanvasCover(root, el, (moving) => {
        coverStale = true;
        if (moving) followUntil = performance.now() + FOLLOW_MS;
        // In the frame of the change; the rest of a burst waits for the next.
        if (!readThisFrame) place();
      });

    const hold = () => {
      held = true;
    };
    const release = (e: PointerEvent) => {
      // A lifted finger leaves too, but its next tap goes to the same place.
      if (e.pointerType !== 'mouse') return;
      held = false;
    };
    const elsewhere = (e: Event) => {
      if (!el.contains(e.target as Node)) held = false;
    };
    el.addEventListener('pointerenter', hold);
    el.addEventListener('pointerleave', release);
    window.addEventListener('pointerdown', elsewhere, true);
    // Hidden in the same event that starts the drag, before it is acted on;
    // back once the drop is in the model.
    const offDrag = subscribeDragging((dragging) => {
      if (dragging) hide();
      stale = coverStale = true;
      place();
    });
    hide();
    tick();
    return () => {
      cancelAnimationFrame(raf);
      offDrag();
      watch?.stop();
      el.removeEventListener('pointerenter', hold);
      el.removeEventListener('pointerleave', release);
      window.removeEventListener('pointerdown', elsewhere, true);
    };
  }, [ref, elements, wire, node, band, visible, form]);

  // A zoom or a slide goes on when the bar comes under the pointer.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => getViewportApi()?.wheel(e);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref]);
}
