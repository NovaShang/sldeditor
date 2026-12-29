/** Automatic breakers and cables, and links between sheets, through every edit
 *  of the store. */
import { beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { elementTarget, setParams, wireTarget } from '../../src/components/param-edit';
import { withAuto, resizeAuto, sizingOf } from '../../src/lib/auto-size';
import { withManual } from '../../src/lib/auto-params';
import type { DiagramFile, ParamValue } from '../../src/model';
import { useEditorStore } from '../../src/store';
import { withKind } from '../../src/store/replace-kind';
import { joinedDecoration } from '../../src/store/series';
import { threeLevels } from '../lib/supply-drawings';

const S = () => useEditorStore.getState();
const el = (id: string) => S().diagram.elements.find((e) => e.id === id)!;
const wire = (id: string) => S().diagram.wires!.find((w) => w.id === id)!;

/** One heater circuit, 3 kW at 12 m, everything automatic. */
const auto = (): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'G', kind: 'grid-source' },
    { id: 'F1', kind: 'breaker', name: 'F1', params: { poles: 1 }, autoParams: ['In', 'tripCurve'] },
    { id: 'H1', kind: 'heater', name: 'Heater', params: { P: 3 } },
    { id: 'F2', kind: 'breaker', name: 'F2', params: { In: 6, poles: 1 } },
    { id: 'H2', kind: 'heater', name: 'Other', params: { P: 9 } },
  ],
  buses: [{ id: 'B', params: { Un: 0.4 }, layout: { at: [100, 100], span: 300 } }],
  wires: [
    { id: 'g', ends: ['G.t_bottom', 'B'] },
    { id: 'a', ends: ['B', 'F1.t1'] },
    { id: 'c', ends: ['F1.t2', 'H1.t1'], params: { length: 12 }, autoParams: ['size'] },
    { id: 'a2', ends: ['B', 'F2.t1'] },
    { id: 'c2', ends: ['F2.t2', 'H2.t1'], params: { size: '3G1.5 mm²', length: 90 } },
  ],
  layout: { G: { at: [0, 0] }, F1: { at: [50, 160] }, H1: { at: [50, 260] }, F2: { at: [150, 160] }, H2: { at: [150, 260] } },
});
const set = (id: string, values: Record<string, ParamValue | undefined>) => {
  const w = S().diagram.wires!.find((x) => x.id === id);
  const target = w ? wireTarget(w, undefined) : elementTarget(el(id), S().internal.library);
  setParams([target], target.fields, values);
};

beforeEach(() => S().setDiagram(resizeAuto(auto())));

describe('what is automatic follows', () => {
  it('starts with the sizes of the tables', () => {
    expect(el('F1').params).toEqual({ poles: 1, In: 16, tripCurve: 'C' });
    expect(wire('c').params).toEqual({ length: 12, size: '3G2.5 mm²' });
    expect(sizingOf(S().diagram, S().internal, 'F1')).toMatchObject({ status: 'sized', breaker: { amps: 16 }, cable: { ampacity: 23 } });
  });
  it('a longer cable gets thicker, in one undo step, and nothing else moves', () => {
    const [before, other] = [S().diagram, [el('F2').params, wire('c2').params]];
    const steps = S().past.length;
    set('c', { length: 60 });
    expect(wire('c').params).toEqual({ length: 60, size: '3G4 mm²' });
    // It was not on the drawing, and is not because it was sized again.
    expect(wire('c').labelParams).toEqual([]);
    expect(el('F1').params!.In).toBe(16);
    expect([el('F2').params, wire('c2').params]).toEqual(other);
    expect(S().past).toHaveLength(steps + 1);
    S().undo();
    expect(S().diagram).toBe(before);
  });
  it('more power: breaker and cable; no power: neither, rather than the old ones', () => {
    set('H1', { P: 6 });
    expect(el('F1').params!.In).toBe(32);
    expect(wire('c').params!.size).toBe('3G6 mm²');
    set('H1', { P: undefined });
    expect(el('F1').params).toEqual({ poles: 1 });
    expect(wire('c').params).toEqual({ length: 12 });
    set('H1', { P: 3 });
    expect(el('F1').params!.In).toBe(16);
  });
  it('needs the poles and the voltage, and takes neither for granted', () => {
    set('F1', { poles: undefined });
    expect(el('F1').params ?? {}).toEqual({});
    expect(sizingOf(S().diagram, S().internal, 'F1')).toEqual({ status: 'missing', missing: ['phases'] });
  });
  it('follows edits of a host the same way', () => {
    S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'H1' ? { ...e, params: { P: 6 } } : e)) }));
    expect(el('F1').params!.In).toBe(32);
    expect(el('F1').autoParams).toEqual(['In', 'tripCurve']);
  });
  it('moving things about changes nothing', () => {
    const { elements, wires } = S().diagram;
    S().setSelection(['F1', 'H1']);
    S().moveElements(new Map([['F1', [10, 0]], ['H1', [10, 0]]]));
    expect(S().diagram.elements).toBe(elements);
    expect(S().diagram.wires!.map((w) => w.params)).toEqual(wires!.map((w) => w.params));
  });
});

