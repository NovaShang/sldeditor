/**
 * Event sequences as the browsers deliver them, one per device and platform.
 */
import { describe, expect, it } from 'vitest';
import {
  createWheelReader,
  FINE_NOTCH_ZOOM,
  GESTURE_GAP_MS,
  NOTCH_ZOOM,
  type WheelAction,
  type WheelSample,
} from '../../src/canvas/wheel-input';

type Ev = Partial<WheelSample> & { dt?: number };

function player() {
  const reader = createWheelReader();
  let time = 1000;
  return (evs: Ev[], ctrlDown = false): WheelAction[] =>
    evs.map(({ dt = 16, ...e }) => {
      time += dt;
      return reader.read(
        {
          deltaX: 0,
          deltaY: 0,
          deltaMode: 0,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          ...e,
          timeStamp: time,
        },
        ctrlDown,
      );
    });
}
const types = (a: WheelAction[]) => [...new Set(a.map((x) => x.type))];
const factor = (a: WheelAction[]) =>
  a.reduce((k, x) => (x.type === 'zoom' ? k * x.factor : k), 1);

/** A trackpad in Chrome, Edge and Safari: wheelDelta is 3 per px. */
const pad = (dx: number, dy: number, dt = 16): Ev => ({
  deltaX: dx,
  deltaY: dy,
  wheelDeltaX: -3 * dx,
  wheelDeltaY: -3 * dy,
  dt,
});
/** Chrome on Windows and Linux: 100 px and 120 ticks per notch. */
const notch = (n: number, dt = 120, browserZoom = 1): Ev => ({
  deltaY: (n * 100) / browserZoom,
  wheelDeltaY: -120 * n,
  dt,
});
/** Chrome and Safari on a Mac: accelerated tenths of a tick, fixed point. */
const macNotch = (tenths: number, dt = 60, browserZoom = 1): Ev => {
  const tick = Math.round(tenths * 6553.6) / 65536;
  return {
    deltaY: (tick * 40) / browserZoom,
    wheelDeltaY: -Math.trunc(tick * 120),
    dt,
  };
};
/** Mostly vertical, a px or two of sideways drift, then the momentum tail. */
const SLIDE = [
  pad(0, 1, 400), pad(0, 4), pad(1, 11), pad(0, 22), pad(-1, 40), pad(2, 38), pad(0, 40),
  pad(0, 31), pad(1, 24), pad(0, 17), pad(0, 11), pad(0, 7), pad(0, 4), pad(0, 2, 33),
  pad(0, 1, 50), pad(0, 1, 90), pad(0, 1, 120),
];

describe('trackpad', () => {
  it('pans for the whole slide, momentum tail included', () => {
    const out = player()(SLIDE);
    expect(types(out)).toEqual(['pan']);
    const dy = out.reduce((s, a) => s + (a.type === 'pan' ? a.dy : 0), 0);
    expect(dy).toBe(SLIDE.reduce((s, e) => s + (e.deltaY ?? 0), 0));
  });

  it('pans when the slide never drifts sideways', () => {
    expect(types(player()(SLIDE.map((e) => pad(0, e.deltaY!, e.dt))))).toEqual(['pan']);
  });

  it('pans on Firefox, which sends pixels and no wheelDelta of its own', () => {
    const fx = SLIDE.map(({ deltaX, deltaY, dt }) => ({ deltaX, deltaY, dt }));
    expect(types(player()(fx))).toEqual(['pan']);
  });

  it('pans on a Windows precision touchpad with fractional deltas', () => {
    const win = [0.8, 2.4, 7.2, 15.2, 28.8, 40, 33.6, 12.8, 3.2, 0.8].map((v) => ({
      ...pad(0, v),
      wheelDeltaY: -Math.round(v * 3),
    }));
    expect(types(player()(win))).toEqual(['pan']);
  });

  it('pans while the browser itself is zoomed', () => {
    for (const z of [0.75, 0.9, 1.1, 1.25, 1.5, 2]) {
      const evs = SLIDE.map((e) => ({ ...e, deltaX: e.deltaX! / z, deltaY: e.deltaY! / z }));
      expect(types(player()(evs)), `browser zoom ${z}`).toEqual(['pan']);
    }
  });

  it('pans even right after a mouse was used', () => {
    const play = player();
    play([notch(1), notch(1)]);
    expect(types(play(SLIDE))).toEqual(['pan']);
  });

  it('pinches in proportion to the fingers, in and out alike', () => {
    const pinch = [1.2, 3.7, 6.1, 4.4, 1.9].map((v) => ({
      deltaY: -v,
      wheelDeltaY: 120,
      ctrlKey: true,
    }));
    const play = player();
    const inn = play(pinch);
    const out = play(pinch.map((e) => ({ ...e, deltaY: -e.deltaY })));
    expect(types(inn)).toEqual(['zoom']);
    expect(factor(inn)).toBeGreaterThan(1.2);
    expect(factor(inn) * factor(out)).toBeCloseTo(1, 10);
  });

  it('keeps panning when a pinch turns into a slide', () => {
    const play = player();
    play([{ deltaY: -3.5, wheelDeltaY: 120, ctrlKey: true }]);
    expect(types(play([{ deltaY: 40, wheelDeltaY: -120 }, pad(0, 60)]))).toEqual(['pan']);
  });
});

