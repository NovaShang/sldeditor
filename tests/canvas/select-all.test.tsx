/**
 * Ctrl+A selects what a marquee around the whole drawing would, so copy /
 * paste and delete after it are complete.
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
import { hitsInRect } from '../../src/canvas/marquee-hit';
import { useKeyboardShortcuts } from '../../src/canvas/useKeyboardShortcuts';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DOC: DiagramFile = {
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker' },
    { id: 'QF2', kind: 'breaker' },
  ],
  buses: [{ id: 'B1', layout: { at: [0, 0], span: 400 } }],
  junctions: [{ id: 'J1', layout: { at: [100, 300] } }],
  layout: { QF1: { at: [-100, 100] }, QF2: { at: [100, 100] } },
  wires: [
    { id: 'w1', ends: ['B1', 'QF1.t1'] },
    { id: 'w2', ends: ['B1', 'QF2.t1'] },
    { id: 'w3', ends: ['QF2.t2', 'J1'] },
    { id: 'w4', ends: ['QF1.t2', 'J1'] },
  ],
  annotations: [
    { id: 'T1', at: [0, 400], text: 'note' },
    { id: 'R1', type: 'rect', at: [-300, -100], size: [600, 600] },
    { id: 'EN1', type: 'enclosure', at: [-250, -50], size: [500, 400] },
    { id: 'TB1', type: 'table', at: [0, 500], colWidths: [40], rowHeights: [20], cells: [['a']] },
  ],
};

const store = () => useEditorStore.getState();
let container: HTMLDivElement;
let root: Root;
function Harness() {
  useKeyboardShortcuts();
  return null;
}
beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  store().setDiagram(structuredClone(DOC));
  await act(async () => root.render(<Harness />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});
const press = (key: string, ctrlKey = false) =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
  });

describe('Ctrl+A', () => {
  it('selects the same objects as a marquee around everything', async () => {
    await press('a', true);
    const all = hitsInRect(store().internal, store().diagram.annotations, { x: -5000, y: -5000, w: 10000, h: 10000 });
    expect([...store().selection].sort()).toEqual([...all.elements].sort());
    expect([...store().selectedAnnotations].sort()).toEqual([...all.annotations].sort());
    expect(store().selection).toEqual(expect.arrayContaining(['QF1', 'QF2', 'B1', 'J1']));
    expect(store().selectedAnnotations).toHaveLength(4);
  });

  it('copy and paste doubles the whole drawing', async () => {
    await press('a', true);
    await press('c', true);
    await press('v', true);
    const d = store().diagram;
    expect(d.elements).toHaveLength(4);
    expect(d.buses).toHaveLength(2);
    expect(d.junctions).toHaveLength(2);
    expect(d.wires).toHaveLength(8);
    expect(d.annotations).toHaveLength(8);
  });

  it('delete leaves nothing, and one undo brings it all back', async () => {
    await press('a', true);
    await press('Delete');
    const d = store().diagram;
    for (const l of [d.elements, d.buses, d.junctions, d.wires, d.annotations]) expect(l ?? []).toHaveLength(0);
    await press('z', true);
    expect(store().diagram.wires).toHaveLength(4);
    expect(store().diagram.annotations).toHaveLength(4);
  });

  it('does nothing while a name is being edited on the canvas', async () => {
    store().setSelection([]);
    store().setEditingElement('QF1');
    await press('a', true);
    expect(store().selection).toEqual(['QF1']);
  });
});
