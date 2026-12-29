/**
 * A canvas gesture always ends: wherever the pointer is released, and on Esc,
 * a cancelled pointer or the window losing focus, which leave the drawing as
 * it was.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OneLineEditor } from '../../src/OneLineEditor';
import { isDragging } from '../../src/canvas/gesture';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}
if (!('hasPointerCapture' in Element.prototype)) {
  Object.assign(Element.prototype, { hasPointerCapture: () => false });
}

const DIAGRAM: DiagramFile = {
  version: '1',
  elements: [{ id: 'QF1', kind: 'breaker' }],
  buses: [{ id: 'B1', layout: { at: [0, -200], span: 300 } }],
  layout: { QF1: { at: [0, 0] } },
};

let box: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const canvas = () => box.querySelector('.ole-canvas-root')!;
const chrome = () => box.querySelector('.ole-glass')!;

beforeEach(async () => {
  // jsdom has no layout: say what lies under the release.
  document.elementFromPoint = () => canvas();
  S().setDiagram(structuredClone(DIAGRAM));
  S().setActiveTool('select');
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

async function ptr(target: EventTarget, type: string, x: number, y: number) {
  await act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: 7, bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }),
    );
  });
}

const ENDS: [string, () => void][] = [
  ['Esc', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))],
  ['window blur', () => window.dispatchEvent(new Event('blur'))],
  ['pointercancel', () => canvas().dispatchEvent(new PointerEvent('pointercancel', { pointerId: 7, bubbles: true }))],
];

const pinOf = () => box.querySelector('[data-terminal-id="QF1.t1"]')!;

/** Where that pin is on the screen: the press counts by its place as well. */
const atPin = (): [number, number] => {
  const { tx, ty, scale } = getViewportApi()!.getViewport();
  const [x, y] = S().internal.terminals.get('QF1.t1')!.world;
  return [x * scale + tx, y * scale + ty];
};

const GESTURES: [string, () => Element, () => void][] = [
  ['a wire from a selected pin', pinOf, () => S().setSelection(['QF1'])],
  ['a bus end', () => box.querySelectorAll('.ole-bus-handle')[1], () => S().setSelection(['B1'])],
  ['a symbol size', () => box.querySelectorAll('.ole-element-scale-handle')[2], () => S().setSelection(['QF1'])],
  ['a move', () => box.querySelector('.ole-element-layer [data-element-id="QF1"]')!, () => S().setSelection(['QF1'])],
  ['a new bus', canvas, () => S().setActiveTool('busbar')],
  ['a new rectangle', canvas, () => S().setActiveTool('rect')],
];

describe('cancelling a gesture', () => {
  for (const [what, target, prepare] of GESTURES) {
    it.each(ENDS)(`${what}: %s`, async (_name, end) => {
      await act(async () => prepare());
      const { diagram, past, selection, activeTool } = S();
      const [x, y] = target === pinOf ? atPin() : [0, 0];
      await ptr(target(), 'pointerdown', x, y);
      await ptr(window, 'pointermove', x + 60, y + 60);
      if (target === pinOf) expect(S().wireDragFrom).not.toBeNull();
      expect(isDragging()).toBe(true);
      await act(async () => end());
      expect(isDragging()).toBe(false);
      await ptr(window, 'pointermove', 90, 90);
      await ptr(canvas(), 'pointerup', 90, 90);
      expect(S().diagram).toEqual(diagram);
      expect(S().past).toEqual(past);
      expect(S()).toMatchObject({
        selection,
        activeTool,
        wireDragFrom: null,
        gestureBase: null,
        annotationDraft: null,
        busbarDrawStart: null,
      });
    });
  }
});

describe('releasing', () => {
  it('ends a wire wherever the pointer is, and the floating toolbar is out of the way', async () => {
    await act(async () => S().setSelection(['QF1']));
    const bar = box.querySelector<HTMLElement>('.ole-selection-toolbar')!;
    await ptr(pinOf(), 'pointerdown', ...atPin());
    await ptr(bar, 'pointermove', 0, -100);
    expect(bar.style.visibility).toBe('hidden');
    await ptr(bar, 'pointerup', 0, -100);
    expect(bar.style.visibility).toBe('');
    expect(S().wireDragFrom).toBeNull();
    expect(S().diagram.wires).toHaveLength(1);
  });

  it('over a panel draws no wire underneath it', async () => {
    await act(async () => S().setSelection(['QF1']));
    document.elementFromPoint = () => chrome();
    await ptr(pinOf(), 'pointerdown', ...atPin());
    await ptr(chrome(), 'pointermove', 0, -100);
    await ptr(chrome(), 'pointerup', 0, -100);
    expect(S().wireDragFrom).toBeNull();
    expect(S().diagram.wires ?? []).toHaveLength(0);
  });

  it('one stretched bus is one undo step', async () => {
    await act(async () => S().setSelection(['B1']));
    await ptr(box.querySelectorAll('.ole-bus-handle')[1], 'pointerdown', 0, 0);
    for (const x of [20, 40, 60]) await ptr(window, 'pointermove', x, 0);
    await ptr(window, 'pointerup', 60, 0);
    expect(S().past).toHaveLength(1);
    expect(S().diagram.buses![0].layout!.span).toBeGreaterThan(300);
  });
});

describe('a drag without the pointer capture', () => {
  const drag = async (pointerType: string, between: () => void = () => {}) => {
    const part = box.querySelector('[data-element-id="QF1"]')!;
    const at = async (target: EventTarget, type: string, x: number) =>
      act(async () => void target.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType, bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 0 })));
    await at(part, 'pointerdown', 0);
    await at(part, 'pointermove', 60);
    await act(async () => between());
    await at(canvas(), 'pointermove', 200);
    await at(canvas(), 'pointerup', 200);
    return S().diagram.layout!.QF1.at![0];
  };
  const real = Element.prototype.setPointerCapture;
  afterEach(() => { Element.prototype.setPointerCapture = real; });

  it('moves the part all the same when the browser refuses it', async () => {
    Element.prototype.setPointerCapture = () => { throw new DOMException('gone', 'NotFoundError'); };
    expect(await drag('mouse')).not.toBe(0);
  });

  it('ends for a mouse that lost it, goes on for a finger', async () => {
    const lost = () => void canvas().dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 7, bubbles: true }));
    expect(await drag('mouse', lost)).toBe(0);
    // Selected first: a finger moves only what is.
    await act(async () => S().setSelection(['QF1']));
    expect(await drag('touch', lost)).not.toBe(0);
  });
});