describe('what is set by hand stays', () => {
  it('in the panel: the mark goes, and the cable goes with the new breaker', () => {
    set('F1', { In: 32 });
    expect(el('F1')).toMatchObject({ params: { In: 32 }, autoParams: ['tripCurve'] });
    expect(wire('c').params!.size).toBe('3G6 mm²');
    set('H1', { P: 2 });
    expect(el('F1').params!.In).toBe(32);
  });
  it('also when it is the value that is there already', () => {
    set('F1', { In: 16 });
    expect(el('F1').autoParams).toEqual(['tripCurve']);
    set('H1', { P: 6 });
    expect(el('F1').params!.In).toBe(16);
  });
  it('by an assistant that writes the param and knows no marks', () => {
    S().dispatch((d) => ({ ...d, wires: d.wires!.map((w) => (w.id === 'c' ? { ...w, params: { ...w.params, size: '3G10' } } : w)) }));
    expect(wire('c').params!.size).toBe('3G10 mm²');
    expect(wire('c')).not.toHaveProperty('autoParams');
    set('c', { length: 5 });
    expect(wire('c').params!.size).toBe('3G10 mm²');
  });
  it('taking a value off lets it be worked out again', () => {
    set('F1', { In: undefined });
    expect(el('F1')).toMatchObject({ params: { In: 16 }, autoParams: ['In', 'tripCurve'] });
  });
  it('and back to automatic', () => {
    const { internal } = S();
    const by = withManual(S().diagram, 'F1', ['In', 'tripCurve']);
    expect(by.elements[1]).not.toHaveProperty('autoParams');
    const hand = { ...by, elements: by.elements.map((e) => (e.id === 'F1' ? { ...e, params: { ...e.params, In: 63 } } : e)) };
    const back = withAuto(hand, internal, 'F1', ['In']);
    expect(back.elements[1]).toMatchObject({ params: { In: 16 }, autoParams: ['In'] });
    S().dispatch(() => back);
    expect(el('F1')).toMatchObject({ params: { In: 16 }, autoParams: ['In'] });
  });
});

describe('an older drawing', () => {
  it('without marks nothing is ever worked out', () => {
    const d = auto();
    for (const o of [...d.elements, ...d.wires!]) delete o.autoParams;
    S().setDiagram(d);
    expect(resizeAuto(d, compile(d))).toBe(d);
    set('H1', { P: 9 });
    set('c', { length: 100 });
    expect(el('F1').params).toEqual({ poles: 1 });
    expect(wire('c').params).toEqual({ length: 100 });
  });
  it('comes back from its file as it went', () => {
    const d = S().diagram;
    S().setDiagram(JSON.parse(JSON.stringify(d)));
    expect(JSON.stringify(S().diagram)).toBe(JSON.stringify(d));
  });
});

describe('boards on other sheets', () => {
  const open = (d: DiagramFile) => S().setDiagram(d);
  const marked = (): DiagramFile => {
    const d = threeLevels('fedFrom');
    return resizeAuto({
      ...d,
      elements: d.elements.map((e) => (e.id === 'P7' ? { ...e, autoParams: ['In'] } : e)),
      wires: d.wires!.map((w) => (w.id === 'P7.t2>L-P7.t_in' ? { ...w, autoParams: ['size'] } : w)),
    });
  };
  it('their feeder follows a load two sheets further down', () => {
    open(marked());
    // 45 kW: 65 A.
    expect(el('P7').params!.In).toBe(80);
    set('L-K1', { P: 0.06 });
    // 99 kW: 142.9 A.
    expect(el('P7').params!.In).toBe(160);
    expect(wire('P7.t2>L-P7.t_in').params!.size).toBe('4×95+1×50 mm²');
  });
  it('lose their link with the device that is taken out, and get it back with undo', () => {
    open(threeLevels('fedFrom'));
    S().setSelection(['P7', 'L-P7']);
    S().deleteSelection();
    expect(el('Q0')).not.toHaveProperty('fedFrom');
    expect(el('K0').fedFrom).toBe('W3');
    S().undo();
    expect(el('Q0').fedFrom).toBe('P7');
  });
  it('a renamed device keeps the link: it goes by the id', () => {
    open(threeLevels('fedFrom'));
    S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'P7' ? { ...e, name: 'AP5' } : e)) }));
    expect(el('Q0').fedFrom).toBe('P7');
  });
});

