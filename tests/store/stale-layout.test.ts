/**
 * A `layout` entry keyed by something that is not an element (a removed
 * device, a bus id) is reported as E004 on every compile, and nothing in the
 * editor addresses it. Loading and every dispatch prune such entries.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

// Memory localStorage: the persist middleware writes on every `set`.
vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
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
  } as Storage;
});

import { useEditorStore } from '../../src/store';
import { pruneStaleLayout, type DiagramFile } from '../../src/model';
import { compile } from '../../src/compiler';

const DIAGRAM: DiagramFile = {
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker' },
    { id: 'QF2', kind: 'breaker' },
  ],
  buses: [{ id: 'B1', layout: { at: [0, 300], span: 400 } }],
  layout: {
    QF1: { at: [0, 0] },
    QF2: { at: [120, 100] },
    // A device removed without its placement, and a bus position written
    // where only elements belong.
    GONE: { at: [40, 40], mirror: true },
    B1: { at: [-500, -200] },
  },
  wires: [{ id: 'w1', ends: ['B1', 'QF1.t1'] }],
};

const store = () => useEditorStore.getState();
const e004 = () => store().internal.diagnostics.filter((d) => d.code === 'E004');

describe('pruneStaleLayout', () => {
  it('drops entries for non-elements and keeps the rest', () => {
    expect(compile(DIAGRAM).diagnostics.filter((d) => d.code === 'E004')).toHaveLength(2);
    const out = pruneStaleLayout(DIAGRAM);
    expect(out.layout).toEqual({ QF1: { at: [0, 0] }, QF2: { at: [120, 100] } });
    expect(out.buses).toBe(DIAGRAM.buses);
    expect(compile(out).diagnostics.filter((d) => d.code === 'E004')).toEqual([]);
  });

  it('returns the same object when nothing is stale', () => {
    const clean = pruneStaleLayout(DIAGRAM);
    expect(pruneStaleLayout(clean)).toBe(clean);
    const none: DiagramFile = { version: '1', elements: [] };
    expect(pruneStaleLayout(none)).toBe(none);
  });

  it('removes the layout key entirely when every entry was stale', () => {
    const out = pruneStaleLayout({ version: '1', elements: [], layout: { X: { at: [0, 0] } } });
    expect(out.layout).toBeUndefined();
  });
});

describe('the store never keeps a stale layout entry', () => {
  beforeEach(() => {
    store().setDiagram(structuredClone(DIAGRAM));
  });

  it('prunes on load', () => {
    expect(Object.keys(store().diagram.layout ?? {})).toEqual(['QF1', 'QF2']);
    expect(e004()).toEqual([]);
  });

  it('prunes what a host mutator removes without its placement', () => {
    store().dispatch((d) => ({ ...d, elements: d.elements.filter((e) => e.id !== 'QF2') }));
    expect(store().diagram.layout).toEqual({ QF1: { at: [0, 0] } });
    expect(e004()).toEqual([]);
    // One undo entry, and undo brings the element and its placement back.
    store().undo();
    expect(store().diagram.elements.map((e) => e.id)).toEqual(['QF1', 'QF2']);
    expect(store().diagram.layout?.QF2).toEqual({ at: [120, 100] });
  });

  it('prunes a stale entry a host mutator writes', () => {
    store().dispatch((d) => ({ ...d, layout: { ...d.layout, B1: { at: [0, 0] } } }));
    expect(Object.keys(store().diagram.layout ?? {})).toEqual(['QF1', 'QF2']);
    expect(e004()).toEqual([]);
  });
});
