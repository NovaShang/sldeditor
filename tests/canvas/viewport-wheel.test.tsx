/**
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CanvasSvg } from '../../src/canvas/CanvasSvg';
import { FULL_SIZE } from '../../src/canvas/full-size';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { useWheelDevice } from '../../src/canvas/wheel-device';
import { FINE_NOTCH_ZOOM, NOTCH_ZOOM } from '../../src/canvas/wheel-input';
import { ContextMenuHost } from '../../src/components/ContextMenu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let unmount: () => void;
let canvas: HTMLElement;
const view = () => getViewportApi()!.getViewport();

function mount() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  act(() =>
    root.render(
      <ContextMenuHost>
        <CanvasSvg />
      </ContextMenuHost>,
    ),
  );
  canvas = host.querySelector<HTMLElement>('.ole-canvas-root')!;
  unmount = () => {
    act(() => root.unmount());
    host.remove();
  };
}
beforeEach(() => {
  useWheelDevice.setState({ trackpad: false, choice: 'auto' });
  mount();
});
afterEach(() => unmount());

function wheel(deltaY: number, init: WheelEventInit = {}, ticks = -1.2 * deltaY) {
  const e = new WheelEvent('wheel', {
    deltaY,
    clientX: 300,
    clientY: 200,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(e, 'wheelDeltaY', { value: ticks });
  canvas.dispatchEvent(e);
  return e;
}

describe('wheel on the canvas', () => {
  it('starts at 100%', () => {
    expect(view().scale).toBe(FULL_SIZE);
  });

  it('one notch with Ctrl is one small step, at the pointer', () => {
    const at = getViewportApi()!.screenToSvg(300, 200);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control' }));
    const e = wheel(-100, { ctrlKey: true });
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    expect(e.defaultPrevented).toBe(true);
    expect(view().scale).toBeCloseTo(FULL_SIZE * FINE_NOTCH_ZOOM, 6);
    const now = getViewportApi()!.screenToSvg(300, 200);
    expect(now[0]).toBeCloseTo(at[0], 6);
    expect(now[1]).toBeCloseTo(at[1], 6);
  });

  it('a plain notch zooms, a two-finger slide only pans', () => {
    wheel(-100);
    expect(view().scale).toBeCloseTo(FULL_SIZE * NOTCH_ZOOM, 6);
    unmount();
    mount();
    useWheelDevice.getState().setTrackpad(true);
    const before = view();
    for (const dy of [2, 9, 24, 12, 3]) wheel(dy, {}, -3 * dy);
    expect(view()).toEqual({ ...before, ty: before.ty - 50 });
  });

  it('a drag with the middle button says mouse, a click with it does not', () => {
    const at = (type: string, x: number) =>
      canvas.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 1, clientX: x, clientY: 9 }), { pointerId: 1 }));
    canvas.setPointerCapture = canvas.releasePointerCapture = () => {};
    useWheelDevice.getState().setTrackpad(true);
    at('pointerdown', 10);
    at('pointerup', 10);
    expect(useWheelDevice.getState().trackpad).toBe(true);
    at('pointerdown', 10);
    at('pointermove', 60);
    at('pointerup', 60);
    expect(useWheelDevice.getState().trackpad).toBe(false);
    for (const dy of [-2, -9, -24]) wheel(dy, {}, -3 * dy);
    expect(view().scale).toBeGreaterThan(FULL_SIZE);
  });

  it('follows a Safari trackpad pinch', () => {
    for (const [type, scale] of [
      ['gesturestart', 1],
      ['gesturechange', 1.2],
      ['gesturechange', 1.5],
      ['gestureend', 1.5],
    ] as const) {
      const e = Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        scale,
        clientX: 300,
        clientY: 200,
      });
      canvas.dispatchEvent(e);
      expect(e.defaultPrevented).toBe(true);
    }
    expect(view().scale).toBeCloseTo(FULL_SIZE * 1.5, 6);
  });
});

describe('the zoom readout', () => {
  it('says 100% when the editor opens on an empty canvas', async () => {
    const { SettingsCard } = await import('../../src/components/settings/SettingsCard');
    unmount();
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    // The bus still has the zoom of whatever was open before.
    const { publishScale } = await import('../../src/canvas/zoom-bus');
    publishScale(0.5);
    act(() =>
      root.render(
        <ContextMenuHost>
          <CanvasSvg />
          <SettingsCard />
        </ContextMenuHost>,
      ),
    );
    expect(host.textContent).toContain('100%');
    unmount = () => {
      act(() => root.unmount());
      host.remove();
    };
  });
});
