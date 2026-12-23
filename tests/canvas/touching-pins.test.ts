/**
 * A drop that puts pin on pin connects them, in the same undo step — and only
 * where the coincidence is a connection.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mem.size;
      },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { dropElement } from '../../src/canvas/drop-on-bus';
import { dropMoved, getJoins, clearJoins } from '../../src/canvas/join-feedback';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => [...w.ends].sort().join(' '));
const node = (end: string) => S().internal.terminalToNode.get(end as never);

/** Breaker pins: t1 (0,-20) up, t2 (0,20) down. Load pin: t_top (0,-20) up. */
function doc(d: Partial<DiagramFile>): DiagramFile {
  return { version: '1', elements: [], wires: [], ...d };
}
const move = (id: string, dx: number, dy: number) => dropMoved(new Map([[id, [dx, dy]]]));

beforeEach(() => {
  clearJoins();
});

describe('pins brought together by a drop', () => {
  it('connects a dragged device, as one undo step, and shows where', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'L1', kind: 'load' }],
        layout: { Q1: { at: [0, 0] }, L1: { at: [100, 100] } },
      }),
    );
    const steps = S().past.length;
    move('L1', -100, -60);
    expect(wires()).toEqual(['L1.t_top Q1.t2']);
    expect(getJoins()).toMatchObject({ mode: 'done', points: [[0, 20]] });
    expect(S().past.length).toBe(steps + 1);
    S().undo();
    expect(wires()).toEqual([]);
    expect(S().diagram.layout?.L1.at).toEqual([100, 100]);
  });

  it('connects a placed device, pulling it the last few units onto the pin', () => {
    // The meter's lower pin is at y = 34: off the grid a drop snaps to.
    S().setDiagram(doc({ elements: [{ id: 'P1', kind: 'energy-meter' }], layout: { P1: { at: [0, 0] } } }));
    const { newElementId } = dropElement('load', [1, 31]);
    expect(wires()).toEqual([[`${newElementId}.t_top`, 'P1.t2'].sort().join(' ')]);
    expect(S().internal.terminals.get(`${newElementId}.t_top` as never)?.world).toEqual([0, 34]);
  });

  it('connects the far pin of a device hung from a busbar', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'L1', kind: 'load' }],
        buses: [{ id: 'B1', layout: { at: [0, 0], span: 200 } }],
        layout: { L1: { at: [0, 60] } },
      }),
    );
    const { newElementId: q } = dropElement('breaker', [0, 4]);
    expect(wires().sort()).toEqual([['B1', `${q}.t1`].sort().join(' '), ['L1.t_top', `${q}.t2`].sort().join(' ')].sort());
  });

  it('takes a loose wire end lying on the pin', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'L1', kind: 'load' }],
        junctions: [{ id: 'J1', layout: { at: [0, 80] } }],
        wires: [{ id: 'w', ends: ['Q1.t2', 'J1'], label: 'L1' }],
        layout: { Q1: { at: [0, 0] }, L1: { at: [100, 100] } },
      }),
    );
    move('L1', -100, 0);
    expect(wires()).toEqual(['L1.t_top Q1.t2']);
    expect(S().diagram.wires?.[0].label).toBe('L1');
    expect(S().diagram.junctions).toBeUndefined();
  });
});

