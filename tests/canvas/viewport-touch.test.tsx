/**
 * useViewport's multi-touch handling, driven with real `PointerEvent`s of
 * pointerType 'touch' dispatched on a child of the canvas host (as a finger
 * on the drawing would be).
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useViewport, type ViewportApi } from '../../src/canvas/useViewport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let api: ViewportApi;
let container: HTMLDivElement;
let root: Root;
/** Events the active tool (a bubble-phase listener on the host) received. */
let toolSaw: string[];

function Canvas() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<SVGGElement | null>(null);
  api = useViewport(hostRef, groupRef, { tx: 0, ty: 0, scale: 1 }, { shared: false });
  return (
    <div ref={hostRef} data-testid="host">
      <svg>
        <g ref={groupRef}>
          <rect data-testid="target" width={10} height={10} />
        </g>
      </svg>
    </div>
  );
}

const host = () => container.querySelector('[data-testid="host"]') as HTMLDivElement;
const target = () => container.querySelector('[data-testid="target"]') as Element;

function touch(type: string, id: number, x: number, y: number) {
  target().dispatchEvent(
    new PointerEvent(type, {
      pointerId: id,
      pointerType: 'touch',
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
    }),
  );
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<Canvas />));
  toolSaw = [];
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    host().addEventListener(type, (e) => {
      toolSaw.push(`${type}:${(e as PointerEvent).pointerId}`);
    });
  }
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('useViewport touch', () => {
  it('keeps the browser from making a fling of a drag, which would eat the next tap', () => {
    const drag = (el: Element) => {
      el.dispatchEvent(new Event('touchstart', { bubbles: true }));
      const move = new Event('touchmove', { bubbles: true, cancelable: true });
      el.dispatchEvent(move);
      return move.defaultPrevented;
    };
    // A host may let the page scroll over the canvas.
    host().style.setProperty('touch-action', 'pan-y');
    expect(drag(target())).toBe(false);
    host().style.setProperty('touch-action', 'none');
    expect(drag(target())).toBe(true);
    const field = document.createElement('textarea');
    host().append(field);
    expect(drag(field)).toBe(false);
    field.remove();
  });

  it('two fingers spreading apart zoom in around their midpoint', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointerdown', 2, 200, 100);
    touch('pointermove', 1, 50, 100);
    touch('pointermove', 2, 250, 100);
    const vp = api.getViewport();
    expect(vp.scale).toBeCloseTo(2);
    // World point under the midpoint (150, 100) is unchanged: it was (150, 100).
    expect(api.screenToSvg(150, 100)).toEqual([150, 100]);
  });

  it('the second finger cancels the one-finger tool gesture, then hides the pinch from it', () => {
    touch('pointerdown', 1, 100, 100);
    expect(toolSaw).toEqual(['pointerdown:1']);
    touch('pointerdown', 2, 200, 100);
    // The tool was told to cancel finger 1 and never saw finger 2.
    expect(toolSaw).toEqual(['pointerdown:1', 'pointercancel:1']);
    touch('pointermove', 1, 90, 100);
    touch('pointermove', 2, 210, 100);
    touch('pointerup', 1, 90, 100);
    touch('pointerup', 2, 210, 100);
    expect(toolSaw).toEqual(['pointerdown:1', 'pointercancel:1']);
  });

  it('lifting one finger does not move the view; the other keeps panning', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointerdown', 2, 200, 100);
    touch('pointermove', 1, 50, 100);
    touch('pointermove', 2, 250, 100);
    const pinched = api.getViewport();
    touch('pointerup', 1, 50, 100);
    // Same finger 2 position → no change.
    touch('pointermove', 2, 250, 100);
    expect(api.getViewport()).toEqual(pinched);
    // Moving finger 2 pans by exactly its travel, at the pinched scale.
    touch('pointermove', 2, 270, 130);
    const after = api.getViewport();
    expect(after.scale).toBe(pinched.scale);
    expect(after.tx).toBeCloseTo(pinched.tx + 20);
    expect(after.ty).toBeCloseTo(pinched.ty + 30);
    // Putting a finger back down re-bases too: no jump.
    touch('pointerdown', 3, 100, 100);
    touch('pointermove', 2, 270, 130);
    expect(api.getViewport()).toEqual(after);
  });

  it('one finger alone is left to the tool', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointermove', 1, 150, 100);
    touch('pointerup', 1, 150, 100);
    expect(api.getViewport()).toEqual({ tx: 0, ty: 0, scale: 1 });
    expect(toolSaw).toEqual(['pointerdown:1', 'pointermove:1', 'pointerup:1']);
  });

  it('after every finger lifts, the next single touch reaches the tool again', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointerdown', 2, 200, 100);
    touch('pointerup', 1, 100, 100);
    touch('pointerup', 2, 200, 100);
    toolSaw = [];
    touch('pointerdown', 3, 100, 100);
    expect(toolSaw).toEqual(['pointerdown:3']);
  });
});
