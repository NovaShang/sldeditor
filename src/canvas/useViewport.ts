/**
 * Pan/zoom viewport. State lives on refs and is pushed straight to the SVG
 * `<g transform>` and the parent's `--canvas-scale` CSS variable; React is
 * deliberately not involved during gestures so we don't re-render on every
 * wheel tick or pointer move.
 *
 * Exposes `screenToSvg()` so future tools (select, wire, place) can convert
 * pointer events to canvas coordinates without owning their own viewport.
 */

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  dispatchSyntheticPointerCancel,
  isSyntheticPointerCancel,
} from './synthetic-pointer-cancel';
import {
  touchGestureBase,
  touchGestureViewport,
  type TouchGestureBase,
} from './touch-gesture';
import { replayGesture } from './gesture';
import { useWheelDevice } from './wheel-device';
import { createWheelReader } from './wheel-input';
import { PIN_DOT_MIN_SCALE } from './wire-drag';
import { publishScale } from './zoom-bus';
import { isTypingKeyEvent } from '../lib/text-entry';
import { noFling } from '../lib/no-fling';

export interface Viewport {
  tx: number;
  ty: number;
  scale: number;
}

export interface ViewportApi {
  /** Convert a clientX/Y (CSS pixels relative to the viewport) → SVG coords. */
  screenToSvg(clientX: number, clientY: number): [number, number];
  /** Read-only snapshot of the current transform. */
  getViewport(): Viewport;
  /** Update one or more viewport fields. */
  setViewport(patch: Partial<Viewport>): void;
  /** Subscribe to viewport changes; returns an unsubscribe fn. */
  subscribe(listener: (vp: Viewport) => void): () => void;
  /** Act on a wheel event as if it had happened on the canvas. For chrome that
   *  floats over the drawing, so a gesture does not stop at its edge. */
  wheel(e: WheelEvent): void;
}

const MIN_SCALE = 0.1;
const MAX_SCALE = 8;
const CSS_SCALE_DELAY_MS = 90;
const GESTURE_EVENTS = ['gesturestart', 'gesturechange', 'gestureend'];

export interface ViewportOptions {
  /**
   * Publish the live scale on the module-level `zoom-bus` (what the editor's
   * zoom-percentage readout listens to). Default true. A viewer instance
   * passes false so several canvases on one page don't fight over it.
   */
  shared?: boolean;
}

