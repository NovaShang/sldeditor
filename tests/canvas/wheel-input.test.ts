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
  type WheelDevice,
  type WheelSample,
} from '../../src/canvas/wheel-input';

type Ev = Partial<WheelSample> & { dt?: number };

/** A computer whose trackpad is known, unless told otherwise. */
const computer = (trackpad = true, choice: WheelDevice['choice'] = 'auto') => {
  const d: WheelDevice = { trackpad, choice, setTrackpad: (v) => { d.trackpad = v; } };
  return d;
};
function player(linux = false, device = computer()) {
  const reader = createWheelReader(() => device, linux);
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

/** A trackpad on a Mac: wheelDelta is 3 per px. */
const pad = (dx: number, dy: number, dt = 16): Ev => ({
  deltaX: dx,
  deltaY: dy,
  wheelDeltaX: -3 * dx,
  wheelDeltaY: -3 * dy,
  dt,
});
/** Chromium on Windows and Linux, any touchpad: wheelDelta is the delta. Browser
 *  zoom divides both, and wheelDelta is cut to a whole number. */
const touchpad = (dx: number, dy: number, dt = 16, browserZoom = 1): Ev => ({
  deltaX: dx / browserZoom,
  deltaY: dy / browserZoom,
  wheelDeltaX: -Math.trunc(dx / browserZoom),
  wheelDeltaY: -Math.trunc(dy / browserZoom),
  dt,
});
/** Chromium on Windows: 100 px per three lines, 120 ticks per notch. */
const notch = (n: number, dt = 120, browserZoom = 1, lines = 3): Ev => ({
  deltaY: (n * lines * 100) / 3 / browserZoom,
  wheelDeltaY: -Math.trunc((120 * n) / browserZoom),
  dt,
});
/** Chromium on Linux: 120 px per notch. */
const linuxNotch = (n: number, browserZoom = 1): Ev => ({
  deltaY: (n * 120) / browserZoom,
  wheelDeltaY: -Math.trunc((120 * n) / browserZoom),
  dt: 120,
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

  const SWIPE = [1, 3, 8, 17, 31, 44, 60, 52, 37, 21, 12, 6, 3, 2, 1, 1];

  it('pans on a Windows precision touchpad, straight down and at any browser zoom', () => {
    for (const z of [1, 0.75, 0.9, 1.1, 1.25, 1.5, 1.75, 2]) {
      for (const from of [0, 2, 4, 6]) {
        const out = player()(SWIPE.slice(from).map((v) => touchpad(0, v, 16, z)));
        expect(types(out), `browser zoom ${z}, first event ${SWIPE[from]}`).toEqual(['pan']);
      }
    }
  });

  it('pans on a Windows touchpad right after a wheel', () => {
    const play = player();
    play([notch(1), notch(1)]);
    expect(types(play(SWIPE.map((v, i) => touchpad(0, v, i ? 16 : 400))))).toEqual(['pan']);
  });

  it('pans on a Linux touchpad with fractional deltas', () => {
    const out = player(true)([0.7, 4.32, 11.9, 26.45, 40.1, 22.08, 6.6].map((v) => touchpad(0, v)));
    expect(types(out)).toEqual(['pan']);
  });

  it('a slide that starts at exactly a notch: still a pan, on Linux after one event', () => {
    const slide = [120, 97.3, 70.1, 41.8].map((v) => touchpad(0, v));
    expect(types(player()(slide))).toEqual(['pan']);
    expect(types(player(true)(slide).slice(1))).toEqual(['pan']);
  });

  it('pans while the browser itself is zoomed', () => {
    for (const z of [0.75, 0.9, 1.1, 1.25, 1.5, 2]) {
      const evs = SLIDE.map((e) => ({
        dt: e.dt,
        deltaX: e.deltaX! / z,
        deltaY: e.deltaY! / z,
        wheelDeltaX: Math.trunc(e.wheelDeltaX! / z),
        wheelDeltaY: Math.trunc(e.wheelDeltaY! / z),
      }));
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
    // Browsers send 100 px for fingers spread by a factor of e.
    expect(factor(inn)).toBeCloseTo(Math.exp(0.173), 6);
    expect(factor(inn) * factor(out)).toBeCloseTo(1, 10);
  });

  it('keeps panning when a pinch turns into a slide', () => {
    const play = player();
    play([{ deltaY: -3.5, wheelDeltaY: 120, ctrlKey: true }]);
    expect(types(play([pad(0, 40), pad(0, 60)]))).toEqual(['pan']);
  });
});

describe('mouse wheel', () => {
  it('zooms one step per notch and comes back exactly', () => {
    const play = player();
    expect(factor(play([notch(-1)]))).toBeCloseTo(NOTCH_ZOOM, 6);
    expect(factor(play([notch(-1), notch(1)]))).toBeCloseTo(1, 10);
  });

  it('zooms one step per notch whatever the lines setting and the browser zoom', () => {
    for (const z of [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75]) {
      for (const lines of [1, 2, 3, 5, 10]) {
        const out = player()([notch(-1, 120, z, lines)]);
        expect(factor(out), `${lines} lines at ${z}`).toBeCloseTo(NOTCH_ZOOM, 6);
      }
      const linux = player(true)([linuxNotch(-1, z)]);
      expect(factor(linux), `Linux at ${z}`).toBeCloseTo(NOTCH_ZOOM, 6);
    }
  });

  it('zooms with a Linux wheel right after the touchpad', () => {
    const play = player(true);
    play([3, 9, 20, 8].map((v) => touchpad(0, v)));
    expect(types(play([{ ...linuxNotch(1), dt: 400 }, linuxNotch(1)]))).toEqual(['zoom']);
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

  it('zooms with a high-resolution wheel on Linux', () => {
    const out = player(true)(Array.from({ length: 8 }, () => touchpad(0, -15)));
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

describe('a device nothing is known about', () => {
  const straight = SLIDE.map((e) => pad(0, e.deltaY!, e.dt));
  const smooth = (px: number) => [2, 9, 21, 30, 22, 11, 5].map((v) => ({ v: (v * px) / 100 }));

  it('zooms with a mouse that scrolls smoothly, by as much as its steps add up to', () => {
    for (const make of [pad, touchpad]) {
      const d = computer(false);
      const out = player(false, d)(smooth(100).map(({ v }) => make(0, -v)));
      expect(types(out)).toEqual(['zoom']);
      expect(factor(out)).toBeCloseTo(NOTCH_ZOOM, 6);
      expect(d.trackpad).toBe(false);
    }
  });

  it('zooms with every ordinary wheel, one step per notch', () => {
    expect(factor(player(false, computer(false))([notch(-1)]))).toBeCloseTo(NOTCH_ZOOM, 6);
    expect(factor(player(true, computer(false))([linuxNotch(-1)]))).toBeCloseTo(NOTCH_ZOOM, 6);
    expect(types(player(false, computer(false))([macNotch(-1), macNotch(-8)]))).toEqual(['zoom']);
    expect(factor(player(false, computer(false))([{ deltaY: -3, deltaMode: 1 }]))).toBeCloseTo(NOTCH_ZOOM, 6);
  });

  it('a slide that drifts pans from there on, and the next straight one too', () => {
    const d = computer(false);
    const play = player(false, d);
    const out = play(SLIDE);
    const drift = SLIDE.findIndex((e) => e.deltaX);
    expect(drift).toBeLessThan(3);
    expect(types(out.slice(drift))).toEqual(['pan']);
    expect(d.trackpad).toBe(true);
    expect(types(play([pad(0, 3, 900), ...straight]))).toEqual(['pan']);
    // Another page on the same computer.
    expect(types(player(false, d)(straight))).toEqual(['pan']);
  });

  it('a pinch says trackpad', () => {
    const d = computer(false);
    const play = player(false, d);
    play([{ deltaY: -3.5, wheelDeltaY: 120, ctrlKey: true }]);
    expect(d.trackpad).toBe(true);
    expect(types(play([pad(0, 3, 900), pad(0, 20)]))).toEqual(['pan']);
  });

  it('a thumb wheel moves sideways and does not say trackpad', () => {
    const d = computer(false);
    const play = player(false, d);
    expect(play([pad(12, 0)])).toEqual([{ type: 'pan', dx: 12, dy: 0 }]);
    expect(d.trackpad).toBe(false);
    expect(types(play([pad(0, 12)]))).toEqual(['zoom']);
  });

  it('moves sideways with Shift, in smaller steps with Ctrl', () => {
    const play = player(false, computer(false));
    expect(play([{ ...pad(0, 12), shiftKey: true }])).toEqual([{ type: 'pan', dx: 12, dy: 0 }]);
    expect(factor(play([{ ...pad(0, -100), ctrlKey: true }], true))).toBeCloseTo(FINE_NOTCH_ZOOM, 6);
  });
});

describe('the user chose', () => {
  it('zoom: a trackpad slide zooms, drifting or not', () => {
    expect(types(player(false, computer(true, 'zoom'))(SLIDE))).toEqual(['zoom']);
  });

  it('pan: a wheel moves up and down, a pinch still zooms', () => {
    const play = player(false, computer(false, 'pan'));
    expect(play([notch(1)])).toEqual([{ type: 'pan', dx: 0, dy: 100 }]);
    expect(types(play([{ deltaY: -3.5, wheelDeltaY: 120, ctrlKey: true }]))).toEqual(['zoom']);
    expect(factor(play([{ ...notch(-1), ctrlKey: true }], true))).toBeGreaterThan(1);
  });
});
