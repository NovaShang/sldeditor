/** Places of a picture that could not be read: kept in the document, decided
 *  in one step, gone with what they are about. */
import { beforeEach, describe, expect, it } from 'vitest';
import { readRating, unsureSpots, unsureValue, withUnsureAttached, withUnsureKept, withUnsureValue, type DiagramFile, type UnsureSpot } from '../../src/model';
import { libraryById } from '../../src/element-library';
import { applyInsert, planInsertOnWire } from '../../src/canvas/insert-on-wire';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const spots: UnsureSpot[] = [
  { n: 1, on: 'F3', prop: 'params.In', why: '16 or 10', readings: [{ value: 16, text: 'C16' }, { value: 10, text: 'C10' }], picture: 'p', box: [0.4, 0.4, 0.1, 0.1] },
  { n: 2, on: 'w', prop: 'params.length', why: 'a fold' },
  { n: 3, why: 'smudged', what: 'Date', value: '2019' },
];
const doc = (unsure: unknown = spots): DiagramFile =>
  ({
    version: '1',
    meta: { title: 'T', unsure },
    elements: [
      { id: 'F3', kind: 'breaker', name: 'F3', params: { In: 16 } },
      { id: 'M', kind: 'load', params: {} },
    ],
    wires: [{ id: 'w', ends: ['F3.t2', 'M.t_top'], params: { length: 12, size: '3G2.5' }, autoParams: ['size', 'length'] }],
    layout: { F3: { at: [0, 0] }, M: { at: [0, 200] } },
  }) as unknown as DiagramFile;
const spot = (n: number) => unsureSpots(S().diagram).find((s) => s.n === n);
const inOf = () => S().diagram.elements.find((e) => e.id === 'F3')?.params?.In;

beforeEach(() => S().setDiagram(doc()));

