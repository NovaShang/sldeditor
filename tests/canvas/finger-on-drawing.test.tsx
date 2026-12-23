/**
 * A finger on the whole editor: a shaky tap is a tap, looking around changes
 * nothing, and a second finger takes back whatever the first had begun.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { intoBand } from '../../src/canvas/caret-in-view';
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

it.each([
  'wire', 'place', 'junction', 'busbar', 'text', 'rect', 'ellipse', 'enclosure', 'line', 'table', 'select', 'pan',
] as const)('%s: two fingers landing leave nothing behind, time after time', async (tool) => {
  const at = screen([0, 300]);
  const was = S().diagram;
  await act(async () => S().setActiveTool(tool, tool === 'place' ? { placeKind: 'fuse' } : undefined));
  for (const slide of [0, 40]) {
    await finger(canvas(), 'pointerdown', at);
    if (slide) await finger(canvas(), 'pointermove', by(at, slide, 0));
    await finger(canvas(), 'pointerdown', by(at, 150, 0), 8);
    await finger(canvas(), 'pointermove', by(at, 190, 0), 8);
    await finger(canvas(), 'pointerup', by(at, 190, 0), 8);
    await finger(canvas(), 'pointerup', by(at, slide, 0));
    expect(S().diagram).toBe(was);
    expect(S().past).toHaveLength(0);
    expect(S().activeTool).toBe(tool);
  }
});

it('a second finger on a note leaves the text tool in hand', async () => {
  await act(async () => {
    S().addAnnotation([0, 300], 'Note');
    S().clearSelection();
    S().setActiveTool('text');
  });
  const note = canvas().querySelector('[data-annotation-id]')!;
  const at = screen([5, 300]);
  await finger(note, 'pointerdown', at);
  await finger(canvas(), 'pointerdown', by(at, 150, 0), 8);
  await finger(canvas(), 'pointerup', by(at, 150, 0), 8);
  await finger(canvas(), 'pointerup', at);
  expect(S().activeTool).toBe('text');
  expect(S().selectedAnnotations).toEqual([]);
});

it('a tap with the junction or the text tool puts one down on release, one undo each', async () => {
  const at = screen([0, 300]);
  await act(async () => S().setActiveTool('junction'));
  await finger(canvas(), 'pointerdown', at);
  expect(S().diagram.junctions ?? []).toHaveLength(0);
  await finger(canvas(), 'pointerup', by(at, 2, 2));
  expect(S().diagram.junctions).toHaveLength(1);
  expect(S().past).toHaveLength(1);
  await act(async () => S().setActiveTool('text'));
  await finger(canvas(), 'pointerdown', by(at, 0, 80));
  expect(S().editingAnnotation).toBeNull();
  await finger(canvas(), 'pointerup', by(at, 0, 80));
  expect(S().editingAnnotation).not.toBeNull();
});

it('a tap beside a note ends the typing, the next one starts another; an empty one goes', async () => {
  const tap = async (p: Pt, target: EventTarget = canvas()) => {
    await finger(target, 'pointerdown', p);
    await finger(canvas(), 'pointerup', p);
  };
  const notes = () => (S().diagram.annotations ?? []).map((a) => ('text' in a ? a.text : a.type));
  const type = (text: string) =>
    act(async () => {
      const el = canvas().querySelector<HTMLElement>('[contenteditable]')!;
      el.textContent = text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
  await act(async () => S().setActiveTool('text'));
  const at = screen([0, 300]);
  await tap(at);
  await type('One');
  await tap(by(at, 0, 100));
  expect(S().editingAnnotation).toBeNull();
  expect(notes()).toEqual(['One']);
  expect(S().activeTool).toBe('text');
  await tap(by(at, 0, 100));
  expect(S().editingAnnotation).not.toBeNull();
  expect(notes()).toHaveLength(2);
  // Nothing written: a tap beside it, and it is gone.
  await tap(by(at, 0, 200));
  expect(S().editingAnnotation).toBeNull();
  expect(notes()).toEqual(['One']);
  // Onto a note: the caret goes into it.
  await tap(at, canvas().querySelector('[data-annotation-id]')!);
  expect(S().editingAnnotation).toBe(S().diagram.annotations![0].id);
});

it('a pan with a finger does not style the canvas anew', async () => {
  await act(async () => S().setActiveTool('pan'));
  const at = screen([0, 300]);
  const host = canvas() as HTMLElement;
  const cursor = host.style.cursor;
  await finger(host, 'pointerdown', at);
  expect(host.style.cursor).toBe(cursor);
  await finger(host, 'pointermove', by(at, 60, 0));
  expect(host.style.cursor).toBe(cursor);
  await finger(host, 'pointerup', by(at, 60, 0));
});

it('a box the browser scrolls to show the caret goes back, and the view moves instead', async () => {
  await act(async () => {
    S().addAnnotation([0, 300], 'Note');
    S().setEditingAnnotation(S().diagram.annotations![0].id);
  });
  const shell = canvas().parentElement!;
  for (const el of [canvas(), shell]) {
    const { tx, ty } = view();
    el.scrollLeft = 85;
    el.scrollTop = 20;
    await act(async () => void el.dispatchEvent(new Event('scroll')));
    expect([el.scrollLeft, el.scrollTop]).toEqual([0, 0]);
    expect([view().tx, view().ty]).toEqual([tx - 85, ty - 20]);
  }
  // Nothing is being typed: only back.
  await act(async () => S().setEditingAnnotation(null));
  const was = view();
  shell.scrollLeft = 85;
  await act(async () => void shell.dispatchEvent(new Event('scroll')));
  expect(shell.scrollLeft).toBe(0);
  expect(view()).toEqual(was);
});

it('two fingers never zoom the page, unless it came zoomed in', async () => {
  const pinch = () => {
    const e = new Event('gesturestart', { bubbles: true, cancelable: true });
    canvas().parentElement!.lastElementChild!.dispatchEvent(e);
    return e.defaultPrevented;
  };
  const vv = Object.assign(new EventTarget(), { scale: 1, height: 800, offsetTop: 0 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: vv });
  await act(async () => root.unmount());
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
  const editor = box.querySelector('.ole-root')!;
  expect(editor.hasAttribute('data-ole-no-page-zoom')).toBe(true);
  expect(pinch()).toBe(true);
  vv.scale = 2;
  vv.dispatchEvent(new Event('resize'));
  expect(editor.hasAttribute('data-ole-no-page-zoom')).toBe(false);
  expect(pinch()).toBe(false);
  Reflect.deleteProperty(window, 'visualViewport');
});

it('the caret moves just into what is visible', () => {
  expect(intoBand(500, 520, 0, 400)).toBe(400 - 12 - 520);
  expect(intoBand(200, 220, 0, 400)).toBe(0);
  expect(intoBand(-50, -50, 0, 400)).toBe(62);
  // Taller than what is left: its beginning shows.
  expect(intoBand(300, 900, 0, 400)).toBe(12 - 300);
});

describe.each([
  ['Space held', 0],
  ['the middle button', 1],
] as const)('a mouse drag with %s', (_name, button) => {
  const mouse = (target: EventTarget, type: string, [clientX, clientY]: Pt) =>
    act(async () => {
      target.dispatchEvent(
        new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', bubbles: true, cancelable: true, button, buttons: button ? 4 : 1, clientX, clientY }),
      );
    });
  const space = (type: string) =>
    act(async () => void window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', cancelable: true })));

  it.each([
    'wire', 'place', 'junction', 'busbar', 'text', 'rect', 'ellipse', 'enclosure', 'line', 'table', 'select', 'pan',
  ] as const)('pans and does nothing else, tool: %s', async (tool) => {
    await act(async () => S().setActiveTool(tool, tool === 'place' ? { placeKind: 'fuse' } : undefined));
    const was = S().diagram;
    const cursor = (canvas() as HTMLElement).style.cursor;
    if (!button) await space('keydown');
    for (const target of [canvas(), device('A')]) {
      const at = screen(target === canvas() ? [0, 300] : [0, 0]);
      const { tx } = view();
      await mouse(target, 'pointerdown', at);
      await mouse(canvas(), 'pointermove', by(at, 60, 0));
      // Space goes up first: the release is still the view's.
      if (!button && target !== canvas()) await space('keyup');
      await mouse(canvas(), 'pointerup', by(at, 60, 0));
      await act(async () => {
        target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        target.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(view().tx).toBeCloseTo(tx + 60);
    }
    expect(S().diagram).toBe(was);
    expect(S().past).toHaveLength(0);
    expect(S()).toMatchObject({ activeTool: tool, selection: [], editingAnnotation: null, editingElement: null });
    expect((canvas() as HTMLElement).style.cursor).toBe(cursor);
  });
});
