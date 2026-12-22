/**
 * Wires follow a dragged device live, unless the frames come late: then they
 * wait until the pointer rests, so the device itself keeps moving smoothly.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { previewMoved, useWireRenders } from '../../src/canvas/live-routes';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let frames: FrameRequestCallback[] = [];
let now = 0;
let x = 0;
let root: Root;

function Probe() {
  x = useWireRenders().get('w')!.path.at(-1)![0];
  return null;
}
const frame = (ms: number) => {
  now += ms;
  const due = frames;
  frames = [];
  act(() => due.forEach((f) => f(now)));
};
const move = (dx: number) => act(() => previewMoved(new Map([['B', [dx, 0]]])));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  useEditorStore.getState().setDiagram({
    version: '1',
    elements: [
      { id: 'A', kind: 'breaker' },
      { id: 'B', kind: 'breaker' },
    ],
    wires: [{ id: 'w', ends: ['A.t2', 'B.t1'] }],
    layout: { A: { at: [0, 0] }, B: { at: [100, 200] } },
  });
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => previewMoved(null));
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('follows at every step while the frames are on time', () => {
  for (let i = 1; i <= 20; i++) {
    move(i * 10);
    expect(x).toBe(100 + i * 10);
    frame(17);
  }
});

it('waits for the pointer to rest once frames come late, and ends with the drag', () => {
  move(10);
  frame(17);
  for (const dx of [20, 30, 40]) {
    move(dx);
    frame(60);
  }
  const held = x;
  move(50);
  move(60);
  expect(x).toBe(held);
  act(() => vi.advanceTimersByTime(100));
  expect(x).toBe(160);
  move(70);
  act(() => previewMoved(null));
  act(() => vi.advanceTimersByTime(100));
  expect(x).toBe(100);
});
