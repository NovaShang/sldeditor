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
 * and a mouse whose driver scrolls smoothly sends exactly what a trackpad
 * sends. So the wheel zooms until a trackpad has given itself away by something
 * no mouse does: a pinch, or a slide along both axes at once. From then on, on
 * this device, `classify` tells the two apart by the traces each leaves. A drag
 * with the middle button says "mouse" and starts over (`useViewport`).
 *
 * With a trackpad known, two things keep the answer steady: it holds until the
 * events pause for `GESTURE_GAP_MS`, which covers a slide with its momentum
 * tail, and an event that carries no trace at all is taken to come from the
 * device seen last.
 *
 * Known to be wrong:
 *   - The very first slide on a trackpad zooms for as long as it runs dead
 *     straight.
 *   - A Magic Mouse slides along both axes: it pans.
 *   - A trackpad and a smoothly scrolling mouse on one computer: the mouse pans
 *     after each pinch, until the middle button is used.
 *   - Touchpads whose driver pretends to be a wheel (Windows touchpads that
 *     are not precision touchpads, old Linux drivers): they zoom.
 *   - Changing from trackpad to mouse without a pause: the mouse pans until
 *     the events stop for a moment.
 * The user's own choice (`choice`) settles all of these.
 */

import type { WheelChoice } from './wheel-device';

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
  /** Legacy, and the best trace there is: see `classify`. */
  wheelDeltaX?: number;
  wheelDeltaY?: number;
}

export type WheelAction =
  | { type: 'zoom'; factor: number }
  | { type: 'pan'; dx: number; dy: number };

/** Zoom of one wheel notch. Out is the exact inverse of in. */
export const NOTCH_ZOOM = 1.16;
export const FINE_NOTCH_ZOOM = 1.08;
/** Zoom per px of pinch. Browsers report 100 px for a factor of e, so at this
 *  rate the drawing grows exactly as the fingers spread. */
const PINCH_RATE = 0.01;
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

/**
 * What Chromium makes of a scroll (ui/events, blink `WheelEvent`), as
 * `wheelDelta` per px of `delta`. Browser zoom divides both alike, display
 * scaling cancels out, and `wheelDelta` is cut to a whole number.
 *
 *   Windows wheel, also high-resolution   3.6 / lines per notch: 1.2 as set up
 *   Windows precision touchpad            1
 *   Linux, wheel and touchpad             1; a wheel gives 120 px per notch
 *   Mac trackpad                          3, as in Safari and Firefox
 *   Mac wheel                             any: 120 for an accelerated delta
 */
const TOUCHPAD_RATIO = 1;
const MAC_TRACKPAD_RATIO = 3;
const WINDOWS_LINE_RATIO = 3.6;
const MAX_LINES = 20;

function hasRatio(ticks: number, px: number, ratio: number): boolean {
  const v = px * ratio;
  return ticks === Math.trunc(v + 1e-3) || ticks === Math.trunc(v - 1e-3);
}

/** The lines per notch of a Windows wheel that fit, or 0. */
function windowsLines(ticks: number, px: number): number {
  // The usual setting first: small values fit several.
  if (hasRatio(ticks, px, WINDOWS_LINE_RATIO / 3)) return 3;
  for (let lines = 1; lines <= MAX_LINES; lines++) {
    if (hasRatio(ticks, px, WINDOWS_LINE_RATIO / lines)) return lines;
  }
  return 0;
}

/** Whole notches of 120 px, in a browser zoomed to one of its presets. */
function isLinuxNotch(px: number): boolean {
  return PAGE_ZOOMS.some((z) => {
    const n = (px * z) / 120;
    return Math.round(n) > 0 && Math.abs(n - Math.round(n)) < 1e-4;
  });
}

interface Verdict {
  source: WheelSource;
  /** `sure` holds for the gesture. `likely` beats the device seen last, `guess`
   *  does not; either gives way to a sure event. */
  trust: 'sure' | 'likely' | 'guess';
}

