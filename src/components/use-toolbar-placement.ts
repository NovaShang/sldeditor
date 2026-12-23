/**
 * Keeps the selection toolbar beside the selection.
 *
 * Choosing a place and following the drawing are separate. The place is chosen
 * when the selection or the drawing changes and once the view has come to
 * rest; in between the bar keeps its side and moves with the drawing, so
 * nothing jumps under a pan or a zoom. It also stays put while the pointer is
 * on it: rotating three times must not need three different targets.
 *
 * Position and orientation are written to the node, never through React.
 */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { getViewportApi } from '../canvas';
import { isDragging, subscribeDragging } from '../canvas/gesture';
import { useEditorStore } from '../store';
import { boxesOverCanvas } from './canvas-cover';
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

/** Panels open and close beside the selection; look again this often. */
const COVER_CHECK_MS = 300;
/** Air between the bar and anything over the canvas. */
const COVER_GAP_PX = 6;

function coverObstacles(canvas: Element, bar: Element): Obstacle[] {
  return boxesOverCanvas(canvas, bar).map((b) => ({
    left: b.left - COVER_GAP_PX,
    right: b.right + COVER_GAP_PX,
    top: b.top - COVER_GAP_PX,
    bottom: b.bottom + COVER_GAP_PX,
    weight: WEIGHT.chrome,
  }));
}

const signature = (boxes: readonly ScreenBox[]) =>
  boxes.map((b) => `${b.left},${b.top},${b.right},${b.bottom}`).join(' ');

export function useToolbarPlacement(
  ref: RefObject<HTMLDivElement | null>,
  target: ToolbarTarget,
  visible: boolean,
): void {
  const { elements, wire, node } = target;
  const spot = useRef<ToolbarSpot | null>(null);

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

    const wanted: ToolbarTarget = { elements, wire, node };
    let raf = 0;
    /** Pointer on the bar, or a finger's last tap was. */
    let held = false;
    let stale = true;
    let settleAt = 0;
    let seen = '';
    let model = useEditorStore.getState().internal;
    let shown: ScreenBox | null = null;
    let cover: Obstacle[] = [];
    let coverAt = -Infinity;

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
        stale = true;
        return hide();
      }
      const r = root.getBoundingClientRect();
      const vp = api.getViewport();
      const view: ToScreen = { x: r.left + vp.tx, y: r.top + vp.ty, scale: vp.scale };
      const now = performance.now();
      const key = `${view.x} ${view.y} ${view.scale} ${r.width} ${r.height}`;
      const { diagram, internal } = useEditorStore.getState();
      if (key !== seen) {
        // Not the first look at it: something moves.
        if (seen) settleAt = now + SETTLE_MS;
        seen = key;
        held = false;
      }
      if (internal !== model) {
        model = internal;
        stale = true;
      }
      if (settleAt && now >= settleAt) {
        settleAt = 0;
        stale = true;
      }
      if (stale || now - coverAt > COVER_CHECK_MS) {
        const next = coverObstacles(root, el);
        coverAt = now;
        if (signature(next) !== signature(cover)) stale = true;
        cover = next;
      }
      if (held && shown) return;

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
          [...toolbarObstacles(diagram, internal, wanted, view, reach), ...cover],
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
    };
    const tick = () => {
      raf = requestAnimationFrame(tick);
      place();
    };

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
      stale = true;
      place();
    });
    hide();
    tick();
    return () => {
      cancelAnimationFrame(raf);
      offDrag();
      el.removeEventListener('pointerenter', hold);
      el.removeEventListener('pointerleave', release);
      window.removeEventListener('pointerdown', elsewhere, true);
    };
  }, [ref, elements, wire, node, visible]);

  // A zoom or a slide goes on when the bar comes under the pointer.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => getViewportApi()?.wheel(e);
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ref]);
}
