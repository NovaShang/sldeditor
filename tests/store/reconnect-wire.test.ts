/** Taking one end of a wire off its pin and putting it somewhere else. */

import { beforeEach, describe, expect, it } from 'vitest';
import { previewNewWire } from '../../src/canvas/live-routes';
import type { WireEndSpec } from '../../src/store/connect-wire';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const ends = () => S().diagram.wires!.map((w) => w.ends.join('>'));

beforeEach(() => {
  S().setDiagram({
    version: '1',
    elements: ['A', 'B', 'C', 'D'].map((id) => ({ id, kind: 'breaker' })),
    buses: [{ id: 'BUS', layout: { at: [150, -100], span: 400 } }],
    junctions: [
      { id: 'J1', layout: { at: [400, 100] } },
      { id: 'J2', layout: { at: [500, 100] } },
    ],
    layout: { A: { at: [0, 0] }, B: { at: [0, 200] }, C: { at: [100, 200] }, D: { at: [300, 200] } },
    wires: [
      { id: 'w', ends: ['A.t2', 'B.t1'], label: 'L1', color: 'brown', path: [[0, 20], [30, 20], [30, 180], [0, 180]] },
      { id: 'tap', ends: ['BUS', 'C.t1'], label: 'L2', color: 'red' },
      { id: 'loose', ends: ['D.t1', 'J1'] },
    ],
  });
  S().setSelectedWire('w');
});

it.each<[string, WireEndSpec, string]>([
  ['another pin', { end: 'C.t2' }, 'A.t2>C.t2'],
  ['a bus', { end: 'BUS' }, 'A.t2>BUS'],
  ['a joint', { end: 'J1' }, 'A.t2>J1'],
])('onto %s: one undo step, everything else about the wire stays', (_, to, want) => {
  const before = S().diagram;
  // What the drag shows is what the release draws.
  const seen = previewNewWire(before, { spec: { end: 'A.t2' }, world: [0, 20], ref: 'A.t2', moves: { wireId: 'w', k: 1 } }, to)!;
  expect(seen.others.has('w')).toBe(false);
  expect(S().reconnectWire('w', 1, to)).toBe(true);
  expect(ends()).toEqual([want, 'BUS>C.t1', 'D.t1>J1']);
  const wire = S().diagram.wires![0];
  expect(wire).toMatchObject({ label: 'L1', color: 'brown' });
  expect(wire.path).toBeUndefined();
  expect(S().selectedWire).toBe(wire.id);
  const drawn = S().internal.wireRenders.get(wire.id)!.path;
  expect([drawn, [...drawn].reverse()]).toContainEqual(seen.path);
  expect(S().past).toHaveLength(1);
  S().undo();
  expect(S().diagram).toEqual(before);
});

it('onto another wire: it is tapped there, and both halves keep what the wire had', () => {
  expect(S().reconnectWire('w', 0, { onWire: 'tap', at: [100, 0] })).toBe(true);
  expect(ends().sort()).toEqual(['BUS>J3', 'D.t1>J1', 'J3>B.t1', 'J3>C.t1']);
  expect(S().diagram.wires!.filter((w) => w.color === 'red' && w.label === 'L2')).toHaveLength(2);
});

describe('what it cannot end on changes nothing', () => {
  it.each<[string, WireEndSpec]>([
    ['its own pin', { end: 'B.t1' }],
    ['its other end', { end: 'A.t2' }],
    ['itself', { onWire: 'w', at: [30, 100] }],
  ])('%s', (_, to) => {
    const before = S().diagram;
    expect(S().reconnectWire('w', 1, to)).toBe(false);
    expect(S().diagram).toBe(before);
    expect(S().past).toHaveLength(0);
  });
  it('a pin the two are joined to already', () => {
    S().connectWire({ end: 'A.t2' }, { end: 'C.t2' });
    const before = S().diagram;
    expect(S().reconnectWire('w', 1, { end: 'C.t2' })).toBe(false);
    expect(S().diagram).toBe(before);
  });
});

it('a loose end is moved, and gone once it is joined to something', () => {
  S().reconnectWire('loose', 1, { junctionAt: [420, 180] });
  expect(S().diagram.junctions!.find((j) => j.id === 'J1')!.layout!.at).toEqual([420, 180]);
  expect(ends()[2]).toBe('D.t1>J1');
  S().reconnectWire('loose', 1, { end: 'C.t2' });
  expect(ends()[2]).toBe('D.t1>C.t2');
  // The joint that was never wired is none of this wire's business.
  expect(S().diagram.junctions!.map((j) => j.id)).toEqual(['J2']);
});

it('the pin it left is free for the same wire again', () => {
  S().reconnectWire('w', 1, { end: 'C.t2' });
  S().connectWire({ end: 'A.t2' }, { end: 'B.t1' });
  expect(ends()).toContain('A.t2>B.t1');
  expect(new Set(S().diagram.wires!.map((w) => w.id)).size).toBe(4);
});

it('devices without a place of their own stay where they are drawn', () => {
  S().setDiagram({
    version: '1',
    elements: ['A', 'B', 'C'].map((id) => ({ id, kind: 'breaker' })),
    wires: [{ id: 'w', ends: ['A.t2', 'B.t1'] }, { id: 'v', ends: ['B.t2', 'C.t1'] }],
  });
  const was = S().internal.layout.get('B')!.at;
  S().reconnectWire('w', 1, { end: 'C.t2' });
  expect(S().internal.layout.get('B')!.at).toEqual(was);
});
