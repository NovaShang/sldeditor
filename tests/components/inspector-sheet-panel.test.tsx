/**
 * The card of what is selected on a phone: one row in the toolbar's place,
 * opened into a bottom sheet; on a desktop-width editor it floats.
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
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { RightPanel } from '../../src/components/RightPanel';
import { FloatingToolbar } from '../../src/components/FloatingToolbar';
import { usePanels } from '../../src/hooks/use-panels';
import { TierContext, type Tier } from '../../src/hooks/editor-tier';
import { useLocale } from '../../src/i18n';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let coarse = false;
const st = () => useEditorStore.getState();

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  st().setDiagram({
    version: '1',
    elements: [{ id: 'Q1', kind: 'breaker', name: 'Q1' }],
  });
  st().setSelection(['Q1']);
  usePanels.getState().setInspectorOpen(false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(tier: Tier) {
  act(() =>
    root.render(
      <TierContext.Provider value={tier}>
        <ContextMenuHost>
          <FloatingToolbar />
          <RightPanel />
        </ContextMenuHost>
      </TierContext.Provider>,
    ),
  );
}

describe('inspector on a phone', () => {
  const unfold = () => act(() => host.querySelector<HTMLElement>('.ole-inspector-peek .fs > button')!.click());
  const byLabel = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;

  it('is one line first, a sheet on demand, and folds back', () => {
    coarse = true;
    render('mini');
    const line = () => host.querySelector('.ole-inspector-peek');
    const sheet = () => host.querySelector('.ole-inspector-sheet');
    expect(line()!.textContent).toContain('Q1');
    expect(sheet()).toBeNull();
    expect(host.querySelector('.ole-tbar')).toBeNull();
    unfold();
    expect(sheet()).not.toBeNull();
    expect(line()).toBeNull();
    act(() => byLabel('Collapse properties').click());
    expect(sheet()).toBeNull();
    expect(line()).not.toBeNull();
    expect(st().selection).toEqual(['Q1']);
    act(() => byLabel('Clear selection').click());
    expect(st().selection).toEqual([]);
    expect(line()).toBeNull();
    expect(host.querySelector('.ole-tbar')).not.toBeNull();
  });

  it('keeps what was typed when it is folded', () => {
    coarse = true;
    render('mini');
    unfold();
    const field = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      '.ole-inspector-sheet :is(input, textarea)',
    )!;
    const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    act(() => {
      field.focus();
      Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(field, 'Q9');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => byLabel('Collapse properties').click());
    expect(st().diagram.elements[0].name).toBe('Q9');
  });

  it('pulled down, the sheet folds; a little way, it stays', () => {
    coarse = true;
    render('mini');
    unfold();
    const sheet = host.querySelector<HTMLElement>('.ole-inspector-sheet')!;
    Object.defineProperty(sheet, 'offsetHeight', { value: 400 });
    const pull = (dy: number) => {
      const grip = host.querySelector('.ole-sheet-grip')!;
      const send = (type: string, y: number, at: number) => {
        const e = new PointerEvent(type, { pointerId: 5, clientY: y, bubbles: true });
        Object.defineProperty(e, 'timeStamp', { value: at });
        act(() => void grip.dispatchEvent(e));
      };
      send('pointerdown', 450, 0);
      send('pointermove', 450 + dy, 400);
      send('pointerup', 450 + dy, 600);
    };
    pull(30);
    expect(host.querySelector('.ole-inspector-sheet')).not.toBeNull();
    pull(260);
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    expect(host.querySelector('.ole-inspector-peek')).not.toBeNull();
  });

  it('stays the floating column on a desktop-width editor', () => {
    coarse = false;
    render('full');
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    expect(host.querySelector('.ole-right-panel')).not.toBeNull();
  });
});
