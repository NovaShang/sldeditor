/** Cables and ratings through the edits that copy, cut, close and replace. */
import { beforeEach, describe, expect, it } from 'vitest';
import { dropElementInLine, planInsertOnWire } from '../../src/canvas/insert-on-wire';
import { paramLines } from '../../src/index';
import { LIBRARY } from '../../src/compiler';
import { isParamPrinted } from '../../src/lib/param-labels';
import { convertPower, sameQuantity } from '../../src/lib/power-units';
import type { DiagramFile, Wire } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const el = (id: string) => S().diagram.elements.find((e) => e.id === id)!;
const wire = (...ends: string[]) => S().diagram.wires?.find((w) => ends.every((e) => w.ends.includes(e as never)));
const lines = (id: string) => paramLines(LIBRARY.get(el(id).kind)!.params ?? [], el(id));
const A = { cable: 'YJV', size: '4x95 mm²' };
const B = { cable: 'YJV', size: '4x70 mm²' };

const chain = (a: Partial<Wire>, b: Partial<Wire>, c: Partial<Wire> = {}): DiagramFile => ({
  version: '1',
  elements: [{ id: 'G', kind: 'grid-source' }, { id: 'X', kind: 'breaker' }, { id: 'Y', kind: 'fuse' }, { id: 'L', kind: 'load' }],
  layout: { G: { at: [0, 0] }, X: { at: [0, 100] }, Y: { at: [0, 200] }, L: { at: [0, 300] } },
  wires: [
    { id: 'a', ends: ['G.t_bottom', 'X.t1'], ...a },
    { id: 'b', ends: ['X.t2', 'Y.t1'], ...b },
    { id: 'c', ends: ['Y.t2', 'L.t_top'], ...c },
  ],
}) as DiagramFile;
const all = Object.keys(A);
const drop = (...ids: string[]) => {
  S().setSelection(ids);
  S().deleteSelection();
};

beforeEach(() => S().setDiagram(chain({}, {})));

describe('closing a wire', () => {
  it('keeps the one cable both halves are', () => {
    S().setDiagram(chain({ params: A, labelParams: all }, { params: A, labelParams: all, color: 'red' }));
    drop('X');
    expect(wire('G.t_bottom', 'Y.t1')).toMatchObject({ params: A, labelParams: all, color: 'red' });
    expect(S().diagram.junctions).toBeUndefined();
  });

  it.each([0, 1])('takes the cable of the half that says one (%i)', (k) => {
    const said = { params: A, labelParams: all };
    S().setDiagram(k ? chain({ label: 'W1' }, said) : chain(said, { label: 'W1' }));
    drop('X');
    expect(wire('G.t_bottom', 'Y.t1')).toMatchObject({ ...said, label: 'W1' });
  });

  it('puts two halves together that each say a part', () => {
    S().setDiagram(chain({ params: { cable: 'YJV' }, labelParams: ['cable'] }, { params: { size: '4x95 mm²' }, labelParams: ['size'] }));
    drop('X');
    expect(wire('G.t_bottom', 'Y.t1')).toMatchObject({ params: A, labelParams: all });
  });

  it('joins two different cables at a joint where the device was, one undo', () => {
    const d = chain({ params: A, labelParams: all }, { params: B, labelParams: all });
    S().setDiagram(d);
    drop('X');
    const [j] = S().diagram.junctions!;
    expect(S().diagram.junctions).toHaveLength(1);
    expect(S().internal.junctions.get(j.id)!.world[0]).toBe(0);
    expect(Math.abs(S().internal.junctions.get(j.id)!.world[1] - 100)).toBeLessThan(25);
    expect(wire('G.t_bottom', j.id)).toMatchObject({ params: A });
    expect(wire(j.id, 'Y.t1')).toMatchObject({ params: B });
    // Fed as before.
    expect(S().internal.terminalToNode.get('G.t_bottom' as never)).toBe(S().internal.terminalToNode.get('Y.t1' as never));
    expect(S().past).toHaveLength(1);
    S().undo();
    expect(S().diagram).toEqual(d);
  });

  it('the same for cables written as text on a single-line diagram', () => {
    S().setDiagram(chain({ label: '4x95' }, { label: '4x70' }));
    drop('X');
    expect(S().diagram.wires!.map((w) => w.label)).toEqual(expect.arrayContaining(['4x95', '4x70']));
    expect(S().diagram.junctions).toHaveLength(1);
  });

  it('three cables through two devices: two joints', () => {
    S().setDiagram(chain({ params: A }, { params: B }, { params: A }));
    drop('X', 'Y');
    expect(S().diagram.junctions).toHaveLength(2);
    expect(S().diagram.wires!.map((w) => w.params?.size)).toEqual(expect.arrayContaining(['4x95 mm²', '4x70 mm²', '4x95 mm²']));
    expect(S().internal.terminalToNode.get('G.t_bottom' as never)).toBe(S().internal.terminalToNode.get('L.t_top' as never));
  });

  it('leaves no joint behind when one side goes as well', () => {
    S().setDiagram(chain({ params: A }, { params: B }));
    drop('X', 'G');
    expect(S().diagram.junctions).toBeUndefined();
    expect(S().diagram.wires).toHaveLength(1);
  });

  it('keeps a route drawn by hand on both sides of the joint', () => {
    const d = chain({ params: A, path: [[0, 20], [0, 40], [30, 40], [30, 60], [0, 60], [0, 80]] }, { params: B });
    S().setDiagram(d);
    drop('X');
    const j = S().diagram.junctions![0].id;
    expect(wire('G.t_bottom', j)!.path!.some(([x]) => x === 30)).toBe(true);
    expect(wire(j, 'Y.t1')!.path).toBeUndefined();
  });
});