describe('copies and other types', () => {
  it('a duplicate stays automatic, and goes its own way from there', () => {
    S().setSelection(['F1', 'H1']);
    S().duplicateSelection();
    const copy = S().diagram.elements.find((e) => e.name === 'F3')!;
    expect(copy).toMatchObject({ params: { In: 16 }, autoParams: ['In', 'tripCurve'] });
    const heater = S().diagram.elements.filter((e) => e.kind === 'heater').at(-1)!;
    set(heater.id, { P: 6 });
    expect(el(copy.id).params!.In).toBe(32);
    expect(el('F1').params!.In).toBe(16);
  });
  it('a pasted board is fed by its copied feeder; else by none, unless it was cut out', () => {
    S().setDiagram(threeLevels('fedFrom'));
    const paste = (ids: string[]) => {
      const had = new Set(S().diagram.elements.map((e) => e.id));
      S().setSelection(ids);
      S().copySelection();
      S().pasteClipboard();
      return S().diagram.elements.filter((e) => !had.has(e.id));
    };
    const both = paste(['P7', 'Q0']);
    expect(both.find((e) => e.fedFrom)!.fedFrom).toBe(both.find((e) => !e.fedFrom)!.id);
    expect(paste(['Q0'])[0]).not.toHaveProperty('fedFrom');
    S().setDiagram(threeLevels('fedFrom'));
    S().setSelection(['Q0']);
    S().copySelection();
    S().deleteSelection();
    S().pasteClipboard();
    expect(S().diagram.elements.filter((e) => e.fedFrom === 'P7')).toHaveLength(1);
  });
  it('and by none in a drawing where that id is something else', () => {
    S().setDiagram(threeLevels('fedFrom'));
    S().setSelection(['Q0']);
    S().copySelection();
    S().setDiagram({ version: '1', elements: [{ id: 'P7', kind: 'async-motor', name: 'P7' }], layout: { P7: { at: [0, 0] } } });
    S().pasteClipboard();
    const pasted = S().diagram.elements.find((e) => e.kind === 'breaker')!;
    expect(pasted).not.toHaveProperty('fedFrom');
  });
  it('another type keeps the marks it has a param for', () => {
    const fuse = withKind(S().diagram, S().internal, 'F1', 'fuse')!.diagram;
    expect(fuse.elements.find((e) => e.id === 'F1')!.autoParams).toEqual(['In']);
    S().setDiagram(threeLevels('fedFrom'));
    expect(withKind(S().diagram, S().internal, 'Q0', 'disconnector')!.diagram.elements.find((e) => e.id === 'Q0')!.fedFrom).toBe('P7');
  });
  it('a device put into the cable leaves both halves automatic', () => {
    S().dispatch((d) => ({
      ...d,
      elements: [...d.elements, { id: 'X', kind: 'rcd' }],
      wires: [
        ...d.wires!.filter((w) => w.id !== 'c'),
        { ...wire('c'), id: 'c-1', ends: ['F1.t2', 'X.t1'] as ['F1.t2', 'X.t1'] },
        { ...wire('c'), id: 'c-2', ends: ['X.t2', 'H1.t1'] as ['X.t2', 'H1.t1'] },
      ],
      layout: { ...d.layout, X: { at: [50, 210] } },
    }));
    set('c-2', { length: 60 });
    set('c-1', { length: 60 });
    expect([wire('c-1').params!.size, wire('c-2').params!.size]).toEqual(['3G4 mm²', '3G4 mm²']);
  });
});

