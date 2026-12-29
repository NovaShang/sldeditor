import { describe, expect, it } from 'vitest';
import { lookThrough } from '../../src/components/handin/items';
import { compile } from '../../src/compiler';
import { t } from '../../src/i18n';
import { materialList } from '../../src/lib/material-list';
import { addCircuits, boardSupply, type CircuitRow } from '../../src/lib/add-circuits';
import { elementLabelBoxes, labelLines } from '../../src/lib/element-labels';
import { listCircuits } from '../../src/lib/circuit-list';
import { residualOpen, usualResidual, withResidual } from '../../src/lib/residual';
import { supplyIndex } from '../../src/lib/supply-graph';
import type { DiagramFile, Element } from '../../src/model';

/** Supply, main device, busbar and one circuit. */
function board({ main = 'breaker', mainParams = {}, device = 'breaker', load = 'socket-outlet', kv = 0.4, ansi = false, between = false }: { main?: string; mainParams?: object; device?: string; load?: string; kv?: number; ansi?: boolean; between?: boolean } = {}): DiagramFile {
  return {
    version: '1',
    meta: ansi ? { symbolStandard: 'ansi' } : {},
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'Q0', kind: main, name: 'Q0', params: { In: 63, poles: 4, ...mainParams } },
      { id: 'F1', kind: device, name: 'F1', params: { In: 16, tripCurve: 'C', poles: 1, phase: 'L1', Icu: 6, frame: 63 }, autoParams: ['In'], state: { open: true } },
      ...(between ? [{ id: 'R1', kind: 'rcd', name: 'R1', params: { In: 40, IDn: 30, rcdType: 'A' } }] : []),
      { id: 'X1', kind: load, name: 'Row', params: { P: load === 'load' ? 0.002 : 2 } },
    ],
    buses: [{ id: 'B1', name: 'DB-1', params: { Un: kv }, layout: { at: [600, 200], span: 1000 } }],
    wires: [
      { id: 'w1', ends: ['G.t_bottom', 'Q0.t1'] },
      { id: 'w2', ends: ['Q0.t2', 'B1'] },
      { id: 'w3', ends: ['B1', 'F1.t1'] },
      ...(between ? [{ id: 'w4', ends: ['F1.t2', 'R1.t1'] }, { id: 'w5', ends: ['R1.t2', load === 'socket-outlet' ? 'X1.t1' : 'X1.t_top'], params: { size: '3G2.5', length: 12 } }] : [{ id: 'w4', ends: ['F1.t2', load === 'socket-outlet' ? 'X1.t1' : 'X1.t_top'], params: { size: '3G2.5', length: 12 } }]),
    ],
    layout: { G: { at: [150, 40] }, Q0: { at: [150, 120] }, F1: { at: [220, 260] }, ...(between ? { R1: { at: [220, 340] } } : {}), X1: { at: [220, 460] } },
  } as unknown as DiagramFile;
}
const add = (d: DiagramFile, ...rows: CircuitRow[]) => {
  const made = addCircuits(d, compile(d), 'B1', rows);
  return made.added.map((a) => made.diagram.elements.find((e) => e.id === a.deviceId)!);
};
const open = (d: DiagramFile) => {
  const m = compile(d);
  return residualOpen(d, m, (id) => boardSupply(supplyIndex(d, m), id)).length;
};
const change = (d: DiagramFile, want: Parameters<typeof withResidual>[3]) => {
  const m = compile(d);
  return withResidual(d, m, listCircuits(d, m)[0], want);
};
const at = (d: DiagramFile, id: string): Element | undefined => d.elements.find((e) => e.id === id);

