/** Deleting a sheet with or without what is drawn on it. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestSheetDelete, setSheetDeletePrompt } from '../../src/components/sheet-delete';
import type { ContextMenuItem } from '../../src/components/ContextMenu';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

const D: DiagramFile = {
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker' },
    { id: 'QF2', kind: 'breaker' },
  ],
  layout: { QF1: { at: [200, 200] }, QF2: { at: [3200, 200] } },
  wires: [{ id: 'w1', ends: ['QF1.t2', 'QF2.t1'] }],
  annotations: [
    { id: 'N1', at: [100, 100], text: 'on 1' },
    { id: 'N2', at: [3100, 100], text: 'on 2' },
  ],
  sheets: [
    { id: 'S1', paper: 'A4', orientation: 'landscape', at: [0, 0] },
    { id: 'S2', paper: 'A4', orientation: 'landscape', at: [3000, 0] },
    { id: 'S3', paper: 'A4', orientation: 'landscape', at: [6000, 0] },
  ],
};
const S = () => useEditorStore.getState();
const ids = () => S().diagram.sheets?.map((s) => s.id);
const ask = vi.fn();

beforeEach(() => {
  S().setDiagram(structuredClone(D));
  ask.mockReset();
  setSheetDeletePrompt(ask);
});

const answers = () => (ask.mock.calls[0][2] as ContextMenuItem[]).slice(1);

describe('deleting a sheet', () => {
  it('an empty one goes without a question', () => {
    requestSheetDelete('S3', { x: 0, y: 0 });
    expect(ask).not.toHaveBeenCalled();
    expect(ids()).toEqual(['S1', 'S2']);
  });

  it('asks when something is on it, and nothing happens until answered', () => {
    requestSheetDelete('S1', { x: 0, y: 0 });
    expect(ask).toHaveBeenCalledOnce();
    expect(ids()).toEqual(['S1', 'S2', 'S3']);
    expect(S().past).toHaveLength(0);
  });

  it('keep: only the frame goes', () => {
    requestSheetDelete('S1', { x: 0, y: 0 });
    answers()[0].onSelect();
    expect(ids()).toEqual(['S2', 'S3']);
    expect(S().diagram.elements).toHaveLength(2);
    expect(S().diagram.annotations).toHaveLength(2);
  });

  it('delete: what is on it goes too, other sheets stay, one undo brings all back', () => {
    const before = S().diagram;
    requestSheetDelete('S1', { x: 0, y: 0 });
    answers()[1].onSelect();
    expect(ids()).toEqual(['S2', 'S3']);
    expect(S().diagram.elements.map((e) => e.id)).toEqual(['QF2']);
    expect(S().diagram.annotations?.map((a) => a.id)).toEqual(['N2']);
    expect(S().diagram.wires ?? []).toHaveLength(0);
    S().undo();
    expect(S().diagram).toEqual(before);
  });

  it('says that kept things miss from exports only while other sheets exist', () => {
    requestSheetDelete('S1', { x: 0, y: 0 });
    expect(answers()[0].hint).toBeTruthy();
    ask.mockReset();
    S().setDiagram({ ...structuredClone(D), sheets: [structuredClone(D.sheets![0])] });
    requestSheetDelete('S1', { x: 0, y: 0 });
    expect(answers()[0].hint).toBeUndefined();
  });
});
