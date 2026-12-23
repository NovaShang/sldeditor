/** Paste and duplicate: where copies land, what they are called and wired to. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { targetBox } from '../../src/health/present';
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

/** A copy on a wire reads as wired into it. */
describe('free place', () => {
  const rails: DiagramFile = {
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [{ id: 'K', kind: 'make-contact', name: '-KM1' }, { id: 'A', kind: 'make-contact' }, { id: 'B', kind: 'make-contact' }],
    layout: { K: { at: [0, 200] }, A: { at: [50, 0] }, B: { at: [50, 400] } },
    wires: [],
  } as unknown as DiagramFile;
  const withWire = () => {
    S().setDiagram(rails);
    const [a, b] = ['A', 'B'].map((id) => S().internal.elementToTerminals.get(id)!.map((r) => S().internal.terminals.get(r)!));
    S().setDiagram({
      ...rails,
      wires: [{ id: 'n', ends: [a.find((t) => t.orientation === 's')!.ref, b.find((t) => t.orientation === 'n')!.ref] }],
    } as DiagramFile);
    expect(S().internal.wireRenders.size).toBe(1);
  };
  /** No wire of the drawing goes through the box of the copy. */
  const clear = (id: string) => {
    const b = targetBox(S().internal, id)!;
    const wx = 50;
    return b.maxX < wx || b.minX > wx || b.minY > 400 || b.maxY < 0;
  };

  it('duplicate keeps off a wire', () => {
    withWire();
    S().setSelection(['K']);
    S().duplicateSelection();
    expect(S().selection[0]).not.toBe('K');
    expect(clear(S().selection[0])).toBe(true);
  });

  it('so does paste that is not at the pointer', () => {
    withWire();
    S().setSelection(['K']);
    S().copySelection();
    S().pasteClipboard({ at: [50, 200], grid: 10, pointed: false });
    expect(clear(S().selection[0])).toBe(true);
  });
});

/** Feeders at `xs` below a bus (above for a negative `side`), each a breaker and a load. */
type Feeder = { n: string; x: number; side?: 1 | -1 };
const board = (feeders: Feeder[], extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: feeders.flatMap(({ n }) => [
    { id: `Q${n}`, kind: 'breaker', name: `QF${n}` },
    { id: `L${n}`, kind: 'load', name: `L${n}` },
  ]),
  buses: [{ id: 'B1', layout: { at: [600, 0], span: 1200 } }],
  layout: Object.fromEntries(
    feeders.flatMap(({ n, x, side = 1 }) => [
      [`Q${n}`, { at: [x, side * 100], ...(side < 0 ? { rot: 180 } : {}) }],
      [`L${n}`, { at: [x, side * 200], ...(side < 0 ? { rot: 180 } : {}) }],
    ]),
  ),
  wires: feeders.flatMap(({ n }) => [
    { id: `a${n}`, ends: ['B1', `Q${n}.t1`] },
    { id: `b${n}`, ends: [`Q${n}.t2`, `L${n}.t_top`] },
  ]),
  ...extra,
}) as DiagramFile;
const x = (id: string) => at(id)[0];
/** Places along the bus of the breakers just made. */
const made = () => S().selection.filter((id) => S().diagram.elements.find((e) => e.id === id)!.kind === 'breaker').map(x).sort((a, b) => a - b);
const parts = (...ns: string[]) => ns.flatMap((n) => [`Q${n}`, `L${n}`]);
const twice = (...ids: string[]) => {
  S().setSelection(ids);
  S().duplicateSelection();
  const first = made();
  S().duplicateSelection();
  return [first, made()];
};
const with_ = (d: DiagramFile, more: Partial<DiagramFile>): DiagramFile => ({
  ...d,
  elements: [...d.elements, ...(more.elements ?? [])],
  wires: [...d.wires!, ...(more.wires ?? [])],
  buses: [...d.buses!, ...(more.buses ?? [])],
  layout: { ...d.layout, ...more.layout },
});

