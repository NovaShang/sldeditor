/** What a move may join, and what it leaves apart for the check to name. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
});

import { dropMoved } from '../../src/canvas/join-feedback';
import { junctionLanding, junctionOnWire } from '../../src/canvas/wire-drag';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health/check';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';
import { Nets, potentialsOf } from '../../src/store/known-nets';

const S = () => useEditorStore.getState();
const net = (e: string) => S().internal.terminalToNode.get(e);
const joined = (a: string, b: string) => net(a) !== undefined && net(a) === net(b);
const looks = () => checkHealth(S().diagram, S().internal).issues.filter((i) => i.code === 'looks-joined');
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
const doc = (type: 'circuit' | 'sld', d: object) => ({ version: '1', meta: type === 'circuit' ? { diagramType: 'circuit' } : {}, elements: [], ...d }) as unknown as DiagramFile;

/** Whether two rails with these names, or colours, may become one. */
const may = (a: object, b: object, type: 'circuit' | 'sld' = 'circuit') => {
  const d = doc(type, { buses: [{ id: 'A', layout: { at: [0, 0], span: 100 }, ...a }, { id: 'B', layout: { at: [0, 100], span: 100 }, ...b }] });
  const nets = new Nets(compile(d), d);
  expect(nets.agree('B', 'A')).toBe(nets.agree('A', 'B'));
  return nets.agree('A', 'B');
};

describe('names', () => {
  it.each([
    ['L1', 'L2'], ['L2', 'L3'], ['1L1', 'L2'], ['1L1', '2L3'], ['L1', 'N'], ['L', 'N'], ['L', 'PE'], ['L3', 'PEN'], ['L1', 'Earth'], ['L2', 'Neutral'],
    ['+', '-'], ['L+', 'L-'], ['+24V', '0V'], ['24V+', '24V-'], ['L+', 'M'], ['+24V', '-24V'], ['24V', '110V'], ['24V DC', '48 V DC'], ['+24V', '+110V'], ['24V', '0V'], ['110VDC', '220VDC'], ['24V', '230V'], ['N', 'PE'], ['Neutral', 'Earth'], ['L1', '+24V'], ['L2', '24V DC'], ['L3', '0V'], ['L1', 'L-'],
  ])('%s and %s stay apart', (a, b) => expect(may({ name: a }, { name: b })).toBe(false));
  it.each([
    ['L', 'L1'], ['1L1', 'L1'], ['1L1', '2L1'], ['24V', '+24V'], ['24V', '24V DC'], ['+24V', '24V DC'], ['24 VDC', '24V'], ['N', 'Neutral'], ['N', 'N1'], ['PE', 'Earth'], ['PE', 'PEN'], ['N', 'PEN'], 
    ['230V', '400V'], ['L1', '230V'], ['L1', '3x2.5'], ['Main feeder', 'L2'], ['Main feeder', 'Spare'], ['-Q1', '-K2'], ['L1/L2/L3', 'L1'], ['L1 pump', 'L2 pump'], ['N line A', 'L1'], ['MCC 1', 'MCC 2'], ['0V', 'PE'], ['L', '+24V'], ['L', '24V DC'], ['L1', '24V'],
  ])('%s and %s join', (a, b) => expect(may({ name: a }, { name: b })).toBe(true));
  it('one that names two potentials names none', () => {
    for (const s of ['L1/N', 'L1 L2 L3', '24V/0V', '+/-', 'L1-L3', '']) expect(potentialsOf(s)).toEqual([]);
  });
  it('the name of a busbar on a single-line diagram is a name', () => {
    for (const [a, b] of [['L1', 'L2'], ['L1', 'N'], ['24V', '110V']]) expect(may({ name: a }, { name: b }, 'sld')).toBe(true);
  });
  it('what is one net already may take more of what it is', () => {
    const d = doc('circuit', { buses: ['L1', 'L2', 'L1'].map((name, i) => ({ id: `B${i}`, name, layout: { at: [0, i * 50], span: 100 } })), wires: [{ id: 'w', ends: ['B0', 'B1'] }] });
    expect(new Nets(compile(d), d).agree('B0', 'B2')).toBe(true);
  });
});

describe('colours', () => {
  it.each([['blue', 'brown'], ['blue', 'gray'], ['green-yellow', 'blue'], ['green-yellow', 'brown'], ['green-yellow', 'red']])('%s and %s stay apart on circuit diagrams only', (a, b) => {
    expect(may({ color: a }, { color: b })).toBe(false);
    expect(may({ color: a }, { color: b }, 'sld')).toBe(true);
  });
  it.each([['brown', 'gray'], ['red', 'blue'], ['red', 'amber'], ['blue', undefined], ['green-yellow', undefined]])('%s and %s join', (a, b) => expect(may({ color: a }, { color: b })).toBe(true));
});