describe('unsure spots', () => {
  it('a choice sets the value and decides the spot, and one undo takes back both', () => {
    S().dispatch((d) => withUnsureValue(d, 1, 10));
    expect([inOf(), spot(1)?.done]).toEqual([10, true]);
    S().undo();
    expect([inOf(), spot(1)?.done]).toEqual([16, undefined]);
    S().redo();
    expect([inOf(), spot(1)?.done]).toEqual([10, true]);
  });

  it('the value that is there is confirmed, and no longer worked out by the editor', () => {
    S().dispatch((d) => withUnsureValue(d, 2, 12));
    expect(spot(2)?.done).toBe(true);
    const wire = S().diagram.wires![0];
    expect([wire.params?.length, wire.autoParams]).toEqual([12, ['size']]);
  });

  it('keeps everything as drawn in one step', () => {
    S().dispatch(withUnsureKept);
    expect(unsureSpots(S().diagram).every((s) => s.done)).toBe(true);
    expect(inOf()).toBe(16);
    const now = S().diagram;
    S().dispatch(withUnsureKept);
    expect(S().diagram).toBe(now);
    S().undo();
    expect(unsureSpots(S().diagram).some((s) => s.done)).toBe(false);
  });

  it('something the drawing does not hold keeps its value itself', () => {
    S().dispatch((d) => withUnsureValue(d, 3, '2018'));
    expect(unsureValue(S().diagram, spot(3)!)).toBe('2018');
  });

  it('goes with what it is about, for good, and comes back with undo', () => {
    S().setSelection(['F3']);
    S().deleteSelection();
    expect(spot(1)).toBeUndefined();
    expect(S().diagram.meta?.unsure?.some((s) => s.n === 1)).toBe(false);
    S().undo();
    expect(spot(1)).toBeDefined();
  });

  it('a value changed elsewhere decides it; a move, or a value worked out, does not', () => {
    S().moveElements(new Map([['F3', [20, 0]]]));
    expect(spot(1)?.done).toBeUndefined();
    S().dispatch((d) => ({ ...d, wires: d.wires!.map((w) => ({ ...w, params: { ...w.params, length: 14 } })) }));
    expect(spot(2)?.done).toBeUndefined();
    S().updateElement('F3', { params: { In: 20 } });
    expect(spot(1)?.done).toBe(true);
  });

  it('an edit that brings the spot does not decide it', () => {
    S().setDiagram(doc([]));
    S().dispatch((d) => ({
      ...d,
      meta: { ...d.meta, unsure: [spots[0]] },
      elements: d.elements.map((e) => (e.id === 'F3' ? { ...e, params: { In: 10 } } : e)),
    }));
    expect(spot(1)?.done).toBeUndefined();
  });

  it('reads whatever a file holds', () => {
    expect(unsureSpots(doc('x'))).toEqual([]);
    const odd = [null, 1, { n: 1 }, { n: 2, why: 'x', on: 'gone', prop: 'name' }, { n: 3, why: 'x', box: [0, 0, 9, 1], readings: [null, { value: {} }] }, { n: 3, why: 'twice' }];
    expect(unsureSpots(doc(odd))).toEqual([{ n: 3, why: 'x' }]);
    S().setDiagram(doc(odd));
    S().dispatch(withUnsureKept);
    expect(unsureSpots(S().diagram)).toEqual([{ n: 3, why: 'x', done: true }]);
  });

  it('leaves a document without the field alone', () => {
    const d = doc();
    delete d.meta!.unsure;
    S().setDiagram(d);
    S().updateElement('F3', { name: 'F9' });
    expect(S().diagram.meta).not.toHaveProperty('unsure');
  });

  it('taking the value away decides nothing, and opens a decided one again', () => {
    S().updateElement('F3', { params: { In: undefined as never } });
    expect(spot(1)?.done).toBeUndefined();
    S().updateElement('F3', { params: { In: 10 } });
    expect(spot(1)?.done).toBe(true);
    S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'F3' ? { ...e, params: {} } : e)) }));
    expect(spot(1)?.done).toBeUndefined();
  });

  it('goes when the device becomes one without that param, stays otherwise', () => {
    S().changeKind('F3', 'fuse');
    expect(spot(1)).toMatchObject({ on: 'F3' });
    S().changeKind('F3', 'luminaire');
    expect(spot(1)).toBeUndefined();
    S().undo();
    expect(spot(1)).toBeDefined();
  });

  it('a value changed together with the list written anew is decided', () => {
    const edit = (over: Partial<UnsureSpot>) =>
      S().dispatch((d) => ({
        ...d,
        meta: { ...d.meta, unsure: unsureSpots(d).map((s) => ({ ...s, ...over })) },
        elements: d.elements.map((e) => (e.id === 'F3' ? { ...e, params: { In: 10 } } : e)),
      }));
    edit({});
    expect([spot(1)?.done, spot(2)?.done]).toEqual([true, undefined]);
    S().undo();
    // Marked again in other words: still a question.
    edit({ why: '10 or 13' });
    expect(spot(1)?.done).toBeUndefined();
  });
});

