/**
 * A finger on the whole editor: a shaky tap is a tap, looking around changes
 * nothing, and a second finger takes back whatever the first had begun.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import type { DiagramFile } from '../../src/model';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';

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
  layout: { A: { at: [0, 0] }, B: { at: [200, 0] } },
  wires: [{ id: 'w', ends: ['A.t2', 'B.t1'] }],
};

let box: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const canvas = () => box.querySelector('.ole-canvas-root')!;
const device = (id: string) => canvas().querySelector(`.ole-element[data-element-id="${id}"] *`)!;
const view = () => getViewportApi()!.getViewport();
const screen = ([x, y]: Pt): Pt => [x * view().scale + view().tx, y * view().scale + view().ty];

beforeEach(async () => {
  document.elementFromPoint = () => canvas();
  S().setDiagram(structuredClone(DIAGRAM));
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const finger = (target: EventTarget, type: string, [clientX, clientY]: Pt, pointerId = 7) =>
  act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId,
        pointerType: 'touch',
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX,
        clientY,
      }),
    );
  });
const by = ([x, y]: Pt, dx: number, dy: number): Pt => [x + dx, y + dy];

describe.each(['pan', 'select'] as const)('a finger with %s in hand', (tool) => {
  beforeEach(async () => act(async () => S().setActiveTool(tool)));

  it('a tap that trembles selects, and moves neither view nor device', async () => {
    const at = screen([0, 0]);
    const was = [view(), S().diagram];
    await finger(device('A'), 'pointerdown', at);
    await finger(device('A'), 'pointermove', by(at, 5, -4));
    await finger(device('A'), 'pointermove', by(at, -3, 5));
    await finger(device('A'), 'pointerup', by(at, 4, 4));
    expect(S().selection).toEqual(['A']);
    expect([view(), S().diagram]).toEqual(was);
  });

  it('a drag from an unselected device moves the view only', async () => {
    const at = screen([0, 0]);
    const was = S().diagram;
    const { tx } = view();
    await finger(device('A'), 'pointerdown', at);
    await finger(device('A'), 'pointermove', by(at, 20, 0));
    await finger(device('A'), 'pointermove', by(at, 80, 0));
    await finger(device('A'), 'pointerup', by(at, 80, 0));
    expect(S().diagram).toBe(was);
    expect(S().selection).toEqual([]);
    expect(view().tx).toBeGreaterThan(tx + 50);
  });

  it('a second finger takes a move back and leaves nothing to undo', async () => {
    await act(async () => S().setSelection(['A']));
    const at = screen([0, 0]);
    const was = S().diagram;
    await finger(device('A'), 'pointerdown', at);
    await finger(device('A'), 'pointermove', by(at, 30, 0));
    await finger(device('A'), 'pointermove', by(at, 60, 30));
    await finger(canvas(), 'pointerdown', by(at, 200, 0), 8);
    await finger(canvas(), 'pointermove', by(at, 260, 40), 8);
    await finger(canvas(), 'pointerup', by(at, 260, 40), 8);
    await finger(canvas(), 'pointerup', by(at, 60, 30));
    expect(S().diagram).toEqual(was);
    expect(S().past).toHaveLength(0);
    expect(S().wireDragFrom).toBeNull();
    expect(S().selection).toEqual(['A']);
  });
});

it('the wire and place tools let go of what they began when a second finger lands', async () => {
  const at = screen([0, 300]);
  const was = S().diagram;
  for (const [tool, extra] of [
    ['wire', undefined],
    ['place', { placeKind: 'fuse' }],
    ['busbar', undefined],
  ] as const) {
    await act(async () => S().setActiveTool(tool, extra));
    await finger(canvas(), 'pointerdown', at);
    await finger(canvas(), 'pointermove', by(at, 40, 0));
    await finger(canvas(), 'pointerdown', by(at, 150, 0), 8);
    await finger(canvas(), 'pointerup', by(at, 150, 0), 8);
    await finger(canvas(), 'pointerup', by(at, 40, 0));
    expect(S().diagram, tool).toBe(was);
    expect(S().activeTool).toBe(tool);
  }
});

it('a tap that trembles draws no wire', async () => {
  await act(async () => S().setActiveTool('wire'));
  const wires = S().diagram.wires!.length;
  const at = screen([100, 150]);
  await finger(canvas(), 'pointerdown', at);
  await finger(window, 'pointermove', by(at, 6, 4));
  await finger(window, 'pointerup', by(at, 6, 4));
  expect(S().diagram.wires).toHaveLength(wires);
  expect(S().diagram.junctions ?? []).toHaveLength(0);
  expect(S().activeTool).toBe('wire');
});

it.each(['busbar', 'junction', 'rect', 'enclosure', 'line', 'table', 'wire'] as const)(
  '%s stays in hand on a phone after it has drawn',
  async (tool) => {
    const was = window.innerWidth;
    window.innerWidth = 390;
    window.matchMedia = ((q: string) => ({
      matches: q.includes('coarse'), media: q, addEventListener() {}, removeEventListener() {},
    })) as never;
    await act(async () => S().setActiveTool(tool));
    const past = S().past.length;
    const at = screen([0, 200]);
    await finger(canvas(), 'pointerdown', at);
    await finger(window, 'pointermove', by(at, 120, 80));
    await finger(window, 'pointerup', by(at, 120, 80));
    expect(S().past.length).toBe(past + 1);
    expect(S().activeTool).toBe(tool);
    window.innerWidth = was;
  },
);