describe('a new circuit', () => {
  it('sockets get 30 mA type A, chargers type B, others nothing', () => {
    const [a, b, c] = add(board({ load: 'load' }), { kind: 'socket-outlet', kw: 2 }, { kind: 'ev-charger', kw: 11 }, { kind: 'async-motor', kw: 4 });
    expect(a).toMatchObject({ kind: 'gfci-breaker', params: { IDn: 30, rcdType: 'A' }, autoParams: expect.arrayContaining(['In', 'IDn', 'rcdType']) });
    expect(b).toMatchObject({ kind: 'gfci-breaker', params: { IDn: 30, rcdType: 'B' } });
    expect(c).toMatchObject({ kind: 'breaker' });
    expect(c.params!.IDn).toBeUndefined();
  });
  it('one added later beside it does not go by it', () => {
    const d = board({ load: 'load' });
    const first = addCircuits(d, compile(d), 'B1', [{ kind: 'socket-outlet', kw: 2 }]).diagram;
    expect(add(first, { kind: 'async-motor', kw: 4 })[0].kind).toBe('breaker');
  });
  it.each<[string, Parameters<typeof board>[0], CircuitRow]>([
    ['on an ANSI drawing', { ansi: true, kv: 0.208 }, { kind: 'socket-outlet', kw: 1 }],
    ['at another voltage', { kv: 0.69 }, { kind: 'socket-outlet', kw: 1 }],
    ['where the voltage is not known', { kv: undefined as unknown as number }, { kind: 'socket-outlet', kw: 1 }],
    ['where 30 mA above covers it', { main: 'rcd', mainParams: { IDn: 30 } }, { kind: 'ev-charger', kw: 7 }],
    ['when the row says none', {}, { kind: 'ev-charger', kw: 7, rcd: { none: true } }],
    ['when it could not be read', {}, { kind: 'ev-charger', kw: 7, rcd: {} }],
    ['a DC charger', {}, { kind: 'ev-charger', kw: 150 }],
    ['an outlet above 32 A', {}, { kind: 'socket-outlet', kw: 30 }],
  ])('none %s', (_, on, row) => {
    const d = board({ load: 'load', ...on });
    if (on?.kv === undefined && on && 'kv' in on) delete d.buses![0].params;
    expect(add(d, row)[0]).toMatchObject({ kind: 'breaker' });
  });
  it('300 mA above is for fire: it gets its own', () => {
    expect(add(board({ load: 'load', main: 'rcd', mainParams: { IDn: 300 } }), { kind: 'socket-outlet', kw: 2 })[0].params).toMatchObject({ IDn: 30 });
  });
  it('is asked for by the kind alone', () => {
    expect(usualResidual('heater', { kv: 0.4, high: false, dc: false }, false)).toBeUndefined();
  });
});

describe('changed on the card', () => {
  it('a breaker becomes one that has it, and back, with everything else as it was', () => {
    const d = board();
    const m = compile(d);
    const on = change(d, { mA: 30, type: 'B' });
    expect(at(on, 'F1')).toMatchObject({ kind: 'gfci-breaker', name: 'F1', params: { In: 16, tripCurve: 'C', poles: 1, phase: 'L1', Icn: 6, frame: 63, IDn: 30, rcdType: 'B' }, autoParams: ['In'], state: { open: true } });
    expect([on.wires, on.layout]).toEqual([d.wires, d.layout]);
    // Its pins are where they were.
    const pins = (x: ReturnType<typeof compile>) => ['F1.t1', 'F1.t2'].map((p) => x.terminals.get(p as never)!.world);
    expect(pins(compile(on))).toEqual(pins(m));
    const off = change(on, null);
    expect({ ...at(off, 'F1'), labelParams: undefined }).toEqual({ ...at(d, 'F1'), labelParams: undefined });
    expect(off.meta?.healthDismissed).toEqual(['rcd:F1']);
    expect(change(off, { mA: 30 }).meta?.healthDismissed).toBeUndefined();
  });
  it('the RCD that is drawn takes the values, and is taken out of the line', () => {
    const d = board({ between: true });
    const on = change(d, { mA: 100, type: 'F' });
    expect(at(on, 'R1')!.params).toMatchObject({ IDn: 100, rcdType: 'F', In: 40 });
    expect(at(on, 'F1')!.kind).toBe('breaker');
    const off = change(d, null);
    expect(at(off, 'R1')).toBeUndefined();
    const m = compile(off);
    const [c] = listCircuits(off, m);
    expect(c.loadIds).toEqual(['X1']);
    expect(c.device?.id).toBe('F1');
  });
  it('a fuse stays one', () => {
    const d = board({ device: 'fuse' });
    expect(change(d, { mA: 30 })).toBe(d);
    // But it can be decided to leave it.
    expect(open(change(d, null))).toBe(open(d));
  });
  it('is one line of the material list', () => {
    const d = change(board(), { mA: 30, type: 'A' });
    const rows = materialList(d, compile(d)).filter((r) => r.ids.includes('F1'));
    expect(rows.map((r) => [r.kind, r.count, r.spec])).toEqual([['gfci-breaker', 1, 'C16 30mA A 6kA 1P']]);
  });
});

