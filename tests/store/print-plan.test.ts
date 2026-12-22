/**
 * Before a dense drawing goes to paper: are its labels tall enough, do they
 * stay clear of each other, and which sheet makes both true.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import { advisePrint, checkPrint } from '../../src/lib/print-check';
import { MM_PER_UNIT, PRINT_TEXT_MIN_MM, type DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

/** A busbar with `n` feeders 60 units apart: breaker and load, both named. */
function board(n: number): DiagramFile {
  const ways = Array.from({ length: n }, (_, i) => i + 1);
  return {
    version: '1',
    meta: { title: 'Main board' },
    elements: ways.flatMap((i) => [
      { id: `QF${i}`, kind: 'breaker', params: { In: 32, poles: 3 } },
      { id: `L${i}`, kind: 'load', name: `Feeder ${i}`, params: { P: 0.005 } },
    ]),
    buses: [{ id: 'B1', layout: { at: [n * 30, 0], span: n * 60 } }],
    wires: ways.flatMap((i) => [
      { id: `a${i}`, ends: ['B1', `QF${i}.t1`] as [string, `${string}.${string}`] },
      { id: `b${i}`, ends: [`QF${i}.t2`, `L${i}.t_top`] as [`${string}.${string}`, `${string}.${string}`] },
    ]),
    layout: Object.fromEntries(ways.flatMap((i) => [[`QF${i}`, { at: [i * 60, 60] }], [`L${i}`, { at: [i * 60, 140] }]])),
  };
}

const S = () => useEditorStore.getState();
const load = (n: number) => S().setDiagram(board(n));
const sheet = () => S().diagram.sheets![0];
const onSheet = () => checkPrint(S().diagram, S().internal, MM_PER_UNIT / (sheet().scale ?? 1), sheet());

beforeEach(() => load(32));

describe('printing a dense drawing', () => {
  it('without a sheet: says how small the labels print', () => {
    // 1940 units across the 277 mm an A4 page leaves.
    const r = checkPrint(S().diagram, S().internal, 277 / 1940);
    expect(r.labelMm).toBeCloseTo(1, 1);
    expect(r.small).toBe(true);
    load(3);
    expect(checkPrint(S().diagram, S().internal, MM_PER_UNIT).small).toBe(false);
    S().setDiagram({ version: '1', elements: [] });
    expect(checkPrint(S().diagram, S().internal, 0.01).small).toBe(false);
  });

  it('enlarging the labels on A4 is found to run them together', () => {
    S().addSheet('a4', 'landscape');
    S().fitDrawingToSheet(sheet().id);
    expect(onSheet()).toMatchObject({ small: true, overlaps: [] });
    S().enlargeLabelsForPrint(sheet().id);
    expect(onSheet().small).toBe(false);
    expect(onSheet().overlaps.length).toBeGreaterThan(10);
  });

  it('the advised sheet solves both, in one undo step', () => {
    const plan = advisePrint(S().diagram, S().internal, 'a4')!;
    expect(plan.paper).toBe('a3');
    const steps = S().past.length;
    S().applyPrintPlan(plan);
    expect(S().past.length).toBe(steps + 1);
    expect(sheet()).toMatchObject({ paper: 'a3', title: 'Main board' });
    expect(onSheet().labelMm).toBeGreaterThanOrEqual(PRINT_TEXT_MIN_MM);
    expect(onSheet().overlaps).toEqual([]);
    S().undo();
    expect(S().diagram.sheets).toBeUndefined();
    expect(S().diagram.meta?.labelFontSize).toBeUndefined();
  });

  it('a drawing no paper can take gets no advice', () => {
    load(300);
    expect(advisePrint(S().diagram, S().internal, 'a4')).toBeNull();
  });
});

describe('a new sheet', () => {
  it('starts with the drawing title and today, and keeps what is typed', () => {
    vi.useFakeTimers({ now: new Date(2026, 2, 5, 12) });
    S().addSheet('a4', 'landscape');
    vi.useRealTimers();
    expect(sheet()).toMatchObject({ title: 'Main board', date: '2026-03-05' });
    S().updateSheet(sheet().id, { date: '' });
    expect(sheet().date).toBeUndefined();
  });
});
