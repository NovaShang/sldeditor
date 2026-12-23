/** Paste and duplicate: where copies land, what they are called and wired to. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const at = (id: string) => S().diagram.layout![id].at;
const byName = (n: string) => S().diagram.elements.find((e) => e.name === n)!;

const row = (extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker', name: 'QF1' },
    { id: 'M1', kind: 'load', name: 'M1' },
    { id: 'QF2', kind: 'breaker', name: 'QF2' },
    { id: 'M2', kind: 'load', name: 'M2' },
  ],
  buses: [{ id: 'B1', layout: { at: [200, 0], span: 260 } }],
  layout: { QF1: { at: [100, 100] }, M1: { at: [100, 200] }, QF2: { at: [220, 100] }, M2: { at: [220, 200] } },
  wires: [
    { id: 'a', ends: ['B1', 'QF1.t1'] },
    { id: 'b', ends: ['QF1.t2', 'M1.t_top'] },
    { id: 'c', ends: ['B1', 'QF2.t1'] },
    { id: 'd', ends: ['QF2.t2', 'M2.t_top'] },
  ],
  ...extra,
}) as DiagramFile;

beforeEach(() => S().setDiagram(row()));

describe('duplicate', () => {
  it('continues the row on the same bus, which reaches out, in one step', () => {
    S().setSelection(['QF2', 'M2']);
    S().duplicateSelection();
    const q = byName('QF3');
    expect(at(q.id)).toEqual([340, 100]);
    expect(at(byName('M3').id)).toEqual([340, 200]);
    const ends = S().diagram.wires!.map((w) => [...w.ends].sort().join());
    expect(ends).toContain(['B1', `${q.id}.t1`].sort().join());
    const g = S().internal.buses.get('B1')!.geometry;
    expect(g.at[0] + g.span / 2).toBeGreaterThan(340);
    expect(S().selection.sort()).toEqual([q.id, byName('M3').id].sort());
    expect(S().past).toHaveLength(1);
    S().undo();
    expect(S().diagram).toEqual(row());
  });

  it('again and again goes on at the same distance', () => {
    S().setSelection(['QF2', 'M2']);
    S().duplicateSelection();
    S().duplicateSelection();
    expect(at(byName('QF4').id)).toEqual([460, 100]);
  });

  it('repeats the distance the last copy was moved to', () => {
    S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'load', name: 'M1' }], layout: { A: { at: [0, 0] } } } as DiagramFile);
    S().setSelection(['A']);
    S().duplicateSelection();
    const first = byName('M2').id;
    const [x, y] = at(first);
    S().moveElements(new Map([[first, [150 - x, 50 - y]]]));
    S().duplicateSelection();
    expect(at(byName('M3').id)).toEqual([300, 100]);
  });

  it('goes to the end of the row when the gap beside it has no room for the name', () => {
    const d = row();
    d.elements[0].name = 'QF1 workshop and paint line';
    d.layout!.QF1 = { at: [100, 60] };
    S().setDiagram(d);
    S().setSelection(['QF1']);
    S().duplicateSelection();
    // The row is what hangs from the bus, at whatever height: 120 apart.
    expect(at(S().selection[0])).toEqual([340, 60]);
  });

  it('never draws a bus into the next one', () => {
    S().setDiagram(row({ buses: [{ id: 'B1', layout: { at: [200, 0], span: 260 } }, { id: 'B2', layout: { at: [500, 0], span: 260 } }] }));
    S().setSelection(['QF2', 'M2']);
    S().duplicateSelection();
    const [a, b] = ['B1', 'B2'].map((id) => S().internal.buses.get(id)!.geometry);
    expect(a.at[0] + a.span / 2).toBeLessThan(b.at[0] - b.span / 2);
  });
});

describe('paste', () => {
  it('goes to the point given, and a second one does not lie on the first', () => {
    S().setSelection(['QF1', 'M1']);
    S().copySelection();
    S().pasteClipboard({ at: [600, 400], grid: 10 });
    const one = at(byName('QF3').id);
    expect(Math.abs(one[0] - 600)).toBeLessThanOrEqual(30);
    S().pasteClipboard({ at: [600, 400], grid: 10 });
    expect(at(byName('QF4').id)).not.toEqual(one);
    expect(S().past).toHaveLength(2);
  });

  it('gives back the name after a cut', () => {
    S().setSelection(['QF1']);
    S().cutSelection();
    S().pasteClipboard({ at: [600, 400], grid: 10 });
    expect(byName('QF1')).toBeDefined();
  });
});
