/**
 * Turning the device fits the drawing again, unless the user zoomed by hand.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitToContentWith } from '../../src/canvas/fit-to-content';
import { useRefitOnRotate } from '../../src/canvas/useRefitOnRotate';
import type { Viewport, ViewportApi } from '../../src/canvas/useViewport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let coarse = true;
let size: [number, number] = [390, 844];
let resized: () => void = () => {};
let vp: Viewport;
let root: Root;
let host: HTMLDivElement;
let raf: FrameRequestCallback[];

const api = {
  getViewport: () => ({ ...vp }),
  setViewport: (p: Partial<Viewport>) => {
    vp = { ...vp, ...p };
  },
  screenToSvg: (x: number, y: number) => [(x - vp.tx) / vp.scale, (y - vp.ty) / vp.scale],
  subscribe: () => () => {},
} as ViewportApi;

function Probe() {
  useRefitOnRotate({ current: host }, api);
  return null;
}

function turn(w: number, h: number) {
  size = [w, h];
  resized();
  while (raf.length) raf.shift()!(0);
}

beforeEach(() => {
  coarse = true;
  size = [390, 844];
  vp = { tx: 0, ty: 0, scale: 1 };
  raf = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => raf.push(cb));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        resized = cb;
      }
      observe() {}
      disconnect() {}
    },
  );
  window.matchMedia = ((q: string) => ({
    matches: coarse && q === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  host = document.createElement('div');
  Object.defineProperty(host, 'clientWidth', { get: () => size[0] });
  Object.defineProperty(host, 'clientHeight', { get: () => size[1] });
  host.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: size[0], bottom: size[1], width: size[0], height: size[1] }) as DOMRect;
  // A 400 x 400 drawing around the world origin.
  const el = document.createElement('i');
  el.setAttribute('data-element-id', 'A');
  el.getBoundingClientRect = () => {
    const s = 400 * vp.scale;
    const [left, top] = [vp.tx - s / 2, vp.ty - s / 2];
    return { left, top, right: left + s, bottom: top + s, width: s, height: s } as DOMRect;
  };
  host.append(el);
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  fitToContentWith(api, host);
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe('useRefitOnRotate', () => {
  it('uses the width of an upright phone', () => {
    expect(vp.scale).toBeCloseTo((390 - 32) / 400);
  });

  it('fits again when the device is turned, also after a pan', () => {
    api.setViewport({ tx: -500 });
    turn(844, 390);
    expect(vp.tx).toBeCloseTo(422);
    expect(vp.scale).toBeCloseTo((390 - 120) / 400);
    turn(390, 844);
    expect(vp.scale).toBeCloseTo((390 - 32) / 400);
  });

  it('keeps a zoom set by hand, and the middle of the view', () => {
    api.setViewport({ tx: 100, ty: 200, scale: 2 });
    turn(844, 390);
    expect(vp).toEqual({ tx: 100 + 227, ty: 200 - 227, scale: 2 });
  });

  it('ignores the keyboard, and windows resized with a mouse', () => {
    const before = vp;
    turn(390, 500);
    expect(vp).toBe(before);
    coarse = false;
    turn(844, 500);
    expect(vp).toBe(before);
  });
});
