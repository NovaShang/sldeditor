/**
 * Editing part of a text note. Opening the editor used to select the whole
 * text, and a press inside the open editor was taken by the select tool
 * ("grab the annotation", preventDefault) so the caret could never be moved —
 * the first keystroke replaced everything the user meant to touch up.
 *
 * @vitest-environment jsdom
 */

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
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => {
        mem.clear();
      },
    } as Storage,
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { editableText } from '../../src/canvas/text-edit';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
for (const m of ['setPointerCapture', 'releasePointerCapture'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}
if (!('hasPointerCapture' in Element.prototype)) {
  Object.assign(Element.prototype, { hasPointerCapture: () => false });
}

const TEXT = 'Feeder A to MCC';

const DIAGRAM: DiagramFile = {
  version: '1',
  elements: [{ id: 'QF1', kind: 'breaker', name: 'Main breaker' }],
  layout: { QF1: { at: [200, 200] } },
  annotations: [{ id: 'N1', at: [0, 0], text: TEXT }],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  localStorage.clear();
  useEditorStore.getState().setDiagram(structuredClone(DIAGRAM));
  useEditorStore.getState().setActiveTool('select');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<OneLineEditor />);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
});

const store = () => useEditorStore.getState();
const note = () => store().diagram.annotations?.find((a) => a.id === 'N1');
const editor = () =>
  container.querySelector<HTMLDivElement>('.ole-free-annotation-edit-fo [contenteditable]');
const hit = () =>
  container.querySelector('[data-annotation-id="N1"] .ole-free-annotation-hit')!;

type Ptr = 'pointerdown' | 'pointerup';
function ptr(target: Element, type: Ptr, x = 5, y = 5): MouseEvent {
  const Ctor = (window as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? MouseEvent;
  const e = new Ctor(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  target.dispatchEvent(e);
  return e;
}

/** Select the note, then click it again — the select tool's "edit" gesture. */
async function openByClick(x = 5, y = 5) {
  await act(async () => {
    ptr(hit(), 'pointerdown', x, y);
    ptr(hit(), 'pointerup', x, y);
  });
  await act(async () => {
    ptr(hit(), 'pointerdown', x, y);
    ptr(hit(), 'pointerup', x, y);
  });
}

async function key(target: EventTarget, k: string, init: KeyboardEventInit = {}) {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }),
    );
  });
}

describe('editing part of a text note', () => {
  it('opens with a caret at the end, not the whole text selected', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    const ed = editor()!;
    expect(ed).toBeTruthy();
    const sel = document.getSelection()!;
    expect(sel.rangeCount).toBe(1);
    expect(sel.isCollapsed).toBe(true);
    expect(sel.toString()).toBe('');
    const r = sel.getRangeAt(0);
    expect(ed.contains(r.startContainer)).toBe(true);
    // End of the text: a collapsed range after the last character.
    const pre = document.createRange();
    pre.selectNodeContents(ed);
    pre.setEnd(r.startContainer, r.startOffset);
    expect(pre.toString()).toBe(TEXT);
  });

  it('puts the caret under the click that opened the editor', async () => {
    // jsdom has no layout; stand in for the browser's hit-test: the point
    // lands after "Feeder " in the editor's text.
    (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint = () => {
      const node = editor()?.firstChild;
      if (!node) return null;
      const r = document.createRange();
      r.setStart(node, 7);
      r.collapse(true);
      return r;
    };
    await openByClick(40, 6);
    expect(store().editingAnnotation).toBe('N1');
    const sel = document.getSelection()!;
    expect(sel.isCollapsed).toBe(true);
    expect(sel.getRangeAt(0).startOffset).toBe(7);
  });

  it('a press inside the open editor is left to the editor (caret placement)', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    const ed = editor()!;
    let down!: MouseEvent;
    await act(async () => {
      down = ptr(ed, 'pointerdown');
      ptr(ed, 'pointerup');
    });
    // Not cancelled: the browser gets to move the caret / start a selection.
    expect(down.defaultPrevented).toBe(false);
    expect(store().editingAnnotation).toBe('N1');
    expect(editor()).toBe(ed);
  });

  it('keys typed in the editor never reach the canvas hotkeys', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    const ed = editor()!;
    for (const k of ['Backspace', 'Delete', 't', 'w', 'r', 'm']) await key(ed, k);
    expect(note()).toBeTruthy();
    expect(store().activeTool).toBe('select');
    expect(store().editingAnnotation).toBe('N1');
  });

  it('Enter picking an IME candidate does not commit', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    const ed = editor()!;
    await key(ed, 'Enter', { isComposing: true });
    expect(store().editingAnnotation).toBe('N1');
  });

  async function type(text: string) {
    await act(async () => {
      editor()!.textContent = text;
      editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  it('Enter is a new line, Ctrl+Enter finishes, one undo entry; Escape keeps', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    const before = store().past.length;
    await type('Feeder B to MCC');
    await key(editor()!, 'Enter');
    expect(store().editingAnnotation).toBe('N1');
    await key(editor()!, 'Enter', { ctrlKey: true });
    expect(store().editingAnnotation).toBeNull();
    expect(note()).toMatchObject({ text: 'Feeder B to MCC' });
    expect(store().past.length).toBe(before + 1);

    await act(async () => store().setEditingAnnotation('N1'));
    await type('Feeder C');
    await key(editor()!, 'Escape');
    expect(store().editingAnnotation).toBeNull();
    expect(note()).toMatchObject({ text: 'Feeder C' });
    await act(async () => store().undo());
    expect(note()).toMatchObject({ text: 'Feeder B to MCC' });
  });

  it('switching tools keeps the text and ends the edit', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    await type('Feeder D');
    // Any press outside the editor; the button itself keeps the focus off.
    const button = container.querySelector('.ole-glass button:not([data-text-edit-toolbar] button)')!;
    await act(async () => {
      ptr(button, 'pointerdown');
      store().setActiveTool('wire');
    });
    expect(note()).toMatchObject({ text: 'Feeder D' });
    expect(store().editingAnnotation).toBeNull();
    expect(store().activeTool).toBe('wire');
  });

  it('text still being typed survives the editor going away', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    await type('Feeder E');
    await act(async () => store().setEditingAnnotation(null));
    expect(note()).toMatchObject({ text: 'Feeder E' });
  });

  it('a drawing opened over the edit does not receive its text', async () => {
    await act(async () => store().setEditingAnnotation('N1'));
    await type('Feeder F');
    await act(async () => store().setDiagram(structuredClone(DIAGRAM)));
    expect(note()).toMatchObject({ text: TEXT });
  });

  it('reads blank lines once', () => {
    const el = document.createElement('div');
    el.innerHTML = 'One<div>Two</div><div><br></div><div>Four<br>Five</div><div><br></div>';
    expect(editableText(el)).toBe('One\nTwo\n\nFour\nFive\n');
  });

  it('the element name editor opens with the name selected, so typing replaces it', async () => {
    await act(async () => store().setEditingElement('QF1'));
    const ed = container.querySelector<HTMLDivElement>('.ole-element-name-editor [contenteditable]')!;
    expect(ed).toBeTruthy();
    const sel = document.getSelection()!;
    expect(sel.toString()).toBe(ed.textContent);
    expect(ed.contains(sel.getRangeAt(0).commonAncestorContainer)).toBe(true);
  });
});