describe('mouse wheel', () => {
  it('zooms one step per notch and comes back exactly', () => {
    const play = player();
    expect(factor(play([notch(-1)]))).toBeCloseTo(NOTCH_ZOOM, 6);
    expect(factor(play([notch(-1), notch(1)]))).toBeCloseTo(1, 10);
  });

  it('zooms the same whatever the size of a notch in px', () => {
    // Browser zoom, lines-per-notch setting, Linux Chrome.
    for (const px of [33.3333, 53, 66.66666412353516, 90.9090909, 100, 120, 133.3333, 166.6667]) {
      const out = player()([{ deltaY: -px, wheelDeltaY: 120 }]);
      expect(factor(out), `${px}px`).toBeCloseTo(NOTCH_ZOOM, 6);
    }
  });

  it('zooms in smaller steps with Ctrl or Cmd', () => {
    const ctrl = player()([{ ...notch(-1), ctrlKey: true }], true);
    const cmd = player()([{ ...notch(-1), metaKey: true }]);
    expect(factor(ctrl)).toBeCloseTo(FINE_NOTCH_ZOOM, 6);
    expect(factor(cmd)).toBeCloseTo(FINE_NOTCH_ZOOM, 6);
    // The key press went to another window.
    expect(factor(player()([{ ...notch(-1), ctrlKey: true }]))).toBeCloseTo(FINE_NOTCH_ZOOM, 6);
    expect(FINE_NOTCH_ZOOM).toBeLessThan(NOTCH_ZOOM);
  });

  it('adds up the fractions of a high-resolution wheel to the same notch', () => {
    const eighth = { deltaY: -12.5, wheelDeltaY: 15, dt: 12 };
    const out = player()(Array.from({ length: 8 }, () => eighth));
    expect(types(out)).toEqual(['zoom']);
    expect(factor(out)).toBeCloseTo(NOTCH_ZOOM, 6);
  });

  it('zooms with a Mac wheel, slow and fast', () => {
    const slow = player()([macNotch(-1, 500), macNotch(-1, 300)]);
    expect(types(slow)).toEqual(['zoom']);
    expect(factor(slow)).toBeGreaterThan(1.1);
    const fast = player()([1, 3, 8, 21, 40, 10, 2].map((t) => macNotch(-t, 30)));
    expect(types(fast)).toEqual(['zoom']);
    expect(factor(fast)).toBeLessThan(NOTCH_ZOOM ** 7 + 1e-6);
    expect(types(player()([macNotch(1, 60, 1.25), macNotch(3, 60, 1.25)]))).toEqual(['zoom']);
  });

  it('zooms in Firefox, which counts lines', () => {
    const out = player()([{ deltaY: -3, deltaMode: 1 }]);
    expect(factor(out)).toBeCloseTo(NOTCH_ZOOM, 6);
  });

  it('never jumps, however large one event is', () => {
    expect(factor(player()([{ deltaY: -4000, wheelDeltaY: 4800 }]))).toBeLessThanOrEqual(1.6);
    expect(
      factor(player()([{ deltaY: -4000, wheelDeltaY: 4800, ctrlKey: true }], true)),
    ).toBeLessThanOrEqual(1.6);
  });

  it('moves sideways with Shift or a tilted wheel', () => {
    const tilt = player()([{ deltaX: 100, wheelDeltaX: -120 }]);
    const firefox = player()([{ deltaY: 3, deltaMode: 1, shiftKey: true }]);
    for (const [a] of [tilt, firefox]) expect(a).toEqual({ type: 'pan', dx: 100, dy: 0 });
  });

  it('zooms again once a trackpad gesture is over', () => {
    const play = player();
    play(SLIDE);
    expect(types(play([notch(1, GESTURE_GAP_MS + 50)]))).toEqual(['zoom']);
  });
});
