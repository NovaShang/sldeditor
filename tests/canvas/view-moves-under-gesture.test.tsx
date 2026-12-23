/**
 * The view pans or zooms while the pointer is held still: what is dragged stays
 * under the pointer at once, so the release changes nothing any more.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isDragging } from '../../src/canvas/gesture';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import type { DiagramFile } from '../../src/model';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore, type ToolId } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}
if (!('hasPointerCapture' in Element.prototype)) {
  Object.assign(Element.prototype, { hasPointerCapture: () => false });
}

type Pt = [number, number];
const DIAGRAM: DiagramFile = {
  version: '1',
  elements: ['A', 'B'].map((id) => ({ id, kind: 'breaker' })),
  buses: [{ id: 'S', layout: { at: [100, -200], span: 300 } }],
  junctions: [{ id: 'J', layout: { at: [100, 200] } }],
  annotations: [{ id: 'n', type: 'rect', at: [300, 100], size: [80, 60] }],
  layout: { A: { at: [0, 0] }, B: { at: [200, 0] } },
  wires: [
    { id: 'w', ends: ['A.t2', 'B.t1'] },
    { id: 'l', ends: ['B.t2', 'J'] },
  ],
};

let box: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const q = (s: string) => () => box.querySelector(s)!;
const canvas = q('.ole-canvas-root');
const pin = (r: string) => S().internal.terminals.get(r as `${string}.${string}`)!.world as Pt;
const view = () => getViewportApi()!.getViewport();
const screen = ([x, y]: Pt): Pt => [x * view().scale + view().tx, y * view().scale + view().ty];
const drawn = () => canvas().querySelector('svg')!.innerHTML.replace(/<g[^>]*transform="translate\([^)]*\) scale\([^)]*\)"[^>]*>/, '');

beforeEach(async () => {
  document.elementFromPoint = () => canvas();
  S().setDiagram(structuredClone(DIAGRAM));
  S().setActiveTool('select');
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const ptr = (target: EventTarget, type: string, [clientX, clientY]: Pt) =>
  act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: 7, bubbles: true, cancelable: true, button: 0, clientX, clientY }),
    );
  });

const GESTURES: [string, () => Element, () => Pt, (() => void)?, ToolId?][] = [
  ['a device', q('.ole-element[data-element-id="A"] *'), () => [0, 0]],
  ['a bus', q('[data-bus-id="S"]'), () => [60, -200]],
  ['a bus end', q('.ole-bus-handle[data-handle="end"]'), () => [250, -200], () => S().setSelection(['S'])],
  ['a note', q('[data-annotation-id="n"]'), () => [300, 100]],
  ['a joint', q('[data-junction-id="J"]'), () => [100, 200]],
  ['a wire segment', q('.ole-wire-midpoint-group'), () => [100, 0], () => S().setSelectedWire('w')],
  ['a wire end', q('.ole-wire-end[data-end="1"]'), () => pin('B.t1'), () => S().setSelectedWire('w')],
  ['a new wire', q('[data-terminal-id="A.t1"]'), () => pin('A.t1')],
  ['a box', canvas, () => [-150, -100]],
  ['a wire from the wire tool', q('[data-terminal-id="A.t1"]'), () => pin('A.t1'), undefined, 'wire'],
  ['a bus being drawn', canvas, () => [-150, 100], undefined, 'busbar'],
  ['a rectangle', canvas, () => [-150, 100], undefined, 'rect'],
];
const VIEWS: [string, () => void][] = [
  ['pans', () => getViewportApi()!.setViewport({ tx: view().tx - 130, ty: view().ty - 70 })],
  ['zooms', () => getViewportApi()!.setViewport({ scale: view().scale * 0.5 })],
];

describe.each(VIEWS)('the view %s', (_, change) => {
  it.each(GESTURES)('under %s', async (_name, target, at, before, tool) => {
    await act(async () => {
      before?.();
      if (tool) S().setActiveTool(tool);
    });
    const from = screen(at());
    const to: Pt = [from[0] + 90, from[1] + 110];
    await ptr(target(), 'pointerdown', from);
    await ptr(window, 'pointermove', [from[0] + 40, from[1] + 40]);
    await ptr(window, 'pointermove', to);
    const was = drawn();
    await act(async () => change());
    const now = drawn();
    expect(now).not.toBe(was);
    // Moving the hand to where it is already has nothing left to say.
    await ptr(window, 'pointermove', to);
    expect(drawn()).toBe(now);
    await ptr(window, 'pointerup', to);
    expect(isDragging()).toBe(false);
  });
});

it('a device let go after a pan is where it was seen', async () => {
  const from = screen([0, 0]);
  const to: Pt = [from[0] + 100, from[1]];
  await ptr(q('.ole-element[data-element-id="A"] *')(), 'pointerdown', from);
  await ptr(window, 'pointermove', to);
  await act(async () => getViewportApi()!.setViewport({ tx: view().tx - 200 }));
  await ptr(window, 'pointerup', to);
  expect(S().diagram.layout!.A.at).toEqual([300 / view().scale, 0]);
});

it('a pan under a press that never moved is a drag too', async () => {
  const from = screen([0, 0]);
  await ptr(q('.ole-element[data-element-id="A"] *')(), 'pointerdown', from);
  await act(async () => getViewportApi()!.setViewport({ tx: view().tx - 200 }));
  expect(isDragging()).toBe(true);
  await ptr(window, 'pointerup', from);
  expect(S().diagram.layout!.A.at).toEqual([200 / view().scale, 0]);
});

it('the hand tool keeps the drawing in the hand through a zoom', async () => {
  await act(async () => S().setActiveTool('pan'));
  await ptr(canvas(), 'pointerdown', [50, 50]);
  await ptr(window, 'pointermove', [150, 50]);
  const held = getViewportApi()!.screenToSvg(150, 50);
  await act(async () => getViewportApi()!.setViewport({ scale: view().scale * 2 }));
  await ptr(window, 'pointermove', [250, 80]);
  const now = getViewportApi()!.screenToSvg(250, 80);
  expect(now[0]).toBeCloseTo(held[0], 6);
  expect(now[1]).toBeCloseTo(held[1], 6);
  await ptr(window, 'pointerup', [250, 80]);
});