it('a device dropped on a wire leaves its cable on both halves, and taken out again on one', () => {
  S().setDiagram({
    version: '1',
    elements: [{ id: 'G', kind: 'grid-source' }, { id: 'L', kind: 'load' }],
    layout: { G: { at: [0, 0] }, L: { at: [0, 300] } },
    wires: [{ id: 'a', ends: ['G.t_bottom', 'L.t_top'], params: A, labelParams: all }],
  } as DiagramFile);
  const id = dropElementInLine('breaker', planInsertOnWire(LIBRARY.get('breaker')!, [0, 150])!);
  expect(S().diagram.wires).toHaveLength(2);
  for (const w of S().diagram.wires!) expect(w).toMatchObject({ params: A, labelParams: all });
  drop(id);
  expect(S().diagram.wires).toHaveLength(1);
  expect(S().diagram.wires![0]).toMatchObject({ params: A, labelParams: all });
});

describe('copies', () => {
  const doc = {
    version: '1',
    elements: [{ id: 'T', kind: 'transformer-2w', params: { uk: 6 } }, { id: 'X', kind: 'breaker' }],
    buses: [{ id: 'B1', params: { Un: 10, In: 630 }, showName: true, layout: { at: [0, 0], span: 300 } }],
    layout: { X: { at: [0, 100] }, T: { at: [0, 220] } },
    wires: [
      { id: 'a', ends: ['B1', 'X.t1'], params: A, labelParams: all },
      { id: 'b', ends: ['X.t2', 'T.t_hv'], params: A, labelParams: all },
      { id: 'c', ends: ['X.t2', 'B1'], params: B },
    ],
  } as unknown as DiagramFile;
  const pins = LIBRARY.get('transformer-2w')!.terminals.map((t) => t.id);
  beforeEach(() => {
    const d = structuredClone(doc);
    d.wires![1].ends[1] = `T.${pins[0]}`;
    d.wires!.pop();
    S().setDiagram(d);
  });

  it.each(['paste', 'pasteAt', 'duplicate'])('%s carries cables and shows no value the original does not', (how) => {
    S().setSelection(how === 'duplicate' ? ['X', 'T'] : ['X', 'T', 'B1']);
    if (how === 'duplicate') S().duplicateSelection();
    else {
      S().copySelection();
      S().pasteClipboard(how === 'pasteAt' ? { at: [600, 300] } : undefined);
    }
    const made = new Set(S().selection);
    const t = S().diagram.elements.find((e) => made.has(e.id) && e.kind === 'transformer-2w')!;
    expect(t.params).toEqual({ uk: 6 });
    expect(lines(t.id)).toEqual([]);
    const wires = S().diagram.wires!.filter((w) => w.ends.some((e) => made.has(e.split('.')[0])));
    expect(wires).toHaveLength(2);
    for (const w of wires) expect(w).toMatchObject({ params: A, labelParams: all });
    if (how !== 'duplicate') {
      const b = S().diagram.buses!.find((x) => made.has(x.id))!;
      expect(paramLines(LIBRARY.get('busbar')!.params!, b)).toEqual(['10kV']);
    }
    expect(S().past).toHaveLength(1);
  });
});

