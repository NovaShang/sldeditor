/**
 * Old drawings keep every line; new wires, and those of a device that is
 * moved, turned or replaced, go round what is in their way.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { previewNewWire } from '../../src/canvas/live-routes';
import { compile, keepWireRoutes } from '../../src/compiler';
import { plainRoutes } from '../../src/compiler/auto-route';
import { checkHealth } from '../../src/health';
import { openProblems } from '../../src/health/use-health';
import { buildExportSvg } from '../../src/lib/export-image';
import type { DiagramFile } from '../../src/model';
import { createEditorStore, useEditorStore } from '../../src/store';

/** QF1 top to QF2 top runs back through QF1; QF3 to QF4 is clear. */
const old = (): DiagramFile => ({
  version: '1',
  elements: ['QF1', 'QF2', 'QF3', 'QF4'].map((id) => ({ id, kind: 'breaker' })),
  layout: { QF1: { at: [0, 0] }, QF2: { at: [100, 160] }, QF3: { at: [300, 0] }, QF4: { at: [300, 160] } },
  wires: [
    { id: 'x', ends: ['QF1.t1', 'QF2.t1'] },
    { id: 'ok', ends: ['QF3.t2', 'QF4.t1'] },
  ],
});
const PLAIN = [[0, -20], [0, 140], [100, 140]];
const ROUND = [[0, -20], [0, -40], [100, -40], [100, 140]];

let store: ReturnType<typeof createEditorStore>;
const s = () => store.getState();
const path = (id = 'x') => s().internal.wireRenders.get(id)!.path;
const wire = (id = 'x') => s().diagram.wires!.find((w) => w.id === id)!;
const open = (d: DiagramFile) => {
  store = createEditorStore();
  s().setDiagram(d);
};

beforeEach(() => open(old()));

describe('an old drawing', () => {
  it('opens as it was, unchanged and without an alarm', () => {
    expect(path()).toEqual(PLAIN);
    expect(JSON.stringify(s().diagram)).toBe(JSON.stringify(old()));
    const report = checkHealth(s().diagram, s().internal);
    expect(openProblems(report).filter((i) => i.code === 'wire-crosses')).toEqual([]);
    expect(report.issues.filter((i) => i.code === 'wire-crosses')).toMatchObject([
      { severity: 'info', reroute: 'route', wire: { id: 'x' } },
    ]);
  });

  it('keeps its lines through edits elsewhere, saving and opening again', () => {
    s().moveElements(new Map([['QF3', [40, 0]]]));
    s().addElement('breaker', [500, 0]);
    expect(path()).toEqual(PLAIN);
    expect(wire()).toMatchObject({ route: 'plain' });
    const saved = JSON.parse(JSON.stringify(s().diagram)) as DiagramFile;
    expect(compile(saved).wireRenders.get('x')!.path).toEqual(PLAIN);
    expect(buildExportSvg(compile(saved))).toContain('points="0,-20 0,140 100,140"');
    open(saved);
    expect(path()).toEqual(PLAIN);
  });

  it.each<[string, () => void]>([
    ['moved', () => s().moveElements(new Map([['QF2', [20, 0]]]))],
    ['turned', () => { s().setSelection(['QF2']); s().rotateSelection(90); }],
    ['replaced', () => s().changeKind('QF1', 'disconnector')],
    ['resized', () => s().updatePlacement('QF1', { scale: 1.5 })],
  ])('routes the wire of a device that is %s', (_n, edit) => {
    edit();
    expect(wire().route).toBeUndefined();
    expect(checkHealth(s().diagram, s().internal).issues.filter((i) => i.code === 'wire-crosses')).toEqual([]);
  });

  it('keeps its lines while a bus or another wire is dragged, and after', () => {
    open({ ...old(), buses: [{ id: 'B' }], layout: { ...old().layout, B: { at: [600, 0], span: 200 } } } as DiagramFile);
    for (const drag of [() => s().previewBus('B', { span: 300 }), () => s().previewWirePath('ok', [[320, 70]])]) {
      drag();
      expect(path()).toEqual(PLAIN);
      s().endGesture(true);
      expect(path()).toEqual(PLAIN);
      expect(compile(JSON.parse(JSON.stringify(s().diagram)) as DiagramFile).wireRenders.get('x')!.path).toEqual(PLAIN);
    }
    s().undo();
    s().undo();
    expect(s().past).toHaveLength(0);
    expect(path()).toEqual(PLAIN);
  });

  it('routes it again on undo and redo exactly as it was', () => {
    s().moveElements(new Map([['QF2', [20, 0]]]));
    const after = path();
    s().undo();
    expect(path()).toEqual(PLAIN);
    expect(s().diagram.meta).toBeUndefined();
    s().redo();
    expect(path()).toEqual(after);
  });

  it('a group moved with all its wires keeps their shape', () => {
    s().moveElements(new Map([['QF1', [30, 50]], ['QF2', [30, 50]]]));
    expect(path()).toEqual(PLAIN.map(([x, y]) => [x + 30, y + 50]));
  });

  it('a copy looks like the original', () => {
    s().setSelection(['QF1', 'QF2']);
    s().copySelection();
    s().pasteClipboard();
    const copy = s().diagram.wires!.find((w) => w.id !== 'x' && w.id !== 'ok')!;
    expect(path(copy.id)).toEqual(PLAIN.map(([x, y]) => [x + 20, y + 20]));
  });

  it('a host takes a change back to the very document', () => {
    const before = s().diagram;
    s().moveElements(new Map([['QF2', [20, 0]]]));
    s().dispatch(() => before);
    expect(s().diagram).toBe(before);
    expect(path()).toEqual(PLAIN);
  });

  it('an older version put back by a host looks as it did', () => {
    s().rerouteWires(['x']);
    s().dispatch(() => keepWireRoutes(old()));
    expect(path()).toEqual(PLAIN);
  });
});

