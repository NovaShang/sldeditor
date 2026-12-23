/** Deleting a junction leaves the wires that run through it. */
import { describe, expect, it } from 'vitest';
import type { DiagramFile, Wire } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
const star = (wires: Partial<Wire>[], meta = {}): DiagramFile => ({
  version: '1',
  meta,
  elements: [],
  junctions: [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('S', 100, 200), j('M', 100, 100)],
  wires: wires.map((w, i) => ({ id: `w${i}`, ...w })),
}) as unknown as DiagramFile;
const del = (d: DiagramFile, ids = ['M'], opts?: { closeWires?: boolean }) => {
  S().setDiagram(d);
  S().setSelection(ids);
  S().deleteSelection(opts);
  return (S().diagram.wires ?? []).map((w) => [...w.ends].sort().join('-')).sort();
};
const arm = (to: string, more: Partial<Wire> = {}): Partial<Wire> => ({ ends: ['M', to], ...more });

describe('deleting a junction', () => {
  it('a crossing is two wires again, that hop, in one step', () => {
    const d = star([arm('W'), arm('E'), arm('N'), arm('S')], { wireHops: true });
    expect(del(d)).toEqual(['E-W', 'N-S']);
    expect([...S().internal.wireRenders.values()].filter((r) => r.drawn)).toHaveLength(1);
    expect(S().diagram.junctions!.map((x) => x.id)).not.toContain('M');
    S().undo();
    expect(S().diagram).toEqual(d);
  });

  it('a T keeps the through wire with what it says, and loses the branch', () => {
    const cable = { params: { cable: 'YJV 4x95' }, labelParams: ['cable'], color: 'red' as const };
    expect(del(star([arm('W', cable), arm('E', cable), arm('N', { label: 'branch' })]))).toEqual(['E-W']);
    expect(S().diagram.wires![0]).toMatchObject(cable);
    expect(S().diagram.wires![0].label).toBeUndefined();
    expect(S().diagram.junctions!.map((x) => x.id)).not.toContain('N');
  });

  it('a corner stays where it was drawn', () => {
    const d = star([arm('W'), arm('S')]);
    S().setDiagram(d);
    expect(del(d)).toEqual(['S-W']);
    expect(S().internal.wireRenders.get(S().diagram.wires![0].id)!.path).toContainEqual([100, 100]);
  });

  it('two different cables keep their joint; with Shift all goes', () => {
    const d = star([arm('W', { label: 'A' }), arm('E', { label: 'B' })]);
    expect(del(d)).toEqual(['E-M', 'M-W']);
    expect(S().past).toHaveLength(0);
    expect(S().selection).toEqual(['M']);
    expect(del(d, ['M'], { closeWires: false })).toEqual([]);
  });

  it('a T between two different cables loses its branch and its dot', () => {
    expect(del(star([arm('W', { label: 'A' }), arm('E', { label: 'B' }), arm('N')]))).toEqual(['E-M', 'M-W']);
  });

  it('two in a row at once', () => {
    const d = star([arm('W'), arm('K'), { ends: ['K', 'E'] }, arm('N')]);
    d.junctions!.push(j('K', 150, 100) as never);
    expect(del(d, ['M', 'K'])).toEqual(['E-W']);
  });

  it('together with a device in the line', () => {
    const d = star([arm('W'), arm('E'), arm('N')]);
    d.elements = [{ id: 'Q', kind: 'breaker' }];
    d.layout = { Q: { at: [300, 100], rot: 90 } };
    d.junctions!.push(j('F', 400, 100) as never);
    d.wires = [{ id: 'a', ends: ['W', 'M'] }, { id: 'b', ends: ['M', 'Q.t2'] }, { id: 'c', ends: ['Q.t1', 'F'] }, { id: 'n', ends: ['M', 'N'] }];
    expect(del(d, ['M', 'Q'])).toEqual(['F-W']);
  });
});