describe('another type', () => {
  const to = (kind: string, params: Record<string, unknown>, next: string, labelParams?: string[]) => {
    S().setDiagram({ version: '1', elements: [{ id: 'X', kind, params, labelParams }], layout: { X: { at: [0, 0] } } } as DiagramFile);
    return S().changeKind('X', next);
  };

  it('converts what the new type stores in another unit', () => {
    to('load', { P: 0.015 }, 'async-motor');
    expect(el('X').params).toEqual({ P: 15 });
    to('async-motor', { P: 15 }, 'load');
    expect(el('X').params).toEqual({ P: 0.015 });
    to('transformer-2w', { S: 0.63 }, 'ups');
    expect(el('X').params).toEqual({ S: 630 });
    to('busduct', { Un: 400 }, 'grid-source');
    expect(el('X').params).toEqual({ Un: 0.4 });
    expect(lines('X')).toEqual(['0.4kV']);
    to('load', { P: '15 kW' }, 'async-motor');
    expect(el('X').params).toEqual({ P: 15 });
  });

  it('reads a voltage given as text only when it names its unit', () => {
    to('supply-3ph', { Un: '400V' }, 'grid-source');
    expect(el('X').params).toEqual({ Un: 0.4 });
    for (const Un of ['400', '230/400V']) {
      expect(to('supply-3ph', { Un }, 'grid-source').dropped).toEqual(['Un']);
      expect(el('X').params).toBeUndefined();
    }
    to('grid-source', { Un: 10 }, 'supply-3ph', ['Un']);
    expect(el('X').params).toEqual({ Un: '10kV' });
  });

  it('does not take a rating of the same name for one of the same meaning', () => {
    expect(to('ct', { ratio: '400/5A' }, 'transformer-2w').dropped).toEqual(['ratio']);
    expect(to('arrester', { Uc: 385 }, 'relay-coil').dropped).toEqual(['Uc']);
    expect(to('pt', { ratio: '10/0.1kV' }, 'transformer-2w', ['ratio']).dropped).toEqual([]);
  });

  it('no value nobody saw appears on the drawing', () => {
    // Listed there as well: still in the file, still not printed.
    to('generator', { S: 500 }, 'genset');
    expect(el('X')).toMatchObject({ params: { S: 500 }, labelParams: [] });
    expect(lines('X')).toEqual([]);
    // Always printed there: it goes, and that is said.
    expect(to('generator', { S: 500 }, 'transformer-2w').dropped).toEqual(['S']);
    expect(to('load', { In: 16 }, 'breaker').dropped).toEqual(['In']);
  });

  it('every pair of types that share a rating: the same quantity, or dropped and said', () => {
    const kinds = [...LIBRARY.values()].filter((k) => k.id !== 'busbar' && k.params?.length);
    const wrong: string[] = [];
    let pairs = 0;
    for (const from of kinds) {
      for (const next of kinds) {
        if (from === next) continue;
        for (const was of from.params!) {
          const is = next.params!.find((p) => p.name === was.name);
          if (!is) continue;
          pairs++;
          const v = was.type === 'number' ? 12.5 : (was.options?.[0] ?? (was.name === 'Un' ? '400V' : 'x1'));
          for (const printed of [true, false]) {
            const listed = was.showOnCanvas === 'listed';
            if (!printed && !listed) continue;
            const { dropped } = to(from.id, { [was.name]: v }, next.id, printed && listed ? [was.name] : undefined);
            const e = el('X');
            const got = e.params?.[was.name];
            const name = `${from.id} > ${next.id} ${was.name} ${printed}: ${v}${was.unit ?? ''} > ${got}${is.unit ?? ''}`;
            const gone = got === undefined;
            // Contacts swap within their family without a report.
            if (gone !== dropped.includes(was.name)) wrong.push(`${name} unreported`);
            if (!printed && !gone && isParamPrinted(is, e)) wrong.push(`${name} appears`);
            if (printed && was.showOnCanvas && !gone && is.showOnCanvas === 'listed' && !isParamPrinted(is, e)) wrong.push(`${name} vanishes`);
            if (gone || was.type !== is.type) continue;
            if (!sameQuantity(was.unit, is.unit)) wrong.push(`${name} another quantity`);
            else if (typeof v === 'number' && convertPower(got as number, is.unit ?? '', was.unit ?? '') !== v) wrong.push(`${name} bare number`);
            else if (was.unit === is.unit && got !== v) wrong.push(`${name} changed`);
          }
        }
      }
    }
    expect(pairs).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  });
});

it('undo leaves nothing selected that is gone, redo neither', () => {
  S().setSelection(['X', 'Y']);
  S().duplicateSelection();
  S().undo();
  expect(S().selection).toEqual([]);
  S().setSelection(['X', 'Y']);
  S().deleteSelection();
  S().undo();
  S().setSelection(['X', 'L']);
  S().redo();
  expect(S().selection).toEqual(['L']);
});
