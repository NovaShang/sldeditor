/** Another type for a device in place. */
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiagramFile } from '../../src/model';
import { targetBox } from '../../src/health/present';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const pin = (ref: string) => S().internal.terminals.get(ref as never)?.world;
const el = (id: string) => S().diagram.elements.find((e) => e.id === id)!;
const nodeOf = (end: string) => S().internal.terminalToNode.get(end as never);

const doc = (kind: string, params?: Record<string, unknown>): DiagramFile => ({
  version: '1',
  elements: [{ id: 'G', kind: 'grid-source' }, { id: 'X', kind, name: 'QF7', params }, { id: 'L', kind: 'load' }],
  layout: { G: { at: [0, 0] }, X: { at: [0, 100] }, L: { at: [0, 200] } },
  wires: [{ id: 'a', ends: ['G.t_bottom', 'X.t1'] }, { id: 'b', ends: ['X.t2', 'L.t_top'] }],
}) as DiagramFile;

beforeEach(() => S().setDiagram(doc('breaker', { In: '16A' })));

describe('changeKind', () => {
  it.each(['load-switch', 'fuse', 'disconnector'])('breaker to %s keeps wires, name and place', (kind) => {
    const top = pin('X.t1')!;
    const r = S().changeKind('X', kind);
    expect(r).toMatchObject({ loose: 0 });
    expect(el('X')).toMatchObject({ kind, name: 'QF7' });
    expect(S().diagram.wires!.map((w) => w.ends.join())).toEqual(['G.t_bottom,X.t1', 'X.t2,L.t_top']);
    expect(pin('X.t1')![0]).toBe(top[0]);
    expect(S().past).toHaveLength(1);
    S().undo();
    expect(S().diagram).toEqual(doc('breaker', { In: '16A' }));
  });

  it('leaves a wire free, and says so, when the new type has no pin for it', () => {
    const r = S().changeKind('X', 'load');
    expect(r).toMatchObject({ loose: 1 });
    expect(nodeOf('G.t_bottom')).toBe(nodeOf('X.t_top'));
    // The other one is on nothing of the device any more.
    expect(nodeOf('L.t_top')).not.toBe(nodeOf('X.t_top'));
    expect(S().diagram.wires).toHaveLength(2);
    expect(S().past).toHaveLength(1);
  });

  it('leaves a DC conductor free rather than put it on an AC pin', () => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'P1', kind: 'pv' }, { id: 'X', kind: 'breaker' }, { id: 'P2', kind: 'pv' }],
      layout: { P1: { at: [0, 0] }, X: { at: [0, 100] }, P2: { at: [0, 200], rot: 180 } },
      wires: [{ id: 'a', ends: ['P1.t_dc', 'X.t1'] }, { id: 'b', ends: ['X.t2', 'P2.t_dc'] }],
    } as DiagramFile);
    expect(S().changeKind('X', 'inverter')).toMatchObject({ loose: 1 });
    const lib = S().internal.elements.get('X')!.libraryDef!;
    for (const t of lib.terminals.filter((p) => p.current === 'ac')) {
      expect(S().diagram.wires!.flatMap((w) => w.ends)).not.toContain(`X.${t.id}`);
    }
  });

  it('keeps a loose end clear of the new symbol and its leads', () => {
    S().setDiagram({ ...doc('breaker'), layout: { G: { at: [0, 0] }, X: { at: [0, 100] }, L: { at: [0, 400] } } });
    expect(S().changeKind('X', 'panelboard')).toMatchObject({ loose: 1 });
    const box = targetBox(S().internal, 'X')!;
    const free = S().diagram.junctions![0].layout!.at;
    expect(free[1]).toBeGreaterThan(box.maxY + 5);
  });

  it('drops the wire when the new symbol takes all of its room', () => {
    S().setDiagram({ ...doc('breaker'), layout: { G: { at: [0, 0] }, X: { at: [0, 100] }, L: { at: [0, 170] } } });
    expect(S().changeKind('X', 'panelboard')).toMatchObject({ loose: 0, removed: 1 });
    expect(S().diagram.wires!.some((w) => w.ends.includes('L.t_top'))).toBe(false);
  });

  it('takes one line to the middle pin of a motor, and back', () => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'G', kind: 'grid-source' }, { id: 'X', kind: 'load' }],
      layout: { G: { at: [0, 0] }, X: { at: [0, 100] } },
      wires: [{ id: 'a', ends: ['G.t_bottom', 'X.t_top'] }],
    } as DiagramFile);
    S().changeKind('X', 'async-motor');
    const pins = S().internal.elementToTerminals.get('X')!.map((r) => S().internal.terminals.get(r)!).filter((t) => !t.role && t.orientation === 'n');
    const middle = pins.sort((a, b) => a.world[0] - b.world[0])[(pins.length - 1) >> 1];
    expect(S().diagram.wires![0].ends).toContain(middle.ref);
    S().changeKind('X', 'load');
    expect(S().diagram.wires![0].ends).toContain('X.t_top');
  });

  it('does nothing for the same type or one that does not exist', () => {
    S().changeKind('X', 'breaker');
    S().changeKind('X', 'no-such-thing');
    expect(S().past).toHaveLength(0);
    expect(el('X').kind).toBe('breaker');
  });
});