describe('routing wires again', () => {
  it('is one undo step and moves only what was asked for', () => {
    s().rerouteWires(['x']);
    expect(path()).toEqual(ROUND);
    expect(s().past).toHaveLength(1);
    s().undo();
    expect(JSON.stringify(s().diagram)).toBe(JSON.stringify(old()));
  });

  it('offers a hand-drawn path its own fix, and replaces it', () => {
    const d = old();
    d.wires![0].path = PLAIN as [number, number][];
    open(d);
    expect(checkHealth(d, s().internal).issues.find((i) => i.wire?.id === 'x')).toMatchObject({ reroute: 'path' });
    s().rerouteWires(['x']);
    expect(wire().path).toBeUndefined();
    expect(path()).toEqual(ROUND);
  });

  it('says so when there is no better way', () => {
    const d = old();
    d.wires = [{ id: 'x', ends: ['QF1.t2', 'J'] }];
    d.junctions = [{ id: 'J', layout: { at: [100, 160] } }];
    open(d);
    s().rerouteWires(['x']);
    const issue = checkHealth(s().diagram, s().internal).issues.find((i) => i.code === 'wire-crosses')!;
    expect(issue.reroute).toBeUndefined();
    expect(issue.data).toMatchObject({ stuck: 1 });
  });
});

describe('a new drawing', () => {
  it('routes wires drawn by hand, and the preview says the same', () => {
    const d = old();
    d.wires = [];
    open(d);
    const seen = previewNewWire(d, { spec: { end: 'QF1.t1' }, world: [0, -20], ref: 'QF1.t1' }, { end: 'QF2.t1' })!;
    s().connectWire({ end: 'QF1.t1' }, { end: 'QF2.t1' });
    expect([...s().internal.wireRenders.values()][0].path).toEqual(ROUND);
    expect(seen.path).toEqual(ROUND);
  });

  it('routes a document a host builds through dispatch, step by step or whole', () => {
    open({ version: '1', elements: [] });
    s().dispatch(() => old());
    expect(path()).toEqual(ROUND);
    open({ version: '1', elements: [] });
    s().dispatch((d) => ({ ...d, ...old() }));
    expect(path()).toEqual(ROUND);
    // Through a second store in the middle of an edit, as a host may do.
    open({ version: '1', elements: [] });
    s().dispatch((d) => {
      const scratch = createEditorStore();
      scratch.getState().setDiagram({ ...d, ...old(), meta: d.meta });
      scratch.getState().addSheet('A4', 'landscape');
      return scratch.getState().diagram;
    });
    expect(path()).toEqual(ROUND);
  });

  it('carries no mark while every wire is clear', () => {
    const d = old();
    d.wires = [d.wires![1]];
    open(d);
    s().moveElements(new Map([['QF4', [40, 0]]]));
    expect(s().diagram.meta).toBeUndefined();
    expect(path('ok')).toEqual(plainRoutes(s().diagram.wires!, s().internal).get('ok'));
  });

  it('pulling a pin along its own wire does nothing', () => {
    s().connectWire({ end: 'QF3.t2' }, { onWire: 'ok', at: [300, 80] });
    s().connectWire({ onWire: 'ok', at: [300, 80] }, { end: 'QF4.t1' });
    expect(s().past).toHaveLength(0);
    expect(s().diagram.junctions).toBeUndefined();
  });
});

it('the resize grips route the wires of the device they pull', () => {
  s().previewPlacement('QF1', { scale: 1.5 });
  expect(wire().route).toBeUndefined();
  s().endGesture(false);
  expect(path()).toEqual(PLAIN);
});

it('the singleton store follows the same rules', () => {
  useEditorStore.getState().setDiagram(old());
  useEditorStore.getState().moveElements(new Map([['QF1', [0, 10]]]));
  expect(useEditorStore.getState().diagram.wires![0].route).toBeUndefined();
});
