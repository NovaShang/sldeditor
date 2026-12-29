/** A busbar without room: larger paper, or on with it on another sheet. */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { addCircuits, type CircuitRow } from '../../src/lib/add-circuits';
import { listCircuits } from '../../src/lib/circuits';
import { feederSpots, obstaclesOf, sameBar, symbolBox } from '../../src/lib/circuit-edit';
import { onLargerPaper, onNextSheets } from '../../src/lib/more-room';
import { coveredAbove } from '../../src/lib/residual';
import { overloadAbove, supplyPath } from '../../src/lib/supply';
import { supplyIndex } from '../../src/lib/supply-graph';
import type { DiagramFile } from '../../src/model';
import { full } from './full-sheet';
import { sheetContentArea, sheetIndexAt, sheetRect } from '../../src/model/sheet';

const rows = (n: number): CircuitRow[] => Array.from({ length: n }, (_, i) => ({ kind: 'load', name: `New ${i + 1}`, kw: 3 }));

const on = (d: DiagramFile, id: string) => sheetIndexAt(d.sheets, compile(d).layout.get(id)!.at);

/** Nothing new stands on anything else, or outside the frame. */
function clean(d: DiagramFile, was: DiagramFile): void {
  const m = compile(d);
  const old = new Set(was.elements.map((e) => e.id));
  for (const e of d.elements.filter((x) => !old.has(x.id))) {
    const b = symbolBox(m.library.get(e.kind)!, m.layout.get(e.id)!);
    const a = sheetContentArea(d.sheets![on(d, e.id)]);
    expect(b.x1 >= a.x && b.x2 <= a.x + a.w && b.y1 >= a.y && b.y2 <= a.y + a.h, `${e.id} is on the paper`).toBe(true);
    for (const o of d.elements) {
      if (o.id === e.id) continue;
      const c = symbolBox(m.library.get(o.kind)!, m.layout.get(o.id)!);
      expect(b.x1 < c.x2 && c.x1 < b.x2 && b.y1 < c.y2 && c.y1 < b.y2, `${e.id} over ${o.id}`).toBe(false);
    }
  }
}

