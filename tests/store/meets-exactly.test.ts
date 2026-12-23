/** What is put exactly on something is joined to it; what is known to be
 *  something else is not, and the check says so. */
import { beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health/check';
import { circuitSolderDots } from '../../src/lib/connection-dots';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const net = (e: string) => S().internal.terminalToNode.get(e);
const one = (...ends: string[]) => expect(ends.every((e) => net(e) !== undefined && net(e) === net(ends[0]))).toBe(true);
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
const looks = () => checkHealth(S().diagram, S().internal).issues.filter((i) => i.code === 'looks-joined');

// Breaker pins: t1 (0,-20) up, t2 (0,20) down.
const wired = (type: 'circuit' | 'sld', more: object = {}): DiagramFile => ({
  version: '1',
  meta: type === 'circuit' ? { diagramType: 'circuit' } : {},
  elements: [{ id: 'Q', kind: 'breaker' }],
  layout: { Q: { at: [100, 120] } },
  junctions: [j('F', 40, 60)],
  wires: [{ id: 'w', ends: ['F', 'Q.t1'] }],
  ...more,
}) as unknown as DiagramFile;

describe.each(['circuit', 'sld'] as const)('%s: a rail over a pin that has a wire', (type) => {
  beforeEach(() => S().setDiagram(wired(type)));

  it('drawn', () => {
    const id = S().addBus([100, 100], 120);
    one(id, 'Q.t1', 'F');
    expect(S().past).toHaveLength(1);
  });

  it('nudged', () => {
    const id = S().addBus([100, 80], 120);
    expect(net(id)).toBeUndefined();
    S().nudgeSelection(0, 20);
    one(id, 'Q.t1');
  });

  it('stretched, in the one step of the grip', () => {
    const id = S().addBus([200, 100], 120);
    expect(net(id)).toBeUndefined();
    const steps = S().past.length;
    S().previewBus(id, { at: [150, 100], span: 220 });
    S().endGesture(true);
    one(id, 'Q.t1');
    expect(S().past).toHaveLength(steps + 1);
    S().undo();
    expect(net(id)).toBeUndefined();
  });
});

it('an existing drawing with such a place is left alone: no dot, and the check says so', () => {
  const d = wired('circuit', { buses: [{ id: 'B', layout: { at: [100, 100], span: 120 } }] });
  S().setDiagram(d);
  expect(S().diagram).toEqual(d);
  expect(circuitSolderDots(compile(d))).toEqual([]);
  expect(buildExportSvg(S().internal)).not.toContain('r="3.5"');
  expect(looks()).toMatchObject([{ severity: 'warning', data: { from: 'Q.t1', joins: 'B' } }]);
  S().addWire('Q.t1', 'B');
  one('Q.t1', 'B');
  expect(looks()).toEqual([]);
});

it('two phases do not become one by moving, and the check says so', () => {
  S().setDiagram(
    wired('circuit', {
      buses: [{ id: 'A', name: 'L1', layout: { at: [100, 0], span: 200 } }, { id: 'B', name: 'L2', layout: { at: [100, 60], span: 120 } }],
      wires: [{ id: 'w', ends: ['A', 'Q.t1'] }],
      junctions: [],
    }),
  );
  S().setSelection(['Q']);
  S().nudgeSelection(0, -40);
  expect(S().internal.terminals.get('Q.t1')!.world).toEqual([100, 60]);
  expect(net('A')).not.toBe(net('B'));
  expect(looks()).toMatchObject([{ data: { joins: 'B' } }]);
});

describe('a device moved with its pin', () => {
  const cross = (wires: object[], junctions: object[] = []) =>
    ({
      version: '1',
      elements: [{ id: 'Q', kind: 'breaker' }],
      layout: { Q: { at: [100, 160] } },
      junctions: [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('O', 160, 30), ...junctions],
      wires,
    }) as unknown as DiagramFile;
  const move = () => {
    S().setSelection(['Q']);
    S().nudgeSelection(0, -40);
  };

  it('onto a dot joins it', () => {
    S().setDiagram(cross([{ id: 'a', ends: ['W', 'M'] }, { id: 'b', ends: ['M', 'E'] }, { id: 'c', ends: ['M', 'N'] }], [j('M', 100, 100)]));
    move();
    one('Q.t1', 'W', 'E', 'N');
  });

  it('onto a crossing joins both wires, and with two colours neither', () => {
    const wires = (color?: string) => [
      { id: 'h', ends: ['W', 'E'], color },
      { id: 'v', ends: ['N', 'T'], path: [[100, 0], [100, 104], [40, 104]], ...(color ? { color: 'blue' } : {}) },
    ];
    S().setDiagram(cross(wires(), [j('T', 40, 104)]));
    move();
    one('Q.t1', 'W', 'E', 'N', 'T');
    const [h, v] = wires('brown');
    S().setDiagram({ ...cross([{ ...h, path: [[0, 100], [200, 100]] }, v], [j('T', 40, 104)]), meta: { diagramType: 'circuit' } });
    move();
    expect(net('Q.t1')).toBeUndefined();
    expect(looks()).toMatchObject([{ wire: { id: 'h' }, data: { joins: 'Q.t1' } }]);
    expect(net('W')).not.toBe(net('N'));
  });

  it('along a wire goes in line', () => {
    const d = cross([{ id: 'v', ends: ['N', 'S'] }], [j('S', 100, 300)]);
    S().setDiagram({ ...d, layout: { Q: { at: [110, 160] } } });
    S().setSelection(['Q']);
    S().nudgeSelection(-10, 0);
    one('Q.t1', 'N');
    one('Q.t2', 'S');
    expect(net('N')).not.toBe(net('S'));
  });
});

it('a junction moved onto a wire with the arrow keys joins it', () => {
  S().setDiagram({ version: '1', elements: [], junctions: [j('W', 0, 100), j('E', 200, 100), j('L', 100, 80), j('K', 100, 0)], wires: [{ id: 'h', ends: ['W', 'E'] }, { id: 'k', ends: ['K', 'L'] }] } as unknown as DiagramFile);
  S().setSelection(['L']);
  S().nudgeSelection(0, 20);
  one('K', 'W', 'E');
});

describe('exports break a wire beside a dot it is not joined to', () => {
  const under = (wireHops: boolean, path: number[][]) =>
    compile({
      version: '1',
      meta: { wireHops },
      elements: [],
      junctions: [j('W', 0, 100), j('E', 200, 100), j('M', 100, 100), j('P', 160, 40), j('N', path[0][0], path[0][1]), j('S', path.at(-1)![0], path.at(-1)![1])],
      wires: [{ id: 'a', ends: ['W', 'M'] }, { id: 'b', ends: ['M', 'E'] }, { id: 'c', ends: ['M', 'P'] }, { id: 'v', ends: ['N', 'S'], path }],
    } as unknown as DiagramFile);

  it('without hops, and where it turns with them; within reach of the dot too', () => {
    const straight = under(false, [[100, 0], [100, 200]]);
    expect(buildExportSvg(straight)).toContain('points="100,0 100,93"');
    expect(buildExportSvg(straight)).toContain('points="100,107 100,200"');
    const lines = (m: typeof straight) => buildExportDxf(m).match(/\bPOLYLINE/g)!.length;
    expect(lines(straight)).toBe(lines(under(false, [[180, 0], [180, 200]])) + 1);
    expect(buildExportSvg(under(true, [[100, 0], [100, 100], [0, 100]]))).toContain('points="100,0 100,93"');
    expect(buildExportSvg(under(false, [[102, 0], [102, 200]]))).not.toContain('points="102,0 102,200"');
  });
});

it('a dot pasted onto a crossing joins both wires, and with two colours neither', () => {
  const crossing = (a?: string, b?: string) => ({
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [],
    junctions: [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('S', 100, 200), j('L', 300, 300)],
    wires: [{ id: 'h', ends: ['W', 'E'], ...(a ? { color: a } : {}) }, { id: 'v', ends: ['N', 'S'], ...(b ? { color: b } : {}) }],
  }) as unknown as DiagramFile;
  const paste = (d: DiagramFile) => {
    S().setDiagram(d);
    S().setSelection(['L']);
    S().copySelection();
    S().pasteClipboard({ at: [100, 100], pointed: true });
    const made = S().selection[0];
    expect(S().internal.junctions.get(made)?.world).toEqual([100, 100]);
    return made;
  };
  one(paste(crossing()), 'W', 'N');
  const made = paste(crossing('brown', 'blue'));
  expect(net('W')).not.toBe(net('N'));
  const [says] = looks();
  expect(says).toMatchObject({ targets: [made] });
  S().putJunctionOnWire(made, says.wire!.id, says.wire!.at);
  one('W', 'N', made);
});
