/** A dot on a crossing joins the wires; a dot on nothing can be seen. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { connectionDots } from '../../src/lib/circuit-marks';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
const crossing = () => ({
  version: '1',
  elements: [],
  junctions: [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('S', 100, 200)],
  wires: [
    { id: 'h', ends: ['W', 'E'] },
    { id: 'v', ends: ['N', 'S'] },
  ],
}) as unknown as DiagramFile;

beforeEach(() => S().setDiagram(crossing()));

describe('a junction on a crossing', () => {
  it('joins both wires in one step, on the crossing itself', () => {
    const id = S().addJunction([104, 100], 'h');
    const r = S().internal.junctions.get(id)!;
    expect(r.degree).toBe(4);
    expect(r.world[0]).toBeCloseTo(100);
    expect(r.world[1]).toBeCloseTo(100);
    const node = (x: string) => S().internal.terminalToNode.get(x);
    expect(node('W')).toBe(node('S'));
    expect(connectionDots(S().internal).map((d) => d.id)).toEqual([id]);
    S().undo();
    expect(S().diagram).toEqual(crossing());
  });

  it('away from the crossing joins only its own wire', () => {
    const id = S().addJunction([40, 100], 'h');
    expect(S().internal.junctions.get(id)!.degree).toBe(2);
    expect(S().diagram.wires).toHaveLength(3);
  });
});

it('a junction no wire is on is on no export', () => {
  S().addJunction([400, 400]);
  expect(connectionDots(S().internal)).toEqual([]);
  expect(buildExportSvg(S().internal)).not.toContain('<circle');
  expect(buildExportDxf(S().internal)).not.toMatch(/J5/);
});

describe('a new object replaces the selection', () => {
  const kinds: [string, () => string][] = [
    ['element', () => S().addElement('breaker', [400, 0])],
    ['bus', () => S().addBus([400, 0])],
  ];
  it.each(kinds)('%s', (_, add) => {
    S().setSelection(['W']);
    S().setSelectedAnnotation(S().addAnnotation([300, 300], 'x'));
    const id = add();
    expect(S().selection).toEqual([id]);
    expect(S().selectedAnnotations).toEqual([]);
  });
  it('note', () => {
    S().setSelection(['W']);
    S().setEditingAnnotation(S().addAnnotation([300, 300], 'x'));
    expect(S().selection).toEqual([]);
  });
});
