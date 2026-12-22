/**
 * Names, notes and labels behave the same wherever they are: a busbar's label
 * can be picked, dragged and renamed like a device's, text in a panel field is
 * saved before the page goes, a key pressed after a deliberate ending acts, and
 * a new note is one undo step.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OneLineEditor } from '../../src/OneLineEditor';
import { compile } from '../../src/compiler';
import { placeBusNames } from '../../src/lib/circuit-marks';
import { buildExportSvg } from '../../src/lib/export-image';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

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
  buses: [{ id: 'B1', name: 'MSP', showName: true, layout: { at: [0, -200], span: 300 } }],
  layout: { QF1: { at: [0, 0] } },
};

let box: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const bus = () => S().diagram.buses![0];
const label = () => box.querySelector('[data-element-label="B1"] text')!;
const spot = () => placeBusNames(S().internal, 7)[0];

beforeEach(async () => {
  vi.useFakeTimers();
  document.elementFromPoint = () => box.querySelector('.ole-canvas-root')!;
  S().setDiagram(structuredClone(DIAGRAM));
  S().setActiveTool('select');
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.useRealTimers();
});

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
async function key(target: EventTarget, k: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });
}
async function ptr(target: EventTarget, type: string, x: number, y: number) {
  await act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, { pointerId: 7, bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }),
    );
  });
}
const editor = () => box.querySelector<HTMLElement>('[contenteditable]')!;
async function write(text: string) {
  await act(async () => {
    editor().textContent = text;
    editor().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function rename(id: string, text: string, end: string) {
  await act(async () => S().setEditingElement(id));
  await write(text);
  await key(editor(), end);
}

describe('the label of a busbar', () => {
  it('a press selects the bus; a drag moves the label in one step, exports included', async () => {
    const before = spot();
    await ptr(label(), 'pointerdown', 0, 0);
    expect(S().selection).toEqual(['B1']);
    await ptr(window, 'pointermove', 40, 30);
    await ptr(window, 'pointerup', 40, 30);
    expect(S().past).toHaveLength(1);
    expect(bus().labelOffset).not.toEqual([0, 0]);
    const after = spot();
    expect(after.x).toBeGreaterThan(before.x);
    expect(after.y).toBeGreaterThan(before.y);
    expect(buildExportSvg(S().internal)).toContain(`x="${after.x}" y="${after.y}"`);

    await act(async () => S().resetSelectionLabelOffset());
    expect(bus()).not.toHaveProperty('labelOffset');
    expect(spot()).toEqual(before);
  });

  it('keeps the place it was given when something is drawn there', () => {
    const doc = structuredClone(DIAGRAM);
    doc.buses![0].labelOffset = [0, 0];
    doc.elements.push({ id: 'X', kind: 'breaker' });
    doc.layout!.X = { at: [-140, -210] };
    const placed = placeBusNames(compile(doc), 7)[0];
    delete doc.buses![0].labelOffset;
    expect(placeBusNames(compile(doc), 7)[0]).not.toEqual(placed);
  });

  it('double-click renames it, in one undo step', async () => {
    await act(async () => {
      label().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    await write('Main');
    await key(editor(), 'Escape');
    expect(bus().name).toBe('Main');
    expect(S().past).toHaveLength(1);
  });
});

describe('a panel field', () => {
  const type = async (el: HTMLTextAreaElement, text: string) =>
    act(async () => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const fields = async () => {
    await act(async () => S().setSelection(['QF1']));
    return [...box.querySelectorAll<HTMLTextAreaElement>('.ole-right-panel textarea')];
  };

  it.each([0, -1])('is saved when the page goes away (field %i)', async (i) => {
    const field = (await fields()).at(i)!;
    await type(field, 'typed');
    await act(async () => void window.dispatchEvent(new Event('pagehide')));
    expect(JSON.stringify(S().diagram.elements[0])).toContain('typed');
    expect(S().past).toHaveLength(1);
  });

  it('Esc in the note saves at once and leaves the field', async () => {
    const note = (await fields()).at(-1)!;
    await type(note, 'typed');
    await key(note, 'Escape');
    expect(JSON.stringify(S().diagram.elements[0])).toContain('typed');
    expect(document.activeElement).not.toBe(note);
  });
});

describe('keys after a name or note', () => {
  it('Esc is deliberate: the next key is a command', async () => {
    await rename('QF1', 'A', 'Escape');
    await key(window, 't');
    expect(S().activeTool).toBe('text');
  });

  it('after Enter a run of letters is typing', async () => {
    await rename('QF1', 'A', 'Enter');
    for (const k of ['w', 'b', 'Backspace']) await key(window, k);
    await wait(1000);
    expect(S().activeTool).toBe('select');
    expect(S().past).toHaveLength(1);
  });

  it('after Enter one letter alone acts, at the latest when the pointer goes down', async () => {
    await rename('QF1', 'A', 'Enter');
    await key(window, 'w');
    await wait(250);
    expect(S().activeTool).toBe('wire');

    await act(async () => S().setActiveTool('select'));
    await rename('QF1', 'B', 'Enter');
    await key(window, 't');
    await ptr(box.querySelector('.ole-canvas-root')!, 'pointerdown', 50, 50);
    expect(S().activeTool).toBe('text');
  });

  it('typing on does not hold shortcuts off for ever', async () => {
    await rename('QF1', 'A', 'Enter');
    for (let i = 0; i < 20; i++) {
      await key(window, 'x');
      await wait(100);
    }
    await key(window, 'w');
    expect(S().activeTool).toBe('wire');
  });
});

describe('a new note', () => {
  const add = () =>
    act(async () => {
      S().setEditingAnnotation(S().addAnnotation([0, 0], ''));
    });

  it('is one step with its text', async () => {
    await add();
    await write('Hi');
    await key(editor(), 'Escape');
    expect(S().diagram.annotations).toHaveLength(1);
    await act(async () => S().undo());
    expect(S().diagram).toEqual(DIAGRAM);
    await act(async () => S().redo());
    expect(S().diagram.annotations).toMatchObject([{ text: 'Hi' }]);
  });

  it('left empty leaves no step', async () => {
    await add();
    await key(editor(), 'Escape');
    expect(S().past).toHaveLength(0);
    expect(S().diagram).toEqual(DIAGRAM);
  });
});
