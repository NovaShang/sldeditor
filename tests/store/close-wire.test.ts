/** Deleting a device in line on a single-line diagram closes its wire. */
import { describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => [...w.ends].sort().join('-'));

const chain = (kind: string, extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: [{ id: 'G', kind: 'grid-source' }, { id: 'X', kind }, { id: 'Y', kind: 'breaker' }, { id: 'L', kind: 'load' }],
  layout: { G: { at: [0, 0] }, X: { at: [0, 100] }, Y: { at: [0, 200] }, L: { at: [0, 300] } },
  wires: [
    { id: 'a', ends: ['G.t_bottom', 'X.t1'], label: 'YJV 4x95' },
    { id: 'b', ends: ['X.t2', 'Y.t1'] },
    { id: 'c', ends: ['Y.t2', 'L.t_top'] },
  ],
  ...extra,
}) as DiagramFile;

const without = (ids: string[], opts?: { closeWires?: boolean }) => {
  S().setSelection(ids);
  S().deleteSelection(opts);
};

describe('delete on a single-line diagram', () => {
  it.each(['breaker', 'fuse', 'energy-meter', 'ct'])('closes the wire through a %s, one undo', (kind) => {
    S().setDiagram(chain(kind));
    without(['X']);
    expect(wires()).toEqual(expect.arrayContaining(['G.t_bottom-Y.t1', 'L.t_top-Y.t2']));
    expect(wires()).toHaveLength(2);
    expect(S().past).toHaveLength(1);
    S().undo();
    expect(S().diagram).toEqual(chain(kind));
  });

  it('closes it once through two devices', () => {
    S().setDiagram(chain('fuse'));
    without(['X', 'Y']);
    expect(wires()).toEqual(['G.t_bottom-L.t_top']);
  });

  it('takes the wires away when asked to', () => {
    S().setDiagram(chain('fuse'));
    without(['X'], { closeWires: false });
    expect(wires()).toEqual(['L.t_top-Y.t2']);
  });

  it('never closes through a transformer', () => {
    S().setDiagram(chain('transformer-2w'));
    without(['X']);
    expect(wires()).toEqual(['L.t_top-Y.t2']);
  });

  it('never joins two buses when their tie goes', () => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'T', kind: 'breaker' }],
      buses: [{ id: 'B1', layout: { at: [0, 0], span: 200 } }, { id: 'B2', layout: { at: [300, 0], span: 200 } }],
      layout: { T: { at: [150, 0], rot: 90 } },
      wires: [{ id: 'a', ends: ['B1', 'T.t1'] }, { id: 'b', ends: ['T.t2', 'B2'] }],
    } as DiagramFile);
    without(['T']);
    expect(wires()).toEqual([]);
  });
});
