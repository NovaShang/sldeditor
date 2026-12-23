/**
 * What a `wheel` event means on the canvas.
 *
 *   mouse wheel                  zoom
 *   Ctrl / Cmd + mouse wheel     zoom in smaller steps
 *   trackpad two-finger slide    pan
 *   pinch                        zoom
 *   Shift + mouse wheel, tilt    pan sideways
 *
 * The browser does not say whether an event came from a wheel or a trackpad,
 * so `classify` reads the traces each leaves (see there). Two things keep the
 * answer steady: it holds until the events pause for `GESTURE_GAP_MS`, which
 * covers a slide with its momentum tail, and an event that carries no trace at
 * all is taken to come from the device seen last.
 *
 * Known to be wrong:
 *   - A Magic Mouse sends exactly what a trackpad sends: it pans.
 *   - So does a mouse whose driver replaces the wheel with smooth scrolling.
 *   - Touchpads whose driver pretends to be a wheel (old Windows and Linux
 *     drivers): they zoom.
 *   - Changing from trackpad to mouse without a pause: the mouse pans until
 *     the events stop for a moment.
 */

export type WheelSource = 'mouse' | 'trackpad';

/** The fields of a WheelEvent that matter. */
export interface WheelSample {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  timeStamp: number;
  /** Chrome, Edge and Safari; 120 per notch of a wheel. */
  wheelDeltaX?: number;
  wheelDeltaY?: number;
}

export type WheelAction =
  | { type: 'zoom'; factor: number }
  | { type: 'pan'; dx: number; dy: number };

/** Zoom of one wheel notch. Out is the exact inverse of in. */
export const NOTCH_ZOOM = 1.16;
export const FINE_NOTCH_ZOOM = 1.08;
/** Zoom per px of pinch: browsers report 100 px for a factor of e. */
const PINCH_RATE = Math.log(1.02);
/** Zoom per px of a two-finger slide with Ctrl or Cmd held down. */
const SLIDE_ZOOM_RATE = 0.004;
/** One event never zooms by more than this, whatever the driver sends. */
const MAX_NOTCHES = 3;
const MAX_LN_STEP = Math.log(1.6);

/** A pause this long ends a gesture. Momentum events come every 8 to 50 ms. */
export const GESTURE_GAP_MS = 250;

const DELTA_PIXEL = 0;
const DELTA_LINE = 1;
const PAGE_ZOOMS = [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 0.9, 0.8, 0.75, 2 / 3, 0.5];

/**
 * macOS reports a mouse wheel in tenths of a tick, held in 16.16 fixed point
 * and times 40: a slow notch is 4.000244140625 px. Trackpads send whole
 * pixels. Browser zoom divides the value.
 */
function isMacNotch(delta: number): boolean {
  return PAGE_ZOOMS.some((z) => {
    const px = Math.abs(delta) * z;
    const tenths = Math.round(px / 4);
    if (tenths % 5 === 0) return false; // a whole number of px, like any other
    return Math.abs(px - (Math.round(tenths * 6553.6) / 65536) * 40) < 2e-5;
  });
}

/** `sure: false` when the event itself does not tell. */
function classify(e: WheelSample): { source: WheelSource; sure: boolean } {
  const mouse = { source: 'mouse', sure: true } as const;
  const trackpad = { source: 'trackpad', sure: true } as const;
  // Firefox counts lines for a wheel and pixels for a trackpad.
  if (e.deltaMode !== DELTA_PIXEL) return mouse;
  // A wheel turns about one axis at a time.
  if (e.deltaX !== 0 && e.deltaY !== 0) return trackpad;

  const px = Math.abs(e.deltaY || e.deltaX);
  if (isMacNotch(px)) return mouse;

  const ticks = Math.abs((e.deltaY ? e.wheelDeltaY : e.wheelDeltaX) ?? 0);
  if (ticks > 0) {
    // Exactly 3 for a trackpad and 1.2 for a wheel at the usual three lines
    // per notch, both times the browser zoom.
    const perPx = ticks / px;
    // High-resolution wheels send fractions of a notch.
    if (ticks % 120 !== 0) return perPx < 2.1 ? mouse : trackpad;
    // Whole notches; but 40 px of trackpad reads as one too.
    if (perPx < 12 && Math.abs(perPx - 3) > 0.01) return mouse;
  }
  return { source: px >= 50 ? 'mouse' : 'trackpad', sure: false };
}

