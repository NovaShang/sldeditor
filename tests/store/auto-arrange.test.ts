/** The layout command makes room for names; opening a drawing does not. */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { elementLabelBoxes } from '../../src/lib/element-labels';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const NAMES = ['D', 'C', 'B', 'A'];
/** Feeders with long names; the document lists them from right to left. */
const doc = (placed: boolean): DiagramFile => ({
  version: '1',
  elements: NAMES.flatMap((n) => [
    { id: `Q${n}`, kind: 'breaker', name: `Feeder ${n}, workshop and paint line, 40 A type B` },
    { id: `L${n}`, kind: 'load', name: `Load ${n}` },
  ]),
  buses: [{ id: 'B1' }],
  wires: NAMES.flatMap((n) => [
    { id: `w${n}`, ends: ['B1', `Q${n}.t1`] },
    { id: `v${n}`, ends: [`Q${n}.t2`, `L${n}.t_top`] },
  ]),
  ...(placed && {
    layout: Object.fromEntries(
      NAMES.flatMap((n, i) => [[`Q${n}`, { at: [600 - i * 100, 100] }], [`L${n}`, { at: [600 - i * 100, 200] }]]),
    ),
  }),
}) as DiagramFile;

function overlaps(d: DiagramFile): number {
  const boxes = [...elementLabelBoxes(compile(d), {}).values()];
  let n = 0;
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      if (Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 1.5 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 1.5) n++;
    }),
  );
  return n;
}
const x = (id: string) => S().internal.layout.get(id)!.at[0];

describe('auto-layout', () => {
  it('leaves no name on another, keeps the order, and is one undo step', () => {
    S().setDiagram(doc(true));
    expect(overlaps(S().diagram)).toBeGreaterThan(0);
    S().autoArrangeAll();
    expect(overlaps(S().diagram)).toBe(0);
    expect(['QA', 'QB', 'QC', 'QD'].map(x)).toEqual(['QA', 'QB', 'QC', 'QD'].map(x).sort((a, b) => a - b));
    for (const n of NAMES) expect(x(`Q${n}`)).toBe(x(`L${n}`));
    expect(S().past).toHaveLength(1);
    S().undo();
    expect(S().diagram).toEqual(doc(true));
  });

  it('puts selected devices in the columns of what they are wired to', () => {
    const d = doc(true);
    d.elements.forEach((e) => (e.name = e.id));
    d.layout!.QA = { at: [330, 60] };
    d.layout!.QB = { at: [390, 130] };
    S().setDiagram(d);
    S().setSelection(['QA', 'QB']);
    S().autoArrangeSelection();
    expect([x('QA'), x('QB')]).toEqual([x('LA'), x('LB')]);
    for (const id of ['LA', 'LB', 'QC', 'LC', 'QD', 'LD']) expect(S().diagram.layout![id]).toEqual(d.layout![id]);
    expect(S().past).toHaveLength(1);
  });

  it('opening a drawing without positions moves nothing apart and writes nothing', () => {
    S().setDiagram(doc(false));
    expect(S().diagram).toEqual(doc(false));
    expect(overlaps(S().diagram)).toBeGreaterThan(0);
  });
});
