/** Nudging, aligning, distributing: by pins, on the grid, one undo step. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const at = (id: string) => S().diagram.layout![id].at;
const pin = (ref: string) => S().internal.terminals.get(ref as never)!.world;

/** Three feeders on a bus, unevenly spaced. */
const feeders = (): DiagramFile => ({
  version: '1',
  elements: ['A', 'B', 'C'].flatMap((n) => [
    { id: `Q${n}`, kind: 'breaker' },
    { id: `L${n}`, kind: 'load' },
  ]),
  buses: [{ id: 'B1', layout: { at: [300, 0], span: 600 } }],
  layout: Object.fromEntries(
    ([['A', 100], ['B', 230], ['C', 420]] as const).flatMap(([n, x]) => [
      [`Q${n}`, { at: [x, 100] }],
      [`L${n}`, { at: [x, 200] }],
    ]),
  ),
  wires: ['A', 'B', 'C'].flatMap((n) => [
    { id: `w${n}`, ends: ['B1', `Q${n}.t1`] },
    { id: `v${n}`, ends: [`Q${n}.t2`, `L${n}.t_top`] },
  ]),
}) as DiagramFile;

beforeEach(() => {
  vi.useFakeTimers();
  S().setDiagram(feeders());
});
afterEach(() => vi.useRealTimers());

describe('nudge', () => {
  it('moves everything selected; quick presses are one undo step', () => {
    S().setSelection(['QA', 'LA']);
    for (let i = 0; i < 5; i++) S().nudgeSelection(10, 0);
    expect([at('QA'), at('LA')]).toEqual([[150, 100], [150, 200]]);
    expect(S().past).toHaveLength(1);
    S().undo();
    expect([at('QA'), at('LA')]).toEqual([[100, 100], [100, 200]]);
  });

  it('starts a new step after a pause, and for another selection', () => {
    S().setSelection(['QA']);
    S().nudgeSelection(10, 0);
    vi.advanceTimersByTime(5000);
    S().nudgeSelection(10, 0);
    expect(S().past).toHaveLength(2);
    S().setSelection(['QB']);
    S().nudgeSelection(0, 10);
    expect(S().past).toHaveLength(3);
  });

  it('there and back leaves no undo step and never eats an older one', () => {
    S().setSelection(['QA']);
    S().rotateSelection(90);
    const turned = S().diagram.layout!.QA;
    S().nudgeSelection(10, 0);
    S().nudgeSelection(-10, 0);
    expect(at('QA')).toEqual([100, 100]);
    S().undo();
    if (S().diagram.layout!.QA.rot) S().undo();
    expect(turned.rot).toBe(90);
    expect(S().diagram.layout!.QA.rot ?? 0).toBe(0);
  });

  it('does nothing without a selection', () => {
    S().nudgeSelection(10, 0);
    expect(S().past).toHaveLength(0);
  });
});

describe('arrange', () => {
  it('lines devices up by their pins, in one undo step', () => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'Q', kind: 'breaker' }, { id: 'T', kind: 'transformer-2w' }, { id: 'L', kind: 'load' }],
      layout: { Q: { at: [100, 0] }, T: { at: [130, 150] }, L: { at: [80, 300] } },
    } as DiagramFile);
    S().setSelection(['Q', 'T', 'L']);
    S().arrangeSelection('centerX', 10);
    const xs = ['Q.t1', 'T.t1', 'L.t_top'].map((r) => pin(r)[0]);
    expect(new Set(xs).size).toBe(1);
    expect(S().past).toHaveLength(1);
    S().arrangeSelection('centerX', 10);
    expect(S().past).toHaveLength(1);
  });

  it('gives whole feeders the same step, on the grid, and keeps them straight', () => {
    S().setSelection(['QA', 'LA', 'QB', 'LB', 'QC', 'LC']);
    S().arrangeSelection('distributeX', 10);
    const xs = ['A', 'B', 'C'].map((n) => at(`Q${n}`)[0]);
    expect(xs[1] - xs[0]).toBe(xs[2] - xs[1]);
    expect(xs.every((x) => x % 10 === 0)).toBe(true);
    for (const n of ['A', 'B', 'C']) expect(at(`L${n}`)[0]).toBe(at(`Q${n}`)[0]);
    expect(at('QA')).toEqual([100, 100]);
    expect(S().past).toHaveLength(1);
  });
});
