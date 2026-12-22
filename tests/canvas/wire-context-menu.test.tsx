/**
 * Right-click on a wire acts on that wire. Taking down everything on the same
 * busbar is a separate entry that says how many wires it means.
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
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CanvasSvg } from '../../src/canvas/CanvasSvg';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { useLocale } from '../../src/i18n';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

const DOC: DiagramFile = {
  version: '1',
  elements: [1, 2, 3].map((n) => ({ id: `Q${n}`, kind: 'breaker' })),
  buses: [{ id: 'B1', layout: { at: [100, 0], span: 300 } }],
  wires: [1, 2, 3].map((n) => ({ id: `w${n}`, ends: ['B1', `Q${n}.t1`] as [string, `${string}.${string}`] })),
  layout: { Q1: { at: [0, 100] }, Q2: { at: [100, 100] }, Q3: { at: [200, 100] } },
};

let host: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => w.id);

beforeEach(async () => {
  useLocale.getState().setLocale('en');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    S().setDiagram(DOC);
    S().setActiveTool('select');
    root.render(
      <ContextMenuHost>
        <CanvasSvg />
      </ContextMenuHost>,
    );
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

async function rightClick(wire: string) {
  await act(async () => {
    host
      .querySelector(`[data-wire-id="${wire}"]`)!
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  });
}
const item = (text: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent?.includes(text));
async function choose(text: string) {
  await act(async () => item(text)!.click());
}

describe('right-click on a wire', () => {
  it('disconnects the clicked wire only', async () => {
    await rightClick('w2');
    expect(S().selectedWire).toBe('w2');
    await choose('Disconnect this wire');
    expect(wires()).toEqual(['w1', 'w3']);
  });

  it('offers the whole group apart, with its size', async () => {
    await rightClick('w2');
    await choose('Disconnect all 3 wires joined here');
    expect(wires()).toEqual([]);
  });

  it('a wire on its own has no group entry', async () => {
    await act(async () => S().setDiagram({ ...DOC, wires: DOC.wires!.slice(0, 1) }));
    await rightClick('w1');
    expect(item('Disconnect all')).toBeUndefined();
  });

  it('with the potential selected (Alt-click), the first entry is still the one wire', async () => {
    await act(async () => S().setSelectedNode(S().internal.terminalToNode.get('B1')!));
    await rightClick('w1');
    await choose('Disconnect this wire');
    expect(wires()).toEqual(['w2', 'w3']);
  });
});