describe('only the circuits an edit changed', () => {
  /** H1 with values that nothing gives any more. */
  const stale = (): DiagramFile => {
    const d = auto();
    d.elements[1] = { ...d.elements[1], params: { poles: 1, In: 20, tripCurve: 'C' } };
    d.elements[2] = { ...d.elements[2], params: {} };
    d.elements[3] = { ...d.elements[3], params: { poles: 1 }, autoParams: ['In'] };
    d.wires![2] = { ...d.wires![2], params: { length: 12, size: '3G4 mm²' } };
    return d;
  };
  it('an edit elsewhere empties nothing', () => {
    S().setDiagram(stale());
    set('H2', { P: 3 });
    expect(el('F2').params!.In).toBe(16);
    expect(el('F1').params).toEqual({ poles: 1, In: 20, tripCurve: 'C' });
    expect(wire('c').params!.size).toBe('3G4 mm²');
    // Its own does.
    set('c', { length: 14 });
    expect(el('F1').params).toEqual({ poles: 1 });
  });
  it('a name or a note works nothing out', () => {
    S().setDiagram(stale());
    const [f1, f2] = [el('F1').params, el('F2').params];
    S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => ({ ...e, name: `${e.id} x`, note: 'y' })) }));
    expect(el('F1').name).toBe('F1 x');
    expect([el('F1').params, el('F2').params]).toEqual([f1, f2]);
  });
  it('the name of an arrow does: it joins boards', () => {
    const d = threeLevels('arrows');
    S().setDiagram(resizeAuto({ ...d, elements: d.elements.map((e) => (e.id === 'P7' ? { ...e, autoParams: ['In'] } : e)) }));
    expect(el('P7').params!.In).toBe(80);
    // The kitchen, 10 of the 45 kW, comes off.
    S().dispatch((x) => ({ ...x, elements: x.elements.map((e) => (e.id === 'AP9-in' ? { ...e, name: 'AP10' } : e)) }));
    expect(el('P7').params!.In).toBe(63);
  });
  it('after undo and after another file is opened as well', () => {
    set('H1', { P: 6 });
    S().undo();
    set('H1', { P: 9 });
    expect(el('F1').params!.In).toBe(40);
    S().setDiagram(resizeAuto(auto()));
    set('H1', { P: 6 });
    expect(el('F1').params!.In).toBe(32);
  });
});

describe('several motors on one breaker', () => {
  it('are sized each by its own rule', () => {
    const d: DiagramFile = {
      version: '1',
      elements: [
        { id: 'G', kind: 'grid-source' },
        { id: 'F', kind: 'breaker', params: { poles: 3 }, autoParams: ['In', 'tripCurve'] },
        ...[0, 1, 2, 3].map((i) => ({ id: `M${i}`, kind: 'async-motor', params: { P: 15 } })),
      ],
      buses: [{ id: 'B', params: { Un: 0.4 }, layout: { at: [100, 100], span: 300 } }],
      junctions: [{ id: 'J', layout: { at: [100, 200] } }],
      wires: [
        { id: 'g', ends: ['G.t_bottom', 'B'] },
        { id: 'f', ends: ['B', 'F.t1'] },
        { id: 'j', ends: ['F.t2', 'J'] },
        ...[0, 1, 2, 3].map((i) => ({ id: `m${i}`, ends: ['J', `M${i}.t1`] as ['J', `M${number}.t1`] })),
      ],
    };
    expect(sizingOf(d, compile(d), 'F')).toMatchObject({ designAmps: expect.closeTo(120.3, 1), breaker: { amps: 125, curve: 'C' } });
    const more = { ...d, elements: d.elements.map((e) => (e.kind === 'async-motor' ? { ...e, params: { P: 18.5 } } : e)) };
    expect(resizeAuto(more).elements[1].params).toEqual({ poles: 3, In: 160 });
  });
});

describe('a feeder that gets another id', () => {
  const swap = (more: object = {}, wires = true) =>
    S().dispatch((d) => ({
      ...d,
      elements: d.elements.map((e) => (e.id === 'P7' ? { ...e, id: 'P7x', ...more } : e)),
      wires: d.wires!.map((w) => (wires ? { ...w, ends: w.ends.map((x) => x.replace(/^P7\./, 'P7x.')) as typeof w.ends } : w)),
    }));
  beforeEach(() => S().setDiagram(threeLevels('fedFrom')));
  it('keeps its boards, in the same step', () => {
    const steps = S().past.length;
    swap({ name: 'AP5' });
    expect(el('Q0').fedFrom).toBe('P7x');
    expect(S().past).toHaveLength(steps + 1);
    S().undo();
    expect(el('Q0').fedFrom).toBe('P7');
  });
  it('one of another kind, or wired otherwise, is another device', () => {
    swap({ kind: 'fuse' });
    expect(el('Q0')).not.toHaveProperty('fedFrom');
    S().undo();
    swap({}, false);
    expect(el('Q0')).not.toHaveProperty('fedFrom');
  });
});

it('a damaged list of automatic params stops nothing', () => {
  for (const bad of [true, 'size', 5, {}]) {
    const autoParams = bad as unknown as string[];
    const w = { ...wire('c'), autoParams };
    expect(joinedDecoration(w, { ...w, id: 'c9' }, true)).not.toHaveProperty('autoParams');
    const d = auto();
    S().setDiagram({ ...d, elements: d.elements.map((e) => ({ ...e, autoParams })), wires: d.wires!.map((x) => ({ ...x, autoParams })) });
    set('H1', { P: 6 });
    S().setSelection(['F1']);
    S().deleteSelection();
    expect(S().diagram.elements.some((e) => e.id === 'F1')).toBe(false);
  }
});