describe('a spot about nothing on the drawing goes to the text that says the same', () => {
  const note = (id: string, text: string) => ({ id, at: [10, 10], text });
  const loose = (over: Partial<UnsureSpot> = {}, annotations: object[] = [note('A1', '长 ?? m')], rest: object = {}) =>
    withUnsureAttached({ ...doc([{ n: 1, why: 'not given', value: '?? m', ...over }]), annotations, ...rest } as DiagramFile);
  const where = (d: DiagramFile) => unsureSpots(d).map((s) => [s.on, s.prop]);

  it('is about the note, and a choice changes only that part of it', () => {
    const d = loose({ value: '?? m', readings: [{ value: '?? m' }, { value: '35 m' }] });
    expect(unsureSpots(d)).toEqual([{ n: 1, why: 'not given', on: 'A1', prop: 'text', readings: [{ value: '长 ?? m', text: '?? m' }, { value: '长 35 m', text: '35 m' }] }]);
    S().setDiagram(d);
    S().dispatch((x) => withUnsureValue(x, 1, '长 35 m'));
    expect([S().diagram.annotations![0], spot(1)?.done]).toEqual([note('A1', '长 35 m'), true]);
    S().undo();
    expect(spot(1)?.done).toBeUndefined();
    S().dispatch((x) => ({ ...x, annotations: x.annotations!.map((a) => ({ ...a, at: [50, 50] })) as never }));
    expect(spot(1)?.done).toBeUndefined();
    S().dispatch((x) => ({ ...x, annotations: x.annotations!.map((a) => ({ ...a, text: '40 m' })) as never }));
    expect(spot(1)?.done).toBe(true);
    S().dispatch((x) => ({ ...x, annotations: [] }));
    expect(spot(1)).toBeUndefined();
  });

  it('finds it in any width and case, and in a name', () => {
    expect(where(loose({}, [note('A1', '长？？ Ｍ。')]))).toEqual([['A1', 'text']]);
    expect(where(loose({ value: 'Kitchen' }, [], { elements: [{ id: 'M', kind: 'load', name: 'kitchen 2' }] }))).toEqual([['M', 'name']]);
  });

  it('stays loose when it is written nowhere, more than once, or as part of another value', () => {
    const none = [[undefined, undefined]];
    expect(where(loose({}, []))).toEqual(none);
    expect(where(loose({}, [note('A1', '?? m'), note('A2', 'L = ?? m.')]))).toEqual(none);
    expect(where(loose({}, [note('A1', '?? m, ?? m')]))).toEqual(none);
    expect(where(loose({}, [note('A1', '?? m'), { id: 'T', type: 'table', at: [0, 0], colWidths: [1], rowHeights: [1], cells: [['?? m']] }]))).toEqual(none);
    for (const text of ['C16', '160', '3×16', '1.16', '16.5']) expect(where(loose({ value: '16' }, [note('A1', text)])), text).toEqual(none);
    // The id is that of a device as well: the number would stand there.
    expect(where(loose({}, [note('F3', '?? m')]))).toEqual(none);
  });

  it('leaves settled ones and drawings without any alone', () => {
    for (const d of [doc([]), doc([{ n: 1, why: 'x', value: '?? m', done: true }])]) expect(withUnsureAttached(d)).toBe(d);
  });
});

describe('letter and number of a breaker are one place', () => {
  const rated = (over: Partial<UnsureSpot> = {}) => {
    S().setDiagram({
      ...doc([{ n: 1, on: 'F3', prop: 'rating', why: 'faded', readings: [{ value: 'C16' }, { value: 'B10' }], ...over }]),
      elements: [{ id: 'F3', kind: 'breaker', params: { In: 16, tripCurve: 'C' } }, { id: 'M', kind: 'load' }],
    } as DiagramFile);
  };
  const params = () => S().diagram.elements[0].params;
  beforeEach(() => rated());

  it('reads them in the ways they are written', () => {
    expect(['C16', 'c 16 A', '16', 'D', '2,5'].map(readRating)).toEqual([{ tripCurve: 'C', In: 16 }, { tripCurve: 'C', In: 16 }, { In: 16 }, { tripCurve: 'D' }, { In: 2.5 }]);
    expect(['', 'C1?', 'gG 16', 'A'.repeat(2)].map(readRating)).toEqual([null, null, null, null]);
  });

  it('a choice sets both, and one undo takes back both', () => {
    expect(unsureValue(S().diagram, spot(1)!)).toBe('C16');
    S().dispatch((d) => withUnsureValue(d, 1, 'B10'));
    expect([params(), spot(1)?.done]).toEqual([{ In: 10, tripCurve: 'B' }, true]);
    S().undo();
    expect([params(), spot(1)?.done]).toEqual([{ In: 16, tripCurve: 'C' }, undefined]);
  });

  it('confirming changes neither, and what is no rating does nothing', () => {
    const before = S().diagram;
    expect(withUnsureValue(before, 1, 'C1?')).toBe(before);
    S().dispatch((d) => withUnsureValue(d, 1, 'C16'));
    expect([params(), spot(1)?.done]).toEqual([{ In: 16, tripCurve: 'C' }, true]);
  });

  it('half of it changed by hand leaves it open until it is one of the readings, or both are', () => {
    S().updateElement('F3', { params: { ...params(), In: 10 } });
    expect(spot(1)?.done).toBeUndefined();
    S().updateElement('F3', { params: { ...params(), tripCurve: 'B' } });
    expect(spot(1)?.done).toBe(true);
    rated();
    S().updateElement('F3', { params: { In: 20, tripCurve: 'D' } });
    expect(spot(1)?.done).toBe(true);
    rated({ readings: undefined });
    S().updateElement('F3', { params: { ...params(), In: 20 } });
    expect(spot(1)?.done).toBeUndefined();
    S().dispatch((d) => withUnsureValue(d, 1, 'C20'));
    expect(spot(1)?.done).toBe(true);
  });

  it('is about the current alone on a device without trip curves', () => {
    S().changeKind('F3', 'fuse');
    expect(spot(1)).toMatchObject({ prop: 'params.In', readings: [{ value: 16 }, { value: 10 }] });
    expect(spot(1)?.done).toBeUndefined();
    S().dispatch((d) => withUnsureValue(d, 1, 10));
    expect(params()?.In).toBe(10);
    S().changeKind('F3', 'luminaire');
    expect(spot(1)).toBeUndefined();
  });
});

