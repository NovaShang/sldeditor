// @vitest-environment jsdom
/** `markChanges`: one frame per circuit, gone with the next selection. */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMarks, markChanges, useMarks, type Mark } from '../../src/canvas/marks';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

const board = (n: number): DiagramFile => ({
  version: '1',
  elements: Array.from({ length: n }, (_, i) => [
    { id: `F${i}`, kind: 'breaker', name: `F${i}` },
    { id: `L${i}`, kind: 'load', name: `L${i}` },
  ]).flat(),
  buses: [{ id: 'B1', name: '400 V', layout: { at: [n * 40, 0], span: n * 100, rot: 0 } }],
  wires: Array.from({ length: n }, (_, i) => [
    { id: `a${i}`, ends: ['B1', `F${i}.t1`] as [string, string] },
    { id: `b${i}`, ends: [`F${i}.t2`, `L${i}.t_top`] as [string, string] },
  ]).flat(),
  layout: Object.fromEntries(
    Array.from({ length: n }, (_, i) => [
      [`F${i}`, { at: [i * 80, 80] as [number, number] }],
      [`L${i}`, { at: [i * 80, 200] as [number, number] }],
    ]).flat(),
  ),
});

let seen: readonly Mark[];
let root: Root;
function Probe() {
  seen = useMarks();
  return null;
}
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe)));
});
afterEach(() => {
  act(() => {
    clearMarks();
    root.unmount();
  });
});

describe('markChanges', () => {
  it('frames the parts of a circuit together', () => {
    useEditorStore.getState().setDiagram(board(3));
    act(() => markChanges([{ ids: ['F0', 'L0', 'b0'], tag: 'Changed' }, { ids: ['F1'], tag: 'Added' }]));
    expect(seen.map((m) => [m.tag, m.ids.length])).toEqual([['Changed', 3], ['Added', 1]]);
  });

  it('is gone when something is selected', () => {
    useEditorStore.getState().setDiagram(board(2));
    act(() => markChanges([{ ids: ['F0'], tag: 'Changed' }]));
    expect(seen).toHaveLength(1);
    act(() => useEditorStore.getState().setSelection(['F1']));
    expect(seen).toHaveLength(0);
  });

  it('says nothing when nearly everything is new', () => {
    useEditorStore.getState().setDiagram(board(15));
    act(() => markChanges([{ ids: Array.from({ length: 15 }, (_, i) => `F${i}`), tag: 'Added' }]));
    expect(seen).toHaveLength(0);
  });
});
