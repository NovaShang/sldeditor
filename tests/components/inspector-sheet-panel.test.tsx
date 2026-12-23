/**
 * The inspector on a phone: a bottom sheet with a collapse toggle and a close
 * button, not the floating column; on a desktop-width editor, unchanged.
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
import { dispatchSyntheticPointerCancel } from '../../src/canvas/synthetic-pointer-cancel';
import { RightPanel } from '../../src/components/RightPanel';
import { getInspectorSheetTop } from '../../src/components/inspector-sheet';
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
          <RightPanel />
        </ContextMenuHost>
      </TierContext.Provider>,
    ),
  );
}

describe('inspector on a phone', () => {
  it('is a bottom sheet with collapse and close', () => {
    coarse = true;
    render('mini');
    const sheet = host.querySelector('.ole-inspector-sheet');
    expect(sheet).not.toBeNull();
    expect(getInspectorSheetTop()).not.toBeNull();
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Collapse properties"]')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    act(() => toggle.click());
    const expand = host.querySelector<HTMLButtonElement>('button[aria-label="Expand properties"]')!;
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    // Collapsed hides the fields but keeps them mounted: a half-typed value
    // is not committed by a collapse.
    expect(host.querySelector('.ole-inspector-sheet-body')!.hasAttribute('hidden')).toBe(true);
    expect(host.querySelector('.ole-inspector-sheet-body input')).not.toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!.click());
    expect(st().selection).toEqual([]);
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    expect(getInspectorSheetTop()).toBeNull();
  });

  it('opens when the press that selected is over, and an open one stays', () => {
    coarse = true;
    act(() => st().clearSelection());
    render('mini');
    const finger = (type: string, pointerId: number) =>
      host.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true }));
    const up = () => finger('pointerup', 3);
    const press = (ids: string[]) => {
      finger('pointerdown', 3);
      st().setSelection(ids);
    };
    act(() => press(['Q1']));
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    // A second finger stops the drag; both are still down.
    act(() => {
      finger('pointerdown', 4);
      dispatchSyntheticPointerCancel(host, 3);
    });
    act(() => void finger('pointerup', 4));
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    act(() => void up());
    expect(host.querySelector('.ole-inspector-sheet')).not.toBeNull();
    act(() => press(['Q1']));
    expect(host.querySelector('.ole-inspector-sheet')).not.toBeNull();
    act(() => void up());
  });

  it('stays the floating column on a desktop-width editor', () => {
    coarse = false;
    render('full');
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    expect(host.querySelector('.ole-right-panel')).not.toBeNull();
  });
});