describe('a spot on a wire goes on with the wire that takes its place', () => {
  const feeder = (done?: true): DiagramFile =>
    ({
      version: '1',
      meta: { unsure: [{ n: 1, on: 'c', prop: 'params.size', why: '2.5 or 25', ...(done ? { done } : {}) }] },
      elements: [
        { id: 'F', kind: 'breaker', params: { In: 16 } },
        { id: 'M', kind: 'load' },
        { id: 'N', kind: 'load' },
      ],
      buses: [{ id: 'B', layout: { at: [0, 0], span: 400 } }],
      wires: [
        { id: 'f', ends: ['B', 'F.t1'] },
        { id: 'c', ends: ['F.t2', 'M.t_top'], params: { size: '5G2.5 mm²', length: 12 }, labelParams: ['size'] },
      ],
      layout: { F: { at: [0, 100] }, M: { at: [0, 300] }, N: { at: [160, 300] } },
    }) as unknown as DiagramFile;
  /** The wire the spot is on, which has to have the cable. */
  const wire = () => {
    const s = spot(1);
    const w = S().diagram.wires!.find((x) => x.id === s?.on);
    expect(w?.params?.size).toBe('5G2.5 mm²');
    expect(s?.done).toBeUndefined();
    return w!;
  };
  beforeEach(() => S().setDiagram(feeder()));

  it('load of another kind', () => {
    S().changeKind('M', 'luminaire');
    expect(wire().ends.some((e) => e.startsWith('M.'))).toBe(true);
    S().changeKind('M', 'async-motor');
    expect(wire().ends).toContain('F.t2');
  });

  it('breaker deleted', () => {
    S().setSelection(['F']);
    S().deleteSelection();
    expect(wire().ends).toEqual(expect.arrayContaining(['B', 'M.t_top']));
    S().undo();
    expect(spot(1)?.on).toBe('c');
  });

  it('device put into the cable', () => {
    const plan = planInsertOnWire(libraryById.contactor, [0, 200])!;
    expect(plan).toBeTruthy();
    S().dispatch((d) => applyInsert({ ...d, elements: [...d.elements, { id: 'K', kind: 'contactor' }] }, S().internal, 'K', plan));
    expect(wire().id).not.toBe('c');
  });

  it('joint in the cable', () => {
    S().addJunction([0, 200], 'c');
    expect(wire().id).not.toBe('c');
  });

  it('end pulled to another device', () => {
    expect(S().reconnectWire('c', 1, { end: 'N.t_top' })).toBe(true);
    expect(wire().ends).toContain('N.t_top');
    S().reconnectWire(wire().id, 0, { end: 'B' });
    expect(wire().ends).toContain('B');
  });

  it('is gone with a wire nothing took over', () => {
    S().dispatch((d) => ({ ...d, wires: [d.wires![0], { id: 'x', ends: ['F.t2', 'N.t_top'], params: { size: '3G4 mm²' } }] }));
    expect(spot(1)).toBeUndefined();
    S().undo();
    S().setSelectedWire('c');
    S().deleteSelectedWire();
    expect(spot(1)).toBeUndefined();
  });

  it('a decided one stays decided', () => {
    S().setDiagram(feeder(true));
    S().reconnectWire('c', 1, { end: 'N.t_top' });
    expect(spot(1)).toMatchObject({ done: true });
    expect(spot(1)?.on).not.toBe('c');
  });
});
