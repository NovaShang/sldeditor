/**
 * Single-letter tool hotkeys cancel the browser default when they act.
 * Firefox's "search for text when you start typing" (and its quick-find bar)
 * otherwise opens on the same keystroke and swallows the letters that follow.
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
import { useKeyboardShortcuts } from '../../src/canvas/useKeyboardShortcuts';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Shortcuts() {
  useKeyboardShortcuts();
  return null;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Shortcuts />));
  useEditorStore.getState().setActiveTool('select');
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  (document.activeElement as HTMLElement | null)?.blur?.();
});

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(e);
  });
  return e;
}

describe('tool hotkeys', () => {
  it.each([
    ['p', 'place'],
    ['P', 'place'],
    ['w', 'wire'],
    ['b', 'busbar'],
    ['t', 'text'],
    ['l', 'line'],
    ['h', 'pan'],
  ] as const)('%s switches to %s and cancels the browser default', (key, tool) => {
    const e = press(key);
    expect(useEditorStore.getState().activeTool).toBe(tool);
    expect(e.defaultPrevented).toBe(true);
  });

  it('leaves the key alone while typing in a field', () => {
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    const e = press('p', {}, input);
    expect(useEditorStore.getState().activeTool).toBe('select');
    expect(e.defaultPrevented).toBe(false);
    input.remove();
  });

  it('leaves Alt+letter and unbound letters to the browser', () => {
    expect(press('p', { altKey: true }).defaultPrevented).toBe(false);
    expect(press('q').defaultPrevented).toBe(false);
    expect(useEditorStore.getState().activeTool).toBe('select');
  });
});

describe('other keyboards', () => {
  const S = () => useEditorStore.getState();
  beforeEach(() => {
    S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'load' }], layout: { A: { at: [0, 0] } } });
    S().setSelection(['A']);
  });

  it.each([
    ['Russian', 'в', 'ц'],
    ['Arabic', 'ي', 'ص'],
    ['Hebrew', 'ג', "'"],
  ])('takes the letter from the place of the key: %s', (_, d, w) => {
    expect(press(d, { code: 'KeyD', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(S().diagram.elements).toHaveLength(2);
    press(d === 'ג' ? 'ה' : w, { code: d === 'ג' ? 'KeyV' : 'KeyW' });
    expect(S().activeTool).toBe(d === 'ג' ? 'select' : 'wire');
    S().setActiveTool('select');
    press('я', { code: 'KeyZ', ctrlKey: true });
    expect(S().diagram.elements).toHaveLength(1);
  });

  it('leaves a Latin layout as it is: AZERTY A is A, AltGr types', () => {
    press('w', { code: 'KeyZ' });
    expect(S().activeTool).toBe('wire');
    S().setActiveTool('select');
    press('ż', { code: 'KeyZ', ctrlKey: true, altKey: true });
    press('ą', { code: 'KeyA', ctrlKey: true, altKey: true });
    expect(S().activeTool).toBe('select');
  });
});

describe('a dialog or menu of the page around the editor', () => {
  it.each(['dialog', 'alertdialog', 'menu'])('keeps its keys: %s', (role) => {
    const S = () => useEditorStore.getState();
    S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'load' }], layout: { A: { at: [0, 0] } } });
    S().setSelection(['A']);
    host.insertAdjacentHTML('beforeend', `<div role="${role}"><button>x</button></div>`);
    const button = host.querySelector('button')!;
    button.focus();
    for (const key of ['Delete', 'ArrowRight', 'p', 'r', 'Escape']) press(key, {}, button);
    press('d', { ctrlKey: true, code: 'KeyD' }, button);
    expect(S().past).toHaveLength(0);
    expect(S().activeTool).toBe('select');
    expect(S().selection).toEqual(['A']);
  });

  it('but not one of the editor itself', () => {
    host.insertAdjacentHTML('beforeend', '<div class="ole-root"><div role="dialog"><button>x</button></div></div>');
    const button = host.querySelector('button')!;
    button.focus();
    press('w', {}, button);
    expect(useEditorStore.getState().activeTool).toBe('wire');
  });
});