describe('duplicate goes to the end of the row', () => {
  const four = [100, 280, 460, 640].map((x, i) => ({ n: `${i + 1}`, x }));
  /** A transformer over the bus, between two of the feeders. */
  const incomer = {
    elements: [{ id: 'T1', kind: 'transformer-2w' }],
    layout: { T1: { at: [340, -40] as [number, number] } },
    wires: [{ id: 't', ends: ['T1.t2', 'B1'] as [string, string] }],
  };

  it.each([
    ['one', ['2'], [820], [1000]],
    ['two', ['1', '2'], [820, 1000], [1180, 1360]],
    ['three', ['1', '2', '3'], [820, 1000, 1180], [1360, 1540, 1720]],
  ])('%s, under an incomer', (_, ns, first, second) => {
    S().setDiagram(with_(board(four), incomer as never));
    expect(twice(...parts(...ns))).toEqual([first, second]);
    // All of them on the bus, which reaches the last one.
    const g = S().internal.buses.get('B1')!.geometry;
    expect(g.at[0] + g.span / 2).toBeGreaterThan(second.at(-1)!);
    expect(S().diagram.wires!.filter((w) => w.ends.includes('B1'))).toHaveLength(4 + 1 + 2 * ns.length);
  });

  it('keeps the widths of the group, and the usual spacing of the row', () => {
    S().setDiagram(board([100, 220, 400, 580, 700].map((x, i) => ({ n: `${i + 1}`, x }))));
    // 120, 180, 180, 120: as often one as the other, so the last one.
    expect(twice(...parts('1', '2', '3'))).toEqual([[820, 940, 1120], [1240, 1360, 1540]]);
    S().setDiagram(board([100, 220, 400, 580].map((x, i) => ({ n: `${i + 1}`, x }))));
    expect(twice(...parts('1', '2'))).toEqual([[760, 880], [1060, 1180]]);
  });

  it('above the bus is a row of its own', () => {
    S().setDiagram(board([...four, { n: '5', x: 100, side: -1 }, { n: '6', x: 250, side: -1 }]));
    expect(twice(...parts('5', '6'))).toEqual([[400, 550], [700, 850]]);
    expect(S().selection.every((id) => at(id)[1] < 0)).toBe(true);
  });

  it('does not count a tie in line with the bus, nor go into the next section', () => {
    const d = with_(board(four), {
      elements: [{ id: 'TIE', kind: 'breaker' }],
      buses: [{ id: 'B2', layout: { at: [1100, 0], span: 500 } }],
      layout: { TIE: { at: [770, 0], rot: 90 } },
      wires: [{ id: 'x', ends: ['B1', 'TIE.t2'] }, { id: 'y', ends: ['TIE.t1', 'B2'] }],
    } as never);
    d.buses![0] = { id: 'B1', layout: { at: [370, 0], span: 660 } };
    for (const [i, px] of [900, 1080, 1260].entries()) {
      d.elements.push({ id: `R${i}`, kind: 'breaker' });
      d.layout![`R${i}`] = { at: [px, 100] };
      d.wires!.push({ id: `r${i}`, ends: ['B2', `R${i}.t1`] });
    }
    S().setDiagram(d);
    S().setSelection(parts('1', '2'));
    S().duplicateSelection();
    const [a, b] = made();
    expect(b - a).toBe(180);
    // Room at the left of the row, none at its right.
    expect(b).toBe(100 - 180);
  });

  it('without a bus: the row at the same height, not something far away', () => {
    const loads = (xs: number[]) =>
      ({
        version: '1',
        elements: xs.map((_, i) => ({ id: `P${i}`, kind: 'load', name: `P${i}` })),
        layout: Object.fromEntries(xs.map((v, i) => [`P${i}`, { at: [v, 0] }])),
      }) as DiagramFile;
    const xs = () => S().selection.map(x).sort((a, b) => a - b);
    for (const [ids, want] of [
      [['P0'], [300]],
      [['P0', 'P1'], [300, 400]],
      [['P0', 'P1', 'P2'], [300, 400, 500]],
    ] as const) {
      S().setDiagram(loads([0, 100, 200, 1500]));
      S().setSelection([...ids]);
      S().duplicateSelection();
      expect(xs()).toEqual(want);
    }
    S().setDiagram(loads([0, 900]));
    S().setSelection(['P0']);
    S().duplicateSelection();
    expect(xs()[0]).toBeGreaterThan(0);
    expect(xs()[0]).toBeLessThan(200);
  });
});
