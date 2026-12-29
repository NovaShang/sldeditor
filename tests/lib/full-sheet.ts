import type { DiagramFile } from '../../src/model';

/** One sheet of A4 with a board of `n` circuits, and a second beside it. */
export function full(paper: 'a4' | 'a1' = 'a4', n = 9): DiagramFile {
  const width = paper === 'a4' ? 1122 : 3178;
  const d: DiagramFile = {
    version: '1',
    elements: [{ id: 'G', kind: 'grid-source' }, { id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 40, poles: 3 } }],
    buses: [{ id: 'B1', name: 'DB', params: { Un: 0.4 }, layout: { at: [60 + (n * 100) / 2, 250], span: n * 100 } }],
    wires: [{ id: 'w1', ends: ['G.t_bottom', 'Q1.t1'] }, { id: 'w2', ends: ['Q1.t2', 'B1'] }],
    layout: { G: { at: [110, 100] }, Q1: { at: [110, 170] } },
    sheets: [
      { id: 's1', paper, orientation: 'landscape', at: [0, 0], title: 'Main board' },
      { id: 's2', paper: 'a4', orientation: 'landscape', at: [width + 80, 0] },
    ],
  };
  for (let i = 1; i <= n; i++) {
    d.elements.push({ id: `F${i}`, kind: 'breaker', name: `F${i}`, params: { In: 16, tripCurve: 'C', poles: 3 } }, { id: `L${i}`, kind: 'load', name: `Load ${i}`, params: { P: 0.003 } });
    Object.assign(d.layout!, { [`F${i}`]: { at: [10 + i * 100, 330] }, [`L${i}`]: { at: [10 + i * 100, 450] } });
    d.wires!.push({ id: `a${i}`, ends: ['B1', `F${i}.t1`] }, { id: `b${i}`, ends: [`F${i}.t2`, `L${i}.t_top`], params: { size: '5G2.5' } });
  }
  d.elements.push({ id: 'X', kind: 'load', name: 'On sheet 2' });
  d.layout!.X = { at: [width + 280, 300] };
  return d;
}
