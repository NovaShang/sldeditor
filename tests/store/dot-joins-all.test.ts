/** A dot means that every wire through its point is connected. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile, WireEnd } from '../../src/model';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health/check';
import { connectionDots, passedDots } from '../../src/lib/connection-dots';
import { settle } from '../../src/store/crossing';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
const drawing = (more: object[] = [], wires: object[] = [], meta = {}) => ({
  version: '1',
  meta,
  elements: [],
  junctions: [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('S', 100, 200), j('P', 160, 40), ...more],
  wires: [{ id: 'h', ends: ['W', 'E'], label: 'H', color: 'red' }, { id: 'v', ends: ['N', 'S'], label: 'V' }, ...wires],
}) as unknown as DiagramFile;
const node = (e: WireEnd) => S().internal.terminalToNode.get(e);
const joined = (...ends: WireEnd[]) => expect(new Set(ends.map(node)).size).toBe(1);
const dotsTell = () => expect(passedDots(S().internal, S().diagram.wires)).toEqual([]);
const oneStep = (before: DiagramFile) => {
  S().undo();
  expect(S().diagram).toEqual(before);
};

beforeEach(() => S().setDiagram(drawing()));

describe('a wire on a crossing joins both wires', () => {
  it('dropped there, or beside it', () => {
    S().connectWire({ end: 'P' }, { onWire: 'h', at: [104, 100] });
    joined('P', 'W', 'E', 'N', 'S');
    expect(connectionDots(S().internal)).toHaveLength(1);
    dotsTell();
    oneStep(drawing());
  });

  it('pulled from there', () => {
    S().connectWire({ onWire: 'v', at: [100, 100] }, { junctionAt: [160, 160] });
    joined('W', 'E', 'N', 'S');
    dotsTell();
  });

  it('from an end of one of the two', () => {
    S().connectWire({ end: 'W' }, { onWire: 'v', at: [100, 100] });
    joined('W', 'E', 'N', 'S');
    dotsTell();
  });

  it('an end moved there', () => {
    S().setDiagram(drawing([j('Q', 160, 0)], [{ id: 'p', ends: ['P', 'Q'] }]));
    expect(S().reconnectWire('p', 0, { onWire: 'h', at: [100, 100] })).toBe(true);
    joined('Q', 'W', 'E', 'N', 'S');
    dotsTell();
  });

  it('both ends on one wire: it is cut at both', () => {
    S().setDiagram(drawing([j('N2', 40, 0), j('S2', 40, 200)], [{ id: 'v2', ends: ['N2', 'S2'] }]));
    S().connectWire({ onWire: 'h', at: [40, 100] }, { onWire: 'h', at: [100, 100] });
    joined('W', 'E', 'N', 'S', 'N2', 'S2');
    dotsTell();
  });

  it('a joint that is there already, hidden under the other wire', () => {
    S().setDiagram({
      ...drawing([j('M', 100, 100)]),
      wires: [{ id: 'a', ends: ['W', 'M'] }, { id: 'b', ends: ['M', 'E'] }, { id: 'v', ends: ['N', 'S'] }],
    } as DiagramFile);
    expect(settle(S().diagram, S().internal, { onWire: 'v', at: [100, 100] })).toMatchObject({ spec: { end: 'M' }, through: ['v'] });
    S().connectWire({ end: 'P' }, { end: 'M' });
    joined('P', 'W', 'E', 'N', 'S');
    dotsTell();
  });
});

describe('a junction put on a crossing joins both wires', () => {
  it('dropped there', () => {
    S().putJunctionOnWire('P', 'h', [100, 100]);
    joined('P', 'W', 'E', 'N', 'S');
    dotsTell();
    oneStep(drawing());
  });

  it('pasted there', () => {
    S().setSelection(['P']);
    S().copySelection();
    S().pasteClipboard({ at: [100, 100] });
    joined('W', 'E', 'N', 'S');
    dotsTell();
  });

  it('added without a wire named', () => {
    S().addJunction([100, 100]);
    joined('W', 'E', 'N', 'S');
  });
});

describe('a wire that comes to lie under a dot', () => {
  // T on h at 100,100, and v2 runs over it.
  const under = (meta = {}) => ({
    ...drawing([j('M', 100, 100)], [], meta),
    wires: [
      { id: 'a', ends: ['W', 'M'] },
      { id: 'b', ends: ['M', 'E'] },
      { id: 'c', ends: ['M', 'P'] },
      { id: 'v', ends: ['N', 'S'], path: [[100, 0], [100, 200]] },
    ],
  }) as unknown as DiagramFile;

  it('hops wide round the dot, and the check says so', () => {
    const d = under({ wireHops: true });
    const m = compile(d);
    const xs = m.wireRenders.get('v')!.drawn!.map((p) => p[0]);
    expect(Math.max(...xs)).toBe(107);
    expect(checkHealth(d, m).issues).toContainEqual(expect.objectContaining({ code: 'looks-joined', wire: { id: 'v', at: [100, 100] }, data: { joins: 'M' } }));
    // Connect does this.
    S().setDiagram(d);
    S().addJunction([100, 100], 'v');
    joined('N', 'S', 'W', 'E', 'P');
    dotsTell();
  });

  it('says nothing for a wire of the same net', () => {
    const d = under();
    d.wires!.push({ id: 'x', ends: ['N', 'W'] });
    expect(passedDots(compile(d), d.wires)).toEqual([]);
  });
});
