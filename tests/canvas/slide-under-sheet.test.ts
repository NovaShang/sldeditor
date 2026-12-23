/**
 * The phone's property sheet moves a hidden selection into view by itself. It
 * keeps out while the outline is already sliding the view there, or the two
 * stop each other half way.
 *
 * @vitest-environment jsdom
 */
import { afterEach, expect, it, vi } from 'vitest';
import { isSliding, slideTo } from '../../src/canvas/reveal';
import { setViewportApi, type ViewportApi } from '../../src/canvas/viewport-bus';

afterEach(() => {
  setViewportApi(null);
  vi.unstubAllGlobals();
});

it('says so from the first frame to the last', () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  let view = { tx: 0, ty: 0, scale: 1 };
  setViewportApi({ getViewport: () => view, setViewport: (v: object) => void (view = { ...view, ...v }) } as unknown as ViewportApi);
  const now = performance.now();
  slideTo(100, 0);
  expect(isSliding()).toBe(true);
  frames.shift()!(now + 100);
  expect(isSliding()).toBe(true);
  frames.shift()!(now + 5000);
  expect(view.tx).toBe(100);
  expect(isSliding()).toBe(false);
  // Moved by hand meanwhile: over at once.
  slideTo(0, 0);
  view = { ...view, ty: 7 };
  frames.shift()!(performance.now());
  expect(isSliding()).toBe(false);
});
