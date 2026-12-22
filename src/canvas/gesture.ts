/**
 * The one pointer gesture in progress on the canvas, whoever runs it: a tool
 * (wire, move, box select, bus, shapes) or a grip (bus end, wire corner,
 * symbol size, annotation size).
 *
 * A gesture has exactly one end. It used to have several ways of not ending:
 * a release over a toolbar never reached the canvas, a grip that unmounted
 * mid-drag took its listeners with it, and Esc only knew about the selection.
 * So everything that can end a gesture lives here:
 *
 *   - moves and the release are heard on `window`, wherever the pointer is;
 *   - the canvas captures the pointer from the first movement on, so a release
 *     outside the browser window arrives too. Not on the press itself: that
 *     would retarget the `click` / `dblclick` of a press that never moves;
 *   - Esc, `pointercancel`, a lost capture, the window losing focus and a
 *     mouse that comes back with no button held all cancel it. Cancelling
 *     leaves the drawing as it was before the press.
 */

export interface GestureHandlers {
  move?(e: PointerEvent): void;
  up?(e: PointerEvent): void;
  /** Put everything back; nothing of the gesture may stay. */
  cancel(): void;
}

interface ActiveGesture extends GestureHandlers {
  pointerId: number;
  touch: boolean;
  /** Takes the pointer capture. Never a grip: grips unmount mid-drag. */
  host: Element;
  start: [number, number];
  dragging: boolean;
  dispose(): void;
}

/** Screen px the pointer travels before a press counts as a drag. */
const DRAG_PX = 3;

let active: ActiveGesture | null = null;
const listeners = new Set<(dragging: boolean) => void>();

/** True once the pressed pointer has really moved. */
export function isDragging(): boolean {
  return active?.dragging ?? false;
}

/** Runs synchronously when a drag starts and ends. */
export function subscribeDragging(fn: (dragging: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** True when this event belongs to the gesture in progress. */
export function isGesturePointer(e: PointerEvent): boolean {
  return active !== null && active.pointerId === e.pointerId;
}

/** Follow `down`'s pointer until it is released or the gesture is cancelled. */
export function trackGesture(down: PointerEvent, host: Element, handlers: GestureHandlers): void {
  cancelGesture();

  const mine = (e: PointerEvent) => active === gesture && e.pointerId === gesture.pointerId;
  const onMove = (e: PointerEvent) => {
    if (!mine(e)) return;
    // The release happened where nobody could see it.
    if (e.pointerType === 'mouse' && e.isTrusted && e.buttons === 0) {
      cancelGesture();
      return;
    }
    follow(gesture, e);
    gesture.move?.(e);
  };
  const onUp = (e: PointerEvent) => {
    if (!mine(e)) return;
    // A fast flick can be released before any move was seen.
    follow(gesture, e, false);
    // Ended first: a handler that switches tools must not cancel it. What
    // hides during a drag comes back last, or it would cover the landing.
    release(gesture);
    try {
      gesture.up?.(e);
    } finally {
      settle(gesture);
    }
  };
  const onCancel = (e: PointerEvent) => {
    if (mine(e)) cancelGesture();
  };
  const onLostCapture = (e: PointerEvent) => {
    // Also fires when capture passes from the pressed shape to the canvas.
    if (mine(e) && gesture.dragging && !hasCapture(gesture)) cancelGesture();
  };
  const onBlur = () => cancelGesture();
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    // This Esc means the gesture, not the selection, the tool or a dialog.
    e.preventDefault();
    e.stopImmediatePropagation();
    cancelGesture();
  };

  const gesture: ActiveGesture = {
    ...handlers,
    pointerId: down.pointerId,
    touch: down.pointerType === 'touch',
    host,
    start: [down.clientX, down.clientY],
    dragging: false,
    dispose() {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      window.removeEventListener('lostpointercapture', onLostCapture, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown, true);
    },
  };
  active = gesture;
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('lostpointercapture', onLostCapture, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('keydown', onKeyDown, true);
}

/** Cancel the gesture in progress. False when there is none. */
export function cancelGesture(): boolean {
  const g = active;
  if (!g) return false;
  release(g);
  try {
    g.cancel();
  } finally {
    settle(g);
  }
  return true;
}

function release(g: ActiveGesture): void {
  active = null;
  g.dispose();
  // A finger stays captured until it lifts: the viewport counts the fingers on
  // the canvas and would miss one lifted over a toolbar.
  if (!g.touch && hasCapture(g)) {
    try {
      g.host.releasePointerCapture(g.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  }
}

function settle(g: ActiveGesture): void {
  if (g.dragging) for (const l of listeners) l(false);
}

function follow(g: ActiveGesture, e: PointerEvent, capture = true): void {
  if (g.dragging) return;
  if (Math.hypot(e.clientX - g.start[0], e.clientY - g.start[1]) < DRAG_PX) return;
  g.dragging = true;
  if (capture) {
    try {
      g.host.setPointerCapture(g.pointerId);
    } catch {
      /* no such pointer (scripted events) */
    }
  }
  for (const l of listeners) l(true);
}

function hasCapture(g: ActiveGesture): boolean {
  return g.host.hasPointerCapture?.(g.pointerId) ?? false;
}

/**
 * The gesture of a grip drawn over the selection. Same rules as a tool's; a
 * press that never moves does nothing, and the resize cursor stays while the
 * canvas holds the pointer.
 */
export function trackGrip(
  down: { nativeEvent: PointerEvent; currentTarget: Element },
  cursor: string,
  handlers: Required<GestureHandlers>,
): void {
  const host = down.currentTarget.closest<HTMLElement>('.ole-canvas-root');
  if (!host) return;
  let before: string | null = null;
  const restore = () => {
    if (before !== null) host.style.cursor = before;
  };
  trackGesture(down.nativeEvent, host, {
    move(e) {
      if (!isDragging()) return;
      if (before === null) {
        before = host.style.cursor;
        host.style.cursor = cursor;
      }
      handlers.move(e);
    },
    up(e) {
      restore();
      // Released in one flick: the grip still goes where the pointer went.
      if (before === null && Math.hypot(e.clientX - down.nativeEvent.clientX, e.clientY - down.nativeEvent.clientY) >= DRAG_PX) {
        handlers.move(e);
      }
      handlers.up(e);
    },
    cancel() {
      restore();
      handlers.cancel();
    },
  });
}