describe('coincidences that are not a new connection', () => {
  it('does not double a wire that is already there', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'L1', kind: 'load' }],
        wires: [{ id: 'w', ends: ['Q1.t2', 'L1.t_top'] }],
        layout: { Q1: { at: [0, 0] }, L1: { at: [0, 100] } },
      }),
    );
    move('L1', 0, -60);
    expect(wires()).toEqual(['L1.t_top Q1.t2']);
  });

  it('three pins on one point: one net, no ring', () => {
    S().setDiagram(
      doc({
        elements: [
          { id: 'Q1', kind: 'breaker' },
          { id: 'Q2', kind: 'breaker' },
          { id: 'L1', kind: 'load' },
        ],
        // Q1.t2 and Q2.t1 share (0,20), and are wired.
        wires: [{ id: 'w', ends: ['Q1.t2', 'Q2.t1'] }],
        layout: { Q1: { at: [0, 0] }, Q2: { at: [0, 40] }, L1: { at: [100, 100], rot: 90 } },
      }),
    );
    // Rotated 90°, the load's pin is at (20, 0) and faces east.
    move('L1', -120, -80);
    expect(wires()).toHaveLength(2);
    expect(node('L1.t_top')).toBe(node('Q1.t2'));
  });

  it('a group carried along keeps its own coincidences as they are', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'L1', kind: 'load' }],
        layout: { Q1: { at: [0, 0] }, L1: { at: [0, 40] } },
      }),
    );
    dropMoved(new Map([['Q1', [50, 0]], ['L1', [50, 0]]]));
    expect(wires()).toEqual([]);
  });

  it('a group connects where it lands, without being pulled out of line', () => {
    S().setDiagram(
      doc({
        elements: [
          { id: 'Q1', kind: 'breaker' },
          { id: 'L1', kind: 'load' },
          { id: 'L2', kind: 'load' },
        ],
        layout: { Q1: { at: [0, 0] }, L1: { at: [100, 100] }, L2: { at: [200, 100] } },
      }),
    );
    dropMoved(new Map([['L1', [-100, -60]], ['L2', [-100, -60]]]));
    expect(wires()).toEqual(['L1.t_top Q1.t2']);
    expect(S().diagram.layout?.L2.at).toEqual([100, 40]);
  });

  it('one symbol on top of another is not a joint', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'Q2', kind: 'breaker' }],
        layout: { Q1: { at: [0, 0] }, Q2: { at: [100, 0] } },
      }),
    );
    move('Q2', -100, 0);
    expect(wires()).toEqual([]);
  });

  it('never shorts a device', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'Q1', kind: 'breaker' }, { id: 'Q2', kind: 'breaker' }],
        // Q2 is fed from Q1 at its lower end; its upper end lands there.
        wires: [{ id: 'w', ends: ['Q1.t2', 'Q2.t2'] }],
        layout: { Q1: { at: [0, 0] }, Q2: { at: [100, 100] } },
      }),
    );
    move('Q2', -100, -60);
    expect(wires()).toEqual(['Q1.t2 Q2.t2']);
  });

  it('PE and N pins stay out of it, and so does a programmatic move', () => {
    S().setDiagram(
      doc({
        elements: [{ id: 'A', kind: 'load' }, { id: 'B', kind: 'load' }, { id: 'Q1', kind: 'breaker' }],
        // Load: t_pe (6,10) east, t_n (-6,10) west.
        layout: { A: { at: [0, 0] }, B: { at: [112, 0] }, Q1: { at: [0, -100] } },
      }),
    );
    move('B', -100, 0);
    expect(wires()).toEqual([]);
    S().moveElements(new Map([['Q1', [0, 60]]]));
    expect(wires()).toEqual([]);
  });
});

describe('a pin brought onto a busbar', () => {
  const board = (extra: Partial<DiagramFile> = {}) =>
    doc({
      elements: [{ id: 'Q1', kind: 'breaker' }],
      buses: [{ id: 'B1', layout: { at: [0, 0], span: 200 } }],
      layout: { Q1: { at: [300, 300] } },
      ...extra,
    });

  it('is connected, from below and from above, in one undo step', () => {
    for (const [y, pin] of [[20, 't1'], [-20, 't2']] as const) {
      S().setDiagram(board());
      move('Q1', -250, y - 300);
      expect(wires()).toEqual([`B1 Q1.${pin}`]);
      expect(S().past).toHaveLength(1);
      expect(S().diagram.buses).toHaveLength(1);
    }
  });

  it('is pulled the last few units onto it', () => {
    S().setDiagram(board());
    move('Q1', -250, 24 - 300);
    expect(S().diagram.layout!.Q1.at).toEqual([50, 20]);
  });

  it('but not beside the bar, nor lying along it, nor when both its ends would be on it', () => {
    S().setDiagram(board());
    move('Q1', -170, -280);
    expect(wires()).toEqual([]);
    S().setDiagram(board({ layout: { Q1: { at: [300, 300], rot: 90 } } }));
    move('Q1', -300, -300);
    expect(wires()).toEqual([]);
    S().setDiagram(board({ wires: [{ id: 'w', ends: ['Q1.t2', 'B1'] }] }));
    move('Q1', -250, -280);
    expect(wires()).toEqual(['B1 Q1.t2']);
  });

  it('connects a device in line at the end of the bar', () => {
    S().setDiagram(board({ layout: { Q1: { at: [300, 300], rot: 90 } } }));
    move('Q1', 120 - 300, -300);
    expect(wires()).toHaveLength(1);
  });
});