/** Signed notches of a mouse event; positive turns towards the user. */
function notches(e: WheelSample): number {
  const delta = e.deltaY || e.deltaX;
  if (delta === 0) return 0;
  const size = Math.abs(delta);
  const ticks = Math.abs((e.deltaY ? e.wheelDeltaY : e.wheelDeltaX) ?? 0);
  let n: number;
  if (e.deltaMode === DELTA_LINE) {
    // Lines per notch are a system setting, so whole lines are one notch.
    n = Number.isInteger(size) ? Math.max(1, Math.round(size / 3)) : size / 3;
  } else if (e.deltaMode !== DELTA_PIXEL) {
    n = 1;
  } else if (isMacNotch(size) || Math.abs(ticks / size - 3) < 0.01) {
    // A Mac: one event per notch; the size says how fast the wheel turns.
    n = Math.min(1, Math.max(0.5, size / 40));
  } else {
    n = ticks > 0 && ticks / size < 12 ? ticks / 120 : size / 100;
  }
  return Math.sign(delta) * Math.min(n, MAX_NOTCHES);
}

export interface WheelReader {
  /** `ctrlDown`: the Ctrl key is really held. A pinch also sets `ctrlKey`. */
  read(e: WheelSample, ctrlDown: boolean): WheelAction;
}

export function createWheelReader(): WheelReader {
  let last = -Infinity;
  /** The source of the gesture in progress. */
  let source: WheelSource = 'mouse';
  let sure = false;
  /** The source last seen for certain. */
  let known: WheelSource | null = null;

  const identify = (e: WheelSample): WheelSource => {
    const fresh = e.timeStamp - last > GESTURE_GAP_MS;
    last = e.timeStamp;
    if (!fresh && sure) return source;
    const c = classify(e);
    if (c.sure) {
      known = c.source;
      source = c.source;
      sure = true;
    } else if (fresh) {
      source = known ?? c.source;
      sure = false;
    }
    return source;
  };

  return {
    read(e, ctrlDown) {
      // No pinch grows this much in one event: that is Ctrl + wheel whose key
      // press went to another window.
      const wheelSized = e.deltaMode !== DELTA_PIXEL || Math.abs(e.deltaY) >= 50;
      if (e.ctrlKey && !ctrlDown && !e.metaKey && !wheelSized) {
        last = e.timeStamp;
        known = source = 'trackpad';
        sure = true;
        return zoom(-e.deltaY * PINCH_RATE);
      }
      const from = identify(e);
      if (e.ctrlKey || e.metaKey) {
        return from === 'mouse'
          ? zoom(-notches(e) * Math.log(FINE_NOTCH_ZOOM))
          : zoom(-(e.deltaY || e.deltaX) * SLIDE_ZOOM_RATE);
      }
      if (from === 'trackpad') {
        // Lines mean a wheel turned right after a slide; still, move, not crawl.
        const k = e.deltaMode === DELTA_PIXEL ? 1 : 100 / 3;
        return pan(e.deltaX * k, e.deltaY * k);
      }
      if (e.shiftKey || e.deltaY === 0) {
        // Chrome turns Shift + wheel into deltaX by itself, Firefox does not.
        return pan(notches(e) * 100, 0);
      }
      return zoom(-notches(e) * Math.log(NOTCH_ZOOM));
    },
  };
}

function zoom(ln: number): WheelAction {
  return { type: 'zoom', factor: Math.exp(Math.min(MAX_LN_STEP, Math.max(-MAX_LN_STEP, ln))) };
}

function pan(dx: number, dy: number): WheelAction {
  return { type: 'pan', dx, dy };
}
