/**
 * The library search by keyboard, and the text tool from one note to the next.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mem.size;
      },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { OneLineEditor } from '../../src/OneLineEditor';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}
if (!('innerText' in HTMLElement.prototype)) {
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    get(this: HTMLElement) {
      return this.textContent ?? '';
    },
    set(this: HTMLElement, v: string) {
      this.textContent = v;
    },
  });
}

const S = () => useEditorStore.getState();
let box: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'breaker' }], layout: { A: { at: [0, 0] } } } as DiagramFile);
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root.render(<OneLineEditor />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const press = (el: Element, key: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

describe('library search', () => {
  const search = () => box.querySelector<HTMLInputElement>('.ole-lib input');
  const type = (text: string) =>
    act(async () => {
      const el = search()!;
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  beforeEach(() => act(async () => S().setActiveTool('place', { placeKind: null })));

  it('Enter takes the first result, the arrows another', async () => {
    await type('fuse');
    await press(search()!, 'Enter');
    const first = S().placeKind;
    expect(first).toBeTruthy();
    // Picked, the library is away; the next pick opens it again.
    expect(search()).toBeNull();
    await act(async () => S().setActiveTool('place', { placeKind: null }));
    await type('fuse');
    await press(search()!, 'ArrowDown');
    await press(search()!, 'Enter');
    expect(S().placeKind).toBeTruthy();
    expect(S().placeKind).not.toBe(first);
  });

  it('Esc clears the text, then closes', async () => {
    await type('fuse');
    await press(search()!, 'Escape');
    expect(search()!.value).toBe('');
    await press(search()!, 'Escape');
    expect(search()).toBeNull();
  });
});

describe('text tool', () => {
  const click = (x: number, y: number) =>
    act(async () => {
      const Ctor = (window as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
      const at = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y };
      const on = box.querySelector('.ole-canvas-svg > rect')!;
      on.dispatchEvent(new Ctor('pointerdown', at));
      on.dispatchEvent(new Ctor('pointerup', at));
    });

  it('a click ends the note and starts the next one there', async () => {
    await act(async () => S().setActiveTool('text'));
    await click(100, 100);
    const first = S().editingAnnotation;
    expect(first).toBeTruthy();
    const field = box.querySelector<HTMLElement>('[contenteditable], .ole-annotation-layer textarea')!;
    await act(async () => {
      if (field instanceof HTMLTextAreaElement) {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'one');
      } else field.textContent = 'one';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(300, 100);
    expect(S().activeTool).toBe('text');
    expect(S().editingAnnotation).toBeTruthy();
    expect(S().editingAnnotation).not.toBe(first);
    expect(S().diagram.annotations).toHaveLength(2);
    // Nothing written in the second: it goes.
    await click(500, 100);
    expect(S().diagram.annotations).toHaveLength(2);
  });
});