export function useViewport(
  hostRef: RefObject<HTMLDivElement | null>,
  groupRef: RefObject<SVGGElement | null>,
  initial: Viewport = { tx: 0, ty: 0, scale: 1 },
  options: ViewportOptions = {},
): ViewportApi {
  const shared = options.shared ?? true;
  const vp = useRef<Viewport>({ ...initial });
  const wheelRef = useRef<((e: WheelEvent) => void) | null>(null);
  const appliedScale = useRef<number | null>(null);
  const cssTimer = useRef<number | undefined>(undefined);
  const listeners = useRef(new Set<(vp: Viewport) => void>());

  // Every shape inherits `--canvas-scale`, so setting it makes the browser work
  // out all their styles again: about half the time of a zoom frame on a
  // large drawing. It only sizes click targets, so it waits for the zoom to
  // come to rest.
  const publishScaleToCss = () => {
    const host = hostRef.current;
    if (!host) return;
    appliedScale.current = vp.current.scale;
    host.style.setProperty('--canvas-scale', String(vp.current.scale));
    host.toggleAttribute('data-overview', vp.current.scale < PIN_DOT_MIN_SCALE);
  };

  // Apply transform on the SVG group, then notify subscribers.
  const apply = () => {
    const g = groupRef.current;
    const host = hostRef.current;
    if (g) {
      g.setAttribute(
        'transform',
        `translate(${vp.current.tx} ${vp.current.ty}) scale(${vp.current.scale})`,
      );
    }
    if (host && appliedScale.current === null) publishScaleToCss();
    else if (host && appliedScale.current !== vp.current.scale) {
      window.clearTimeout(cssTimer.current);
      cssTimer.current = window.setTimeout(() => {
        publishScaleToCss();
        replayGesture(); // other click targets under the pointer
      }, CSS_SCALE_DELAY_MS);
    }
    if (shared) publishScale(vp.current.scale);
    if (listeners.current.size > 0) {
      const snapshot = { ...vp.current };
      for (const fn of listeners.current) fn(snapshot);
    }
    replayGesture();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let panning = false;
    let panPointerId = -1;
    let middlePan = false;
    let panStartX = 0;
    let panStartY = 0;
    let panStartTx = 0;
    let panStartTy = 0;
    let spaceDown = false;
    /** The press now under way, or just over, belongs to the view. */
    let viewPress = false;
    let toolCursor = '';
    const restoreCursor = () => {
      // Unless the tool has changed meanwhile and brought its own.
      if (/^grab/.test(host.style.cursor)) host.style.cursor = toolCursor;
    };
    const letGoOfSpace = () => {
      if (!spaceDown) return;
      spaceDown = false;
      if (!panning) restoreCursor();
    };

    // ---- Multi-touch pinch / two-finger pan -----------------------------
    // iPad/iPhone have no wheel events, so pinch-zoom + two-finger pan are
    // the only way to navigate the canvas. We track every active touch
    // pointer; once two are down we hijack all touch events (capture phase
    // + stopPropagation) so the active tool stops receiving them and the
    // viewport handles pan/zoom directly. Hijack lasts until all touches
    // lift, so the trailing finger of a pinch never accidentally restarts
    // a tool gesture — it keeps panning the view instead.
    //
    // Every change in the number of fingers re-bases the gesture on the
    // current view and the fingers still down, so lifting (or adding) a
    // finger never makes the view jump.
    const touches = new Map<number, { x: number; y: number }>();
    let base: TouchGestureBase | null = null;
    let touchHijack = false;

    const localPoints = (): [number, number][] => {
      const rect = host.getBoundingClientRect();
      return [...touches.values()]
        .slice(0, 2)
        .map((p) => [p.x - rect.left, p.y - rect.top] as [number, number]);
    };
    const rebase = () => {
      base = touches.size > 0 ? touchGestureBase(vp.current, localPoints()) : null;
    };

    const onTouchPointerDownCap = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size >= 2 && !touchHijack) {
        touchHijack = true;
        // Cancel any in-progress single-touch tool gesture (drag, marquee,
        // wire, etc.) so it doesn't keep mutating state while we pinch.
        // Synthetic pointercancel fires the tool's existing cleanup path;
        // onTouchPointerUpCap knows it is synthetic and keeps the finger.
        for (const id of touches.keys()) {
          if (id === e.pointerId) continue;
          dispatchSyntheticPointerCancel(host, id);
          // Its release must come back here, wherever the finger ends up.
          try {
            host.setPointerCapture(id);
          } catch {
            /* already lifted */
          }
        }
      }
      if (touchHijack) {
        rebase();
        e.stopPropagation();
        e.preventDefault();
        try {
          host.setPointerCapture(e.pointerId);
        } catch {
          /* capture may fail if the pointer was already released */
        }
      }
    };

    const onTouchPointerMoveCap = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!touches.has(e.pointerId)) return;
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!touchHijack) return;
      e.stopPropagation();
      if (!base) return;
      const next = touchGestureViewport(base, localPoints(), MIN_SCALE, MAX_SCALE);
      vp.current.tx = next.tx;
      vp.current.ty = next.ty;
      vp.current.scale = next.scale;
      apply();
    };

    const onTouchPointerUpCap = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      // Our own cancel, sent to stop the tool: the finger is still down.
      if (isSyntheticPointerCancel(e)) return;
      if (!touches.has(e.pointerId)) return;
      touches.delete(e.pointerId);
      if (touchHijack) {
        e.stopPropagation();
        if (host.hasPointerCapture?.(e.pointerId)) {
          try {
            host.releasePointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
        rebase();
        if (touches.size === 0) {
          touchHijack = false;
        }
      }
    };

    /** Zoom by `factor`, keeping the point at this client position in place. */
    const zoomAt = (clientX: number, clientY: number, factor: number) => {
      const rect = host.getBoundingClientRect();
      const cx = clientX - rect.left;
      const cy = clientY - rect.top;
      const next = clamp(vp.current.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = next / vp.current.scale;
      vp.current.tx = cx - (cx - vp.current.tx) * ratio;
      vp.current.ty = cy - (cy - vp.current.ty) * ratio;
      vp.current.scale = next;
    };

    const wheel = createWheelReader(useWheelDevice.getState, /Linux/.test(navigator.platform));
    // A pinch arrives as a wheel event with `ctrlKey` set and no key press.
    let ctrlDown = false;
    const onCtrlKey = (e: KeyboardEvent) => {
      if (e.key === 'Control') ctrlDown = e.type === 'keydown';
    };
    const onBlur = () => {
      ctrlDown = false;
      // Let go of in another window: the next press is a press again.
      letGoOfSpace();
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const action = wheel.read(e, ctrlDown);
      if (action.type === 'zoom') {
        zoomAt(e.clientX, e.clientY, action.factor);
      } else {
        vp.current.tx -= action.dx;
        vp.current.ty -= action.dy;
      }
      apply();
    };
    wheelRef.current = onWheel;

    // Safari on a Mac reports a trackpad pinch as gesture events instead. On a
    // touch screen they come on top of the pointer events handled above.
    let gestureScale = 1;
    const onGesture = (ev: Event) => {
      if (touches.size > 0) return;
      const e = ev as Event & { scale: number; clientX: number; clientY: number };
      e.preventDefault();
      useWheelDevice.getState().setTrackpad(true);
      if (e.type === 'gesturechange' && e.scale > 0) {
        zoomAt(e.clientX, e.clientY, e.scale / gestureScale);
        apply();
      }
      gestureScale = e.type === 'gesturechange' ? e.scale : 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      // Middle-click pan, or space-held + left-click pan.
      const isMiddle = e.button === 1;
      const isSpaceLeft = spaceDown && e.button === 0;
      viewPress = isMiddle || isSpaceLeft;
      if (!viewPress) return;
      if (!spaceDown && !panning) toolCursor = host.style.cursor;
      e.preventDefault();
      // This press is the view's alone: neither the tool in hand nor a grip
      // under the pointer hears of it, and so not of its release either.
      e.stopImmediatePropagation();
      panning = true;
      middlePan = isMiddle;
      panPointerId = e.pointerId;
      panStartX = e.clientX;
      panStartY = e.clientY;
      panStartTx = vp.current.tx;
      panStartTy = vp.current.ty;
      host.setPointerCapture(e.pointerId);
      host.style.cursor = 'grabbing';
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!panning || e.pointerId !== panPointerId) return;
      // Moved, not only pressed: a tap with three fingers is a middle click too.
      if (middlePan && Math.hypot(e.clientX - panStartX, e.clientY - panStartY) > 4) {
        middlePan = false;
        useWheelDevice.getState().setTrackpad(false);
      }
      vp.current.tx = panStartTx + (e.clientX - panStartX);
      vp.current.ty = panStartTy + (e.clientY - panStartY);
      apply();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (panning && e.pointerId === panPointerId) {
        panning = false;
        host.releasePointerCapture(e.pointerId);
        if (spaceDown) host.style.cursor = 'grab';
        else restoreCursor();
      }
    };
    const onClickCap = (e: MouseEvent) => {
      if (viewPress) e.stopImmediatePropagation();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !spaceDown) {
        // Don't hijack a space typed into a name or note.
        if (isTypingKeyEvent(e)) return;
        spaceDown = true;
        if (!panning) toolCursor = host.style.cursor;
        host.style.cursor = 'grab';
        e.preventDefault();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') letGoOfSpace();
    };

    host.addEventListener('wheel', onWheel, { passive: false });
    const flingBack = noFling(host);
    for (const type of GESTURE_EVENTS) host.addEventListener(type, onGesture, { passive: false });
    window.addEventListener('keydown', onCtrlKey, true);
    window.addEventListener('keyup', onCtrlKey, true);
    window.addEventListener('blur', onBlur);
    // First of all listeners, before the tool's own on this same element.
    host.addEventListener('pointerdown', onPointerDown, { capture: true });
    host.addEventListener('click', onClickCap, { capture: true });
    host.addEventListener('dblclick', onClickCap, { capture: true });
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointercancel', onPointerUp);
    // Touch handlers run in the capture phase so they can stopPropagation()
    // and prevent the active tool from receiving the events while pinch is
    // in progress.
    host.addEventListener('pointerdown', onTouchPointerDownCap, { capture: true });
    host.addEventListener('pointermove', onTouchPointerMoveCap, { capture: true });
    host.addEventListener('pointerup', onTouchPointerUpCap, { capture: true });
    host.addEventListener('pointercancel', onTouchPointerUpCap, { capture: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    apply();

    return () => {
      window.clearTimeout(cssTimer.current);
      appliedScale.current = null;
      host.removeEventListener('wheel', onWheel);
      flingBack();
      for (const type of GESTURE_EVENTS) host.removeEventListener(type, onGesture);
      window.removeEventListener('keydown', onCtrlKey, true);
      window.removeEventListener('keyup', onCtrlKey, true);
      window.removeEventListener('blur', onBlur);
      wheelRef.current = null;
      host.removeEventListener('pointerdown', onPointerDown, { capture: true });
      host.removeEventListener('click', onClickCap, { capture: true });
      host.removeEventListener('dblclick', onClickCap, { capture: true });
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointercancel', onPointerUp);
      host.removeEventListener('pointerdown', onTouchPointerDownCap, { capture: true });
      host.removeEventListener('pointermove', onTouchPointerMoveCap, { capture: true });
      host.removeEventListener('pointerup', onTouchPointerUpCap, { capture: true });
      host.removeEventListener('pointercancel', onTouchPointerUpCap, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One api object per mount. Everything it touches lives on refs, so a
  // stable identity is safe — and consumers that key effects on it (the
  // viewer's fit-on-change, the editor's viewport-bus registration) must not
  // see a fresh object every render.
  return useMemo<ViewportApi>(() => ({
    screenToSvg(clientX: number, clientY: number) {
      const host = hostRef.current;
      if (!host) return [clientX, clientY];
      const rect = host.getBoundingClientRect();
      const x = (clientX - rect.left - vp.current.tx) / vp.current.scale;
      const y = (clientY - rect.top - vp.current.ty) / vp.current.scale;
      return [x, y];
    },
    getViewport() {
      return { ...vp.current };
    },
    setViewport(patch: Partial<Viewport>) {
      if (patch.tx !== undefined) vp.current.tx = patch.tx;
      if (patch.ty !== undefined) vp.current.ty = patch.ty;
      if (patch.scale !== undefined)
        vp.current.scale = clamp(patch.scale, MIN_SCALE, MAX_SCALE);
      apply();
    },
    wheel(e) {
      wheelRef.current?.(e);
    },
    subscribe(listener) {
      listeners.current.add(listener);
      return () => {
        listeners.current.delete(listener);
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