function classify(e: WheelSample, linux: boolean): Verdict {
  const mouse: Verdict = { source: 'mouse', trust: 'sure' };
  const trackpad: Verdict = { source: 'trackpad', trust: 'sure' };
  // Firefox counts lines for a wheel and pixels for a trackpad.
  if (e.deltaMode !== DELTA_PIXEL) return mouse;
  // A wheel turns about one axis at a time.
  if (e.deltaX !== 0 && e.deltaY !== 0) return trackpad;

  const px = Math.abs(e.deltaY || e.deltaX);
  if (isMacNotch(px)) return mouse;

  const guess: Verdict = { source: px >= 50 ? 'mouse' : 'trackpad', trust: 'guess' };
  const ticks = Math.abs((e.deltaY ? e.wheelDeltaY : e.wheelDeltaX) ?? 0);
  if (ticks === 0) return guess;

  const wheel = windowsLines(ticks, px) > 0;
  // A few px fit several rows; no wheel starts that small.
  const few: Verdict = { source: 'trackpad', trust: 'likely' };
  if (hasRatio(ticks, px, TOUCHPAD_RATIO)) {
    if (wheel) return few;
    // Only on Linux does a wheel say the same: in notches of 120 px, or
    // eighths of one, where a touchpad moves by fractions of a px.
    if (linux && (isLinuxNotch(px) || px % 15 === 0)) return { source: 'mouse', trust: 'likely' };
    return trackpad;
  }
  if (hasRatio(ticks, px, MAC_TRACKPAD_RATIO)) {
    if (wheel) return few;
    // 40 px of trackpad reads as one notch of a fast Mac wheel.
    return px % 40 === 0 ? guess : trackpad;
  }
  // The rest: Mac wheels at speed, and what test tools send.
  return wheel || (ticks % 120 === 0 && px >= 10) ? mouse : guess;
}

/** 120 divided by the browser zooms near 100 %, cut to a whole number. */
const ZOOMED_NOTCHES = new Set([1.1, 1.25, 1.5, 1.75, 0.9, 0.75].map((z) => Math.trunc(120 / z)));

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
  } else if (isMacNotch(size) || hasRatio(ticks, size, MAC_TRACKPAD_RATIO)) {
    // A Mac: one event per notch; the size says how fast the wheel turns.
    n = Math.min(1, Math.max(0.5, size / 40));
  } else if (ticks === 0 || ticks / size >= 12) {
    n = size / 100;
  } else {
    // What a zoomed browser makes of one notch is still one notch.
    n = ZOOMED_NOTCHES.has(ticks) ? 1 : ticks / 120;
  }
  return Math.sign(delta) * Math.min(n, MAX_NOTCHES);
}

export interface WheelReader {
  /** `ctrlDown`: the Ctrl key is really held. A pinch also sets `ctrlKey`. */
  read(e: WheelSample, ctrlDown: boolean): WheelAction;
}

/** What is known about the device and outlives the page. */
export interface WheelDevice {
  trackpad: boolean;
  choice: WheelChoice;
  setTrackpad(trackpad: boolean): void;
}

/** `linux`: the browser runs on Linux, where a wheel looks like a touchpad. */
export function createWheelReader(device: () => WheelDevice, linux = false): WheelReader {
  let last = -Infinity;
  /** The source of the gesture in progress. */
  let source: WheelSource = 'mouse';
  let sure = false;
  /** The source last recognised. */
  let known: WheelSource | null = null;

  const identify = (e: WheelSample): WheelSource => {
    const fresh = e.timeStamp - last > GESTURE_GAP_MS;
    last = e.timeStamp;
    if (!fresh && sure) return source;
    const c = classify(e, linux);
    sure = c.trust === 'sure';
    if (c.trust !== 'guess') known = source = c.source;
    else if (fresh) source = known ?? c.source;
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
        device().setTrackpad(true);
        return zoom(-e.deltaY * PINCH_RATE);
      }
      const { choice } = device();
      if (e.deltaMode === DELTA_PIXEL && e.deltaX !== 0 && e.deltaY !== 0) {
        last = e.timeStamp;
        known = source = 'trackpad';
        sure = true;
        device().setTrackpad(true);
      }
      // A choice settles what up and down do; sideways is sideways either way.
      const trackpad = choice === 'auto' ? device().trackpad : choice === 'pan';
      if (!trackpad) return byMouse(e, linux);
      const from = choice === 'pan' ? 'trackpad' : identify(e);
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

/** The event taken for a mouse's, even one that looks like a trackpad's: that
 *  is a driver scrolling smoothly, whose many small steps add up by their size. */
function byMouse(e: WheelSample, linux: boolean): WheelAction {
  const smooth = classify(e, linux).source === 'trackpad';
  const along = smooth ? (e.deltaY || e.deltaX) / 100 : notches(e);
  if (e.ctrlKey || e.metaKey) return zoom(-along * Math.log(FINE_NOTCH_ZOOM));
  if (e.shiftKey || e.deltaY === 0) return pan(along * 100, 0);
  return zoom(-along * Math.log(NOTCH_ZOOM));
}

function zoom(ln: number): WheelAction {
  return { type: 'zoom', factor: Math.exp(Math.min(MAX_LN_STEP, Math.max(-MAX_LN_STEP, ln))) };
}

function pan(dx: number, dy: number): WheelAction {
  return { type: 'pan', dx, dy };
}