describe('a full sheet', () => {
  it('has no room, to begin with', () => {
    const d = full();
    expect(addCircuits(d, compile(d), 'B1', rows(1)).failed).toEqual([{ row: 0, why: 'no-room' }]);
  });

  it('on the next paper size: what is there stays, the sheet beside makes way with what is on it', () => {
    const d = full();
    const made = onLargerPaper(d, compile(d), 'B1', (x, m, bus) => {
      const plan = addCircuits(x, m, bus, rows(2));
      return plan.failed.length ? { error: plan.failed[0].why } : plan;
    })!;
    expect(made.paper).toEqual({ id: 'a3', next: true });
    const next = made.done.diagram;
    expect(next.sheets![0]).toEqual({ ...d.sheets![0], paper: 'a3' });
    for (const id of ['G', 'Q1', 'F1', 'L9']) expect(next.layout![id].at).toEqual(d.layout![id].at);
    const [a, b] = next.sheets!.map(sheetRect);
    expect(b.x - (a.x + a.w)).toBeCloseTo(80, -1);
    expect(on(next, 'X')).toBe(1);
    expect(made.done.added).toHaveLength(2);
    clean(next, d);
  });

  it('more than the next size holds: the one that does, and none at the largest', () => {
    const d = full();
    const put = (n: number) => (x: DiagramFile, m: ReturnType<typeof compile>, bus: string) => {
      const plan = addCircuits(x, m, bus, rows(n));
      return plan.failed.length ? { error: plan.failed[0].why } : plan;
    };
    expect(onLargerPaper(d, compile(d), 'B1', put(9))!.paper).toEqual({ id: 'a2', next: false });
    const largest = full('a1', 30);
    expect(onLargerPaper(largest, compile(largest), 'B1', put(1))).toBeNull();
    expect(onNextSheets(largest, compile(largest), 'B1', rows(1))!.pages).toEqual({ numbers: [3], made: true });
  });

  it('on a new sheet: the busbar goes on, numbers and looks as before', () => {
    const d = full();
    const made = onNextSheets(d, compile(d), 'B1', rows(2))!;
    const next = made.done.diagram;
    expect(made.pages).toEqual({ numbers: [3], made: true });
    expect(next.sheets![2]).toMatchObject({ paper: 'a4' });
    expect(next.sheets![2]).not.toHaveProperty('title');
    expect(next.sheets!.slice(0, 2)).toEqual(d.sheets);
    const m = compile(next);
    const bus = next.buses![1];
    expect(bus).toMatchObject({ name: 'DB', params: { Un: 0.4 } });
    expect(sameBar(next, m, 'B1')).toEqual(['B1', bus.id]);
    const devices = made.done.added.map((a) => next.elements.find((e) => e.id === a.deviceId)!);
    expect(devices.map((e) => e.name ?? e.id)).toEqual(['F10', 'F11']);
    expect(devices.every((e) => on(next, e.id) === 2)).toBe(true);
    // As far from the busbar as those on the first sheet, and as far apart.
    const [p, q] = devices.map((e) => next.layout![e.id].at);
    expect(p[1] - bus.layout!.at[1]).toBe(330 - 250);
    expect(q[0] - p[0]).toBe(100);
    clean(next, d);
    expect(m.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
  });

  it('supply and loads are counted across the two', () => {
    const d = full();
    const before = supplyPath(d, compile(d), 'B1').routes[0].levels.find((l) => l.id === 'Q1')!;
    const made = onNextSheets(d, compile(d), 'B1', rows(2))!;
    const [next, m] = [made.done.diagram, compile(made.done.diagram)];
    const [{ loadId, deviceId }] = made.done.added;
    const levels = supplyPath(next, m, loadId).routes[0].levels;
    expect(levels.map((l) => l.id)).toEqual(expect.arrayContaining(['Q1', deviceId]));
    const q1 = levels.find((l) => l.id === 'Q1')!;
    expect(q1.total).toBe(before.total + 2);
    expect(q1.amps!).toBeGreaterThan(before.amps!);
    // Sized as on the first: 400 V, 3 kW.
    expect(next.elements.find((e) => e.id === deviceId)!.params!.In).toBeGreaterThan(0);
    expect(supplyIndex(next, m).kvAt(next.buses![1].id)).toBe(0.4);
    // The connectors are no circuit of their own.
    expect(listCircuits(next, m)).toHaveLength(9 + 2);
    const more = onNextSheets(next, m, 'B1', Array.from({ length: 4 }, () => ({ kind: 'load', kw: 11 })))!;
    expect(more.pages).toEqual({ numbers: [3], made: false });
    const bus = next.buses![1].id;
    expect(overloadAbove(more.done.diagram, compile(more.done.diagram), bus)?.switchId).toBe('Q1');
  });

  it('a long list: this sheet first, then as many as it takes, none left out', () => {
    const d = full('a4', 7);
    const made = onNextSheets(d, compile(d), 'B1', rows(24))!;
    expect(made.done.added.map((a) => a.row)).toEqual(rows(24).map((_, i) => i));
    expect(made.pages!.numbers.length).toBeGreaterThan(1);
    const next = made.done.diagram;
    expect(on(next, made.done.added[0].deviceId)).toBe(0);
    const names = made.done.added.map((a) => { const e = next.elements.find((x) => x.id === a.deviceId)!; return e.name ?? e.id; });
    expect(new Set(names).size).toBe(24);
    expect(names.at(-1)).toBe('F31');
    clean(next, d);
  });

  it('without sheets there is nothing to go on on', () => {
    const { sheets: _sheets, ...d } = full();
    expect(onNextSheets(d, compile(d), 'B1', rows(1))).toBeNull();
    expect(onLargerPaper(d, compile(d), 'B1', () => ({ error: 'no-room' }))).toBeNull();
  });
});

describe('residual current where there was no room', () => {
  const touched: CircuitRow[] = [{ kind: 'socket-outlet', kw: 2 }, { kind: 'ev-charger', kw: 11 }, { kind: 'load', kw: 3 }];
  const seen = (d: DiagramFile, ids: string[]) => ids.map((id) => { const e = d.elements.find((x) => x.id === id)!; return [e.params!.IDn, e.params!.rcdType]; });
  const usual = [[30, 'A'], [30, 'B'], [undefined, undefined]];

  it('sockets and chargers get theirs on larger paper and on a new sheet', () => {
    const d = full();
    const wide = onLargerPaper(d, compile(d), 'B1', (x, m, bus) => {
      const plan = addCircuits(x, m, bus, touched);
      return plan.failed.length ? { error: plan.failed[0].why } : plan;
    })!.done;
    expect(seen(wide.diagram, wide.added.map((a) => a.deviceId))).toEqual(usual);
    const { done } = onNextSheets(d, compile(d), 'B1', touched)!;
    expect(seen(done.diagram, done.added.map((a) => a.deviceId))).toEqual(usual);
    expect(done.added.map((a) => a.usual)).toEqual([{ mA: 30, type: 'A' }, { mA: 30, type: 'B' }, undefined]);
    // One added there later goes by the same, and a plain load not by its neighbour.
    const bus = done.diagram.buses![1].id;
    const later = addCircuits(done.diagram, compile(done.diagram), bus, touched);
    expect(seen(later.diagram, later.added.map((a) => a.deviceId))).toEqual(usual);
  });

  it('a main device that protects the first sheet protects the next', () => {
    const plain = full();
    const d: DiagramFile = { ...plain, elements: plain.elements.map((e) => (e.id === 'Q1' ? { ...e, kind: 'rcd-4p', params: { In: 40, IDn: 30, rcdType: 'A' } } : e)), wires: plain.wires!.map((w) => (w.id === 'w1' ? { ...w, ends: ['G.t_bottom', 'Q1.t1'] } : w)) };
    const { done } = onNextSheets(d, compile(d), 'B1', touched)!;
    const m = compile(done.diagram);
    const bus = done.diagram.buses![1].id;
    expect(coveredAbove(supplyIndex(done.diagram, m), bus)?.id).toBe('Q1');
    expect(done.added.some((a) => a.usual)).toBe(false);
    const later = addCircuits(done.diagram, m, bus, touched);
    expect(later.added.some((a) => a.usual)).toBe(false);
  });
});

describe('cable text', () => {
  const printed = (d: DiagramFile, wire: string) => d.wires!.find((w) => w.id === wire)!.labelParams;
  it('new ones have it as those beside them do', () => {
    const quiet = full('a4', 4);
    const add = (d: DiagramFile) => { const p = addCircuits(d, compile(d), 'B1', [{ kind: 'load', kw: 3, metres: 10 }]); return printed(p.diagram, p.added[0].wireId); };
    expect(add(quiet)).toEqual([]);
    const shown = { ...quiet, wires: quiet.wires!.map((w) => (w.params ? { ...w, labelParams: ['size'] } : w)) };
    expect(add(shown)).toBeUndefined();
    // None of them has a cable: nothing to go by.
    const bare = { ...quiet, wires: quiet.wires!.map(({ params: _p, ...w }) => w) };
    expect(add(bare)).toBeUndefined();
  });
});

describe('the plus', () => {
  const free = (d: DiagramFile, id = 'B1') => {
    const m = compile(d);
    const spot = feederSpots(d, m).find((s) => s.id === id)!;
    const [x, y] = spot.mark ?? spot.at;
    const area = sheetContentArea(d.sheets![0]);
    expect(x - 10 >= area.x && x + 10 <= area.x + area.w).toBe(true);
    expect(obstaclesOf(d, m).texts.filter((o) => o.x1 < x + 10 && o.x2 > x - 10 && o.y1 < y + 10 && o.y2 > y - 10)).toEqual([]);
    return spot;
  };
  it('on a full busbar: inside the frame, not on a text', () => {
    expect(free(full()).full).toBe(true);
    expect(free(full('a4', 4)).full).toBeUndefined();
  });
  it('not on the name of a tie behind the end', () => {
    const d = full('a4', 4);
    d.buses!.push({ id: 'B2', name: 'DB II', params: { Un: 0.4 }, layout: { at: [700, 250], span: 340 } });
    d.elements.push({ id: 'QF3', kind: 'breaker', name: 'QF3', params: { In: 630 } });
    d.layout!.QF3 = { at: [495, 250], rot: 90 };
    d.wires!.push({ id: 't1', ends: ['B1', 'QF3.t2'] }, { id: 't2', ends: ['QF3.t1', 'B2'] });
    free(d);
  });
});