const drop = (id: string, dx: number, dy: number) => dropMoved(new Map([[id, [dx, dy]]]));
/** The earth symbol, its pin 5 units short of a rail. */
const earthing = (type: 'circuit' | 'sld', name: string) => {
  S().setDiagram(doc(type, { elements: [{ id: 'E', kind: 'earth' }], layout: { E: { at: [0, 200] } }, buses: [{ id: 'B', name, layout: { at: [0, 100], span: 200 } }] }));
  drop('E', 0, -80);
};

describe('an earth symbol', () => {
  it.each([['circuit', 'N'], ['circuit', 'N1'], ['circuit', 'PE'], ['sld', 'N'], ['sld', 'N1'], ['sld', 'L1']] as const)('%s: joins a bar named %s', (type, name) => {
    earthing(type, name);
    expect(joined('E.t1', 'B')).toBe(true);
  });
  it('on a phase of a circuit is put exactly there, named, and joined on request', () => {
    earthing('circuit', 'L1');
    expect(joined('E.t1', 'B')).toBe(false);
    expect(S().internal.terminals.get('E.t1')!.world).toEqual([0, 100]);
    expect(S().past).toHaveLength(1);
    expect(looks()).toMatchObject([{ severity: 'warning', data: { from: 'E.t1', joins: 'B' } }]);
    S().addWire('E.t1', 'B');
    expect(joined('E.t1', 'B')).toBe(true);
    expect(looks()).toEqual([]);
  });
  it('on a pin of the supply, both without a wire', () => {
    S().setDiagram(doc('circuit', { elements: [{ id: 'E', kind: 'earth' }, { id: 'G', kind: 'supply-3ph' }], layout: { E: { at: [0, 200] }, G: { at: [0, 0] } } }));
    const pin = [...S().internal.terminals.values()].find((t) => t.ref.startsWith('G.') && /l1/i.test(t.ref))!;
    drop('E', pin.world[0], pin.world[1] + 15 - 200);
    expect(S().diagram.wires ?? []).toEqual([]);
    expect(looks()).toHaveLength(1);
  });
});

describe('a junction and a wire of another colour', () => {
  // M in the middle of a blue wire, L the loose end of another; h is brown.
  const base = (type: 'circuit' | 'sld' = 'circuit') =>
    doc(type, {
      junctions: [j('W', 0, 100), j('E', 200, 100), j('A', 40, 300), j('M', 103, 203), j('C', 160, 300), j('F', 60, 0), j('L', 63, 33)],
      wires: [
        { id: 'h', ends: ['W', 'E'], color: 'brown' },
        { id: 'a', ends: ['A', 'M'], color: 'blue' },
        { id: 'c', ends: ['M', 'C'], color: 'blue' },
        { id: 'f', ends: ['F', 'L'], color: 'blue' },
      ],
    });
  beforeEach(() => S().setDiagram(base()));

  it('the middle of a wire is put on it, not joined, and named', () => {
    const on = junctionOnWire('M', [103, 104])!;
    expect(on).toMatchObject({ onWire: 'h', refused: true });
    expect(on.at[1]).toBe(100);
    drop('M', on.at[0] - 103, -103);
    expect(joined('M', 'W')).toBe(false);
    expect(S().internal.junctions.get('M')!.world).toEqual(on.at);
    const says = looks().find((i) => i.targets.includes('M'))!;
    expect(says.wire!.id).toBe('h');
    S().putJunctionOnWire('M', says.wire!.id, says.wire!.at);
    expect(joined('M', 'W')).toBe(true);
  });
  it('single-line: it joins', () => {
    S().setDiagram(base('sld'));
    expect(junctionOnWire('M', [103, 104])).toMatchObject({ refused: false });
  });
  it('a loose end is drawn there and joins, with the arrow keys it does not', () => {
    expect(junctionOnWire('L', [60, 104])).toMatchObject({ onWire: 'h', refused: false });
    drop('L', -3, 67);
    expect(joined('L', 'W')).toBe(true);
    S().setDiagram(base());
    S().setSelection(['L']);
    S().nudgeSelection(-3, 67);
    expect(joined('L', 'W')).toBe(false);
    expect(looks()).toHaveLength(1);
  });
  it('a landing on another potential is told apart from one that joins', () => {
    S().setDiagram(doc('circuit', {
      buses: [{ id: 'B', name: 'L1', layout: { at: [100, 100], span: 200 } }, { id: 'P', name: 'N', layout: { at: [100, 300], span: 200 } }],
      junctions: [j('M', 100, 200), j('Z', 60, 200), j('L', 30, 200)],
      wires: [{ id: 'a', ends: ['P', 'M'] }, { id: 'b', ends: ['M', 'Z'] }, { id: 'c', ends: ['P', 'L'] }],
    }));
    expect(junctionLanding('M', [100, 103], 8)).toBeNull();
    expect(junctionLanding('M', [100, 103], 8, true)).toBe('B');
    expect(junctionLanding('L', [30, 103], 8)).toBe('B');
    expect(junctionLanding('L', [30, 103], 8, true)).toBeNull();
    drop('M', 0, -100);
    expect(joined('M', 'B')).toBe(false);
    expect(looks()).toMatchObject([{ data: { from: 'M', joins: 'B' } }]);
  });
});
