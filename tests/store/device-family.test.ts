/** One device in several places: renamed as one, its free contact taken with
 *  its own numbers, and a wire pulled into the open that ends in a contact. */

import { beforeEach, describe, expect, it } from 'vitest';
import { placePart, usualChoices, withPart, type Pull } from '../../src/canvas/pull-part';
import { compile } from '../../src/compiler';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { deviceOf } from '../../src/lib/operators';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

const S = useEditorStore.getState;
const names = () => Object.fromEntries(S().diagram.elements.map((e) => [e.id, e.name]));
const K1 = ['K1', 'K1m', 'K1h', 'K1i', 'K1s'];

describe('renaming', () => {
  beforeEach(() => S().setDiagram(reversingStarter()));

  it.each(['K1', 'K1h', 'K1m'])('from %s renames the coil and all contacts, on both sheets, in one step', (from) => {
    const past = S().past.length;
    S().updateElement(from, { name: '-KM7' });
    for (const id of K1) expect(names()[id]).toBe('-KM7');
    expect(names().K2h).toBe('-K2');
    expect(S().past.length).toBe(past + 1);
    S().undo();
    for (const id of K1) expect(names()[id]).toBe('-K1');
  });
  it('keeps what stands below the tag', () => {
    S().updateElement('K1m', { name: '-K1\n9 A' });
    expect(names().K1).toBe('-K1');
    S().updateElement('K1', { name: '-KM7\nforward' });
    expect(names()).toMatchObject({ K1: '-KM7\nforward', K1m: '-KM7\n9 A', K1h: '-KM7' });
  });
  it('to a name another device has does not mix the two', () => {
    S().updateElement('K1', { name: '-K2' });
    expect(names().K1h).toBe('-K1');
    expect(deviceOf(S().internal, 'K2')!.clash).not.toBeNull();
    // Naming one of the two apart touches no other.
    S().updateElement('K1', { name: '-K1' });
    expect(names()).toMatchObject({ K1: '-K1', K2: '-K2', K2h: '-K2' });
  });
  it('a contact to another device puts just that contact there', () => {
    S().updateElement('K1s', { name: '-K2' });
    expect(names()).toMatchObject({ K1: '-K1', K1h: '-K1', K1s: '-K2' });
    expect(S().diagram.elements.find((e) => e.id === 'K1s')!.pinLabels).toEqual({ t1: '43', t2: '44' });
  });
  it('on a single-line diagram renames one symbol', () => {
    S().setDiagram({ ...reversingStarter(), meta: {} });
    S().updateElement('K1', { name: '-KM7' });
    expect(names().K1h).toBe('-K1');
  });
});

describe('the free contact', () => {
  it('goes down with its name and numbers, once', () => {
    S().setDiagram(reversingStarter());
    const [free] = deviceOf(S().internal, 'K1')!.free;
    S().armContact('K1', free.kind, free.pins!);
    S().addElement(free.kind, [2100, 300]);
    const made = S().diagram.elements.at(-1)!;
    S().stampPlaced(made.id);
    expect(S().diagram.elements.at(-1)).toMatchObject({ name: '-K1', pinLabels: { t1: '43', t2: '44' } });
    expect(S().activeTool).not.toBe('place');
    expect(deviceOf(S().internal, 'K1')!.free).toEqual([]);
  });
});

describe('a wire pulled into the open', () => {
  /** L, stop, start, coil, N, as in the picture. */
  const start = (): DiagramFile => ({
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [
      { id: 'S1', kind: 'push-button-break', name: '-S1' },
      { id: 'S2', kind: 'push-button', name: '-S2' },
      { id: 'K1', kind: 'relay-coil', name: '-K1' },
    ],
    buses: [
      { id: 'L', name: 'L', layout: { at: [300, 0], span: 600 } },
      { id: 'N', name: 'N', layout: { at: [300, 400], span: 600 } },
    ],
    layout: { S1: { at: [100, 60] }, S2: { at: [100, 180] }, K1: { at: [100, 320] } },
    wires: [
      { id: 'a', ends: ['L', 'S1.t1'] },
      { id: 'b', ends: ['S1.t2', 'S2.t1'] },
      { id: 'c', ends: ['S2.t2', 'K1.t1'] },
      { id: 'd', ends: ['K1.t2', 'N'] },
    ],
  });
  const pull = (from: Pull['from'], fromWorld: [number, number], at: [number, number]): Pull => ({ from, fromWorld, at, screen: [0, 0] });
  const nodeOf = (ref: string) => S().internal.terminalToNode.get(ref as never);

  beforeEach(() => S().setDiagram(start()));

  it.each([
    ['above the button', pull({ onWire: 'b', at: [100, 110] }, [100, 110], [200, 110]), 'S2.t1', 'S2.t2'],
    ['from the button itself', pull({ end: 'S2.t1' }, [100, 140], [200, 140]), 'S2.t1', 'S2.t2'],
    ['from below it', pull({ end: 'S2.t2' }, [100, 200], [200, 240]), 'S2.t1', 'S2.t2'],
    ['to the left', pull({ end: 'S2.t2' }, [100, 200], [80, 240]), 'S2.t1', 'S2.t2'],
  ])('%s: the self-holding contact comes first and is wired at both ends, in one step', (_, p, top, bottom) => {
    const [first] = usualChoices(S().internal, S().diagram, p.from);
    expect(first.hold).toMatchObject({ button: 'S2' });
    const past = S().past.length;
    placePart(p, first);
    const made = S().diagram.elements.at(-1)!;
    expect(made).toMatchObject({ kind: 'make-contact', name: '-K1' });
    expect(nodeOf(`${made.id}.t1`)).toBe(nodeOf(top));
    expect(nodeOf(`${made.id}.t2`)).toBe(nodeOf(bottom));
    expect(nodeOf(top)).not.toBe(nodeOf(bottom));
    expect(deviceOf(S().internal, 'K1')!.contacts[0].use).toBe('hold');
    // Beside the button, not on it.
    expect(Math.abs(S().diagram.layout![made.id].at[0] - 100)).toBeGreaterThanOrEqual(60);
    expect(S().past.length).toBe(past + 1);
    S().undo();
    expect(S().diagram.elements).toHaveLength(3);
    expect(S().diagram.wires).toHaveLength(4);
  });
  it('no such contact where the button starts nothing that could hold', () => {
    const d = start();
    d.elements[2] = { id: 'K1', kind: 'indicator-light', name: '-H1' };
    S().setDiagram(d);
    expect(usualChoices(S().internal, S().diagram, { end: 'S2.t2' }).some((c) => c.hold)).toBe(false);
  });
  it('any other part gets the wire on the pin that faces it', () => {
    const lamp = { id: 'indicator-light', kind: 'indicator-light' };
    const d = S().diagram;
    const wired = (p: Pull) => {
      const r = withPart(d, S().internal, p, lamp)!;
      const m = compile(r.diagram);
      return ['t1', 't2'].filter((t) => m.terminalToNode.has(`${r.id}.${t}` as never));
    };
    expect(wired(pull({ end: 'L' }, [300, 0], [300, 100]))).toEqual(['t1']);
    expect(wired(pull({ end: 'N' }, [300, 400], [300, 300]))).toEqual(['t2']);
    expect(wired(pull({ end: 'S2.t2' }, [100, 200], [260, 220]))).toEqual(['t1']);
  });
});
