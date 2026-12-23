/** An enclosure is copied with what is in it, and never takes the original's. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const drawing = (): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker', name: 'QF1' },
    { id: 'QF2', kind: 'breaker', name: 'QF2' },
  ],
  layout: { QF1: { at: [60, 60] }, QF2: { at: [140, 60] } },
  annotations: [{ id: 'E', type: 'enclosure', at: [0, 0], size: [200, 120] }],
}) as unknown as DiagramFile;

type Frame = { id: string; at: [number, number]; size: [number, number] };
const frames = () => S().diagram.annotations as unknown as Frame[];
const inside = (f: Frame) =>
  S().diagram.elements
    .filter((e) => {
      const [x, y] = S().internal.layout.get(e.id)!.at;
      return x > f.at[0] && x < f.at[0] + f.size[0] && y > f.at[1] && y < f.at[1] + f.size[1];
    })
    .map((e) => e.name)
    .sort();
const each = () => {
  expect(frames()).toHaveLength(2);
  const [a, b] = frames();
  expect(inside(a)).toEqual(['QF1', 'QF2']);
  expect(inside(b)).toEqual(['QF3', 'QF4']);
};

beforeEach(() => {
  S().setDiagram(drawing());
  S().setSelectedAnnotation('E');
});

describe('a copied enclosure', () => {
  it('is duplicated with its devices, in one step', () => {
    S().duplicateSelection();
    each();
    S().undo();
    expect(S().diagram).toEqual(drawing());
  });

  it('is pasted with its devices, without a point and on top of the original', () => {
    S().copySelection();
    S().pasteClipboard();
    each();
    S().undo();
    S().pasteClipboard({ at: [100, 60] });
    each();
  });

  it('is cut with its devices, which come back on paste', () => {
    S().cutSelection();
    expect(S().diagram.elements).toHaveLength(0);
    S().pasteClipboard({ at: [500, 500] });
    expect(frames()).toHaveLength(1);
    expect(inside(frames()[0])).toHaveLength(2);
  });
});