describe('the type on the drawing', () => {
  const lines = (d: DiagramFile, id: string) => {
    const re = compile(d).elements.get(id)!;
    return labelLines(re, 'all').slice(1);
  };
  const rcd = (params: object, more: object = {}, ansi = false) => {
    const d = board({ device: 'gfci-breaker', ansi });
    Object.assign(at(d, 'F1')!, { params: { In: 16, tripCurve: 'C', ...params }, autoParams: undefined, ...more });
    return d;
  };
  it('stands behind the current, in one line', () => {
    const [id] = [add(board({ load: 'load' }), { kind: 'ev-charger', kw: 11 })[0]];
    expect(id.labelParams).toContain('rcdType');
    expect(lines(change(board(), { mA: 30, type: 'B' }), 'F1')).toEqual(['C16', '30mA B', '6kA', '1P']);
    expect(lines(change(board(), { mA: 100 }), 'F1')).toContain('100mA');
    // Nothing to stand behind.
    expect(lines(rcd({ rcdType: 'F' }, { labelParams: ['rcdType'] }), 'F1')).toEqual(['C16', 'Type F']);
  });
  it('one that was in an older file is not printed until it is chosen, also when it is the same', () => {
    const d = rcd({ IDn: 30, rcdType: 'A' });
    expect(lines(d, 'F1')).toEqual(['C16', '30mA']);
    expect(lines(change(d, { mA: 30, type: 'A' }), 'F1')).toEqual(['C16', '30mA A']);
  });
  it('an American drawing keeps its lines', () => {
    expect(lines(rcd({ IDn: 30, rcdType: 'A' }, { labelParams: ['rcdType'] }, true), 'F1')).toEqual(['C16', '30mA', 'Type A']);
    expect(lines(change(board({ ansi: true }), { mA: 30 }), 'F1')).toContain('30mA');
  });
  it('is asked for in one quiet line, not on American drawings', () => {
    const item = (d: DiagramFile) => lookThrough(d, compile(d), { t, libT: (_k, fallback) => fallback, locale: 'en' } as Parameters<typeof lookThrough>[2]).items.find((i) => i.id === 'missing:rcdType');
    expect(item(rcd({ IDn: 30 }))).toMatchObject({ quiet: true, unmarked: true, ones: [{ ids: ['F1'] }] });
    expect(item(rcd({ IDn: 30, rcdType: 'A' }))).toBeUndefined();
    expect(item(rcd({ IDn: 30 }, {}, true))).toBeUndefined();
  });
  it('has its place among the neighbours', () => {
    let d = board({ load: 'load' });
    for (let i = 0; i < 4; i++) d = addCircuits(d, compile(d), 'B1', [{ kind: 'ev-charger', kw: 7, name: 'Charger' }]).diagram;
    const m = compile(d);
    const boxes = [...elementLabelBoxes(m, {})];
    for (const [a, x] of boxes) for (const [b, y] of boxes) {
      if (a < b) expect([a, b, Math.min(x.x2, y.x2) > Math.max(x.x1, y.x1) && Math.min(x.y2, y.y2) > Math.max(x.y1, y.y1)]).toEqual([a, b, false]);
    }
  });
});

describe('what an older drawing leaves open', () => {
  it('sockets and chargers without a word', () => {
    expect([open(board()), open(board({ load: 'ev-charger' })), open(board({ load: 'load' }))]).toEqual([1, 1, 0]);
  });
  it('"none" is an answer', () => {
    const listed = (d: DiagramFile) => {
      const look = lookThrough(d, compile(d), { t, libT: (_k, fallback) => fallback, locale: 'en' } as Parameters<typeof lookThrough>[2]);
      return look.items.some((i) => i.id === 'missing:rcd');
    };
    expect([listed(board()), listed(change(board(), null))]).toEqual([true, false]);
  });
  it('not on ANSI drawings, with one in the circuit or any above', () => {
    expect([open(board({ ansi: true, kv: 0.208 })), open(board({ between: true })), open(board({ main: 'rcd', mainParams: { IDn: 300 } })), open(board({ main: 'rcd' }))]).toEqual([0, 0, 0, 0]);
  });
});
