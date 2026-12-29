/**
 * Health check. Every rule is tested twice: once on the drawing it exists to
 * catch, once on the legitimate drawing it must NOT flag — the second half is
 * what the 2026-10-24 evaluation on real user drawings was about (target:
 * ≤ 10% false alarms among warnings).
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { checkHealth, parseRatio, sameVoltageLevel } from '../../src/health';
import { formatLoad } from '../../src/health/present';
import type { DiagramFile } from '../../src/model';

const run = (d: DiagramFile) => checkHealth(d, compile(d));
const codes = (d: DiagramFile, sev?: string) =>
  run(d)
    .issues.filter((i) => !sev || i.severity === sev)
    .map((i) => `${i.code}:${i.targets[0] ?? ''}`)
    .sort();

/** grid → QF1 → bus B1 → QF2 → load L1 (P in MW on the generic load). */
const radial = (extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'G', kind: 'grid-source' },
    { id: 'QF1', kind: 'breaker' },
    { id: 'QF2', kind: 'breaker' },
    { id: 'L1', kind: 'load', params: { P: 0.09 } },
  ],
  buses: [{ id: 'B1', params: { Un: 0.4 } }],
  wires: [
    { id: 'w1', ends: ['G.t_bottom', 'QF1.t1'] },
    { id: 'w2', ends: ['QF1.t2', 'B1'] },
    { id: 'w3', ends: ['B1', 'QF2.t1'] },
    { id: 'w4', ends: ['QF2.t2', 'L1.t_top'] },
  ],
  layout: {
    G: { at: [0, 0] }, QF1: { at: [0, 60] }, QF2: { at: [0, 160] }, L1: { at: [0, 240] },
  },
  ...extra,
  // Routed round obstacles, as a drawing made today: the crossings have their
  // own tests.
  meta: { wireRouting: 'around', ...extra.meta },
});

describe('a clean radial drawing', () => {
  it('raises nothing', () => {
    expect(codes(radial())).toEqual([]);
  });

  it('adds up the load behind the bus', () => {
    const l = run(radial()).loads.find((x) => x.targetId === 'B1')!;
    expect(l.knownKW).toBeCloseTo(90);
    expect(l.known).toBe(1);
    expect(l.total).toBe(1);
  });
});

describe('wiring', () => {
  it('flags a device with nothing attached', () => {
    const d = radial();
    d.elements.push({ id: 'QF9', kind: 'breaker' });
    expect(codes(d, 'warning')).toContain('unwired:QF9');
  });

  it('says which bus an unwired device is sitting on', () => {
    const d = radial();
    d.elements.push({ id: 'QF9', kind: 'breaker' });
    d.layout = { ...d.layout, QF9: { at: [300, 100] } };
    const pin = compile(d).terminals.get('QF9.t1')!.world;
    d.buses!.push({ id: 'B9', layout: { at: [pin[0], pin[1]], span: 80 } });
    const issue = run(d).issues.find((i) => i.id === 'unwired:QF9')!;
    expect(issue.data?.touching).toBe('B9');
  });

  it('does not flag relays, meters, CTs or earth placed without a wire', () => {
    const d = radial();
    d.elements.push(
      { id: 'R1', kind: 'overcurrent-relay' },
      { id: 'A1', kind: 'ammeter' },
      { id: 'CT1', kind: 'ct' },
      { id: 'E1', kind: 'earth' },
    );
    expect(codes(d, 'warning')).toEqual([]);
  });

  it('treats a feeder drawn to a breaker and no further as a note', () => {
    const d = radial();
    d.wires = d.wires!.filter((w) => w.id !== 'w4');
    d.elements = d.elements.filter((e) => e.id !== 'L1');
    expect(codes(d, 'warning')).toEqual([]);
    expect(codes(d, 'info')).toContain('feeder-end:QF2');
  });

  it('calls out a wire that ends on top of a terminal without joining it', () => {
    const d = radial();
    // QF2.t2 sits at (0, 180); a wire from L1 stops at a junction there.
    d.junctions = [{ id: 'J1', layout: { at: [0, 180] } }];
    d.wires = [...d.wires!.filter((w) => w.id !== 'w4'), { id: 'w5', ends: ['J1', 'L1.t_top'] }];
    expect(codes(d, 'warning')).toContain('looks-joined:J1');
    // …and names the pin it sits on, for the panel's one-click Connect.
    expect(run(d).issues.find((i) => i.id === 'looks-joined:J1')!.data?.joins).toBe('QF2.t2');
  });

  it('only notes a wire end in open space (an incoming or outgoing line)', () => {
    const d = radial();
    d.junctions = [{ id: 'J2', layout: { at: [400, -200] } }];
    d.wires = [...d.wires!, { id: 'w6', ends: ['J2', 'B1'] }];
    expect(codes(d, 'warning')).toEqual([]);
    expect(codes(d, 'info')).toContain('dangling-wire:J2');
  });

  it('skips an unwired neutral or earth bar', () => {
    const d = radial({ buses: [{ id: 'B1', params: { Un: 0.4 } }, { id: 'BN', name: 'N' }, { id: 'BX' }] });
    expect(codes(d, 'warning')).toEqual(['unwired:BX']);
  });
});

describe('supply', () => {
  it('reports a cut-off branch as one unsupplied group', () => {
    const d = radial();
    d.elements.push({ id: 'QF3', kind: 'breaker' }, { id: 'L2', kind: 'load' });
    d.wires!.push({ id: 'w7', ends: ['QF3.t2', 'L2.t_top'] });
    const r = run(d).issues.filter((i) => i.code === 'unsupplied');
    expect(r).toHaveLength(1);
    expect(r[0].targets).toEqual(['L2', 'QF3']);
  });

  it('carries supply through control contacts to the loads behind them', () => {
    const d = radial();
    d.elements.push({ id: 'S1', kind: 'push-button' }, { id: 'L2', kind: 'load' });
    d.wires!.push({ id: 'w7', ends: ['B1', 'S1.t1'] }, { id: 'w8', ends: ['S1.t2', 'L2.t_top'] });
    expect(codes(d, 'warning')).toEqual([]);
  });

  it('reports a supply that feeds nothing once, on the supply', () => {
    const d = radial();
    d.wires = d.wires!.filter((w) => w.id !== 'w1');
    d.elements.push({ id: 'E', kind: 'earth' });
    d.wires.push({ id: 'w0', ends: ['G.t_bottom', 'E.t1'] });
    expect(codes(d, 'warning')).toEqual(['supply-disconnected:G']);
  });

  it('does not call a protective-earth network tied to an earth electrode unsupplied', () => {
    // PE bar fed from a PE continuation, bonded to an electrode: never energised.
    const d = radial();
    d.elements.push(
      { id: 'E1', kind: 'earth' },
      { id: 'X1', kind: 'continuation-in', name: 'PE' },
      { id: 'X2', kind: 'continuation-out', name: 'PE' },
      { id: 'X3', kind: 'terminal' },
    );
    d.buses!.push({ id: 'BPE', name: 'PE bar' });
    d.wires!.push(
      { id: 'p1', ends: ['X1.t1', 'BPE'] },
      { id: 'p2', ends: ['BPE', 'E1.t1'] },
      { id: 'p3', ends: ['BPE', 'X2.t1'] },
      { id: 'p4', ends: ['BPE', 'X3.t_top'] },
    );
    expect(codes(d, 'warning')).toEqual([]);
  });

  it('treats an earth-named network as earth even without an electrode symbol', () => {
    const d = radial();
    d.elements.push(
      { id: 'X1', kind: 'continuation-in', name: 'cabin PE' },
      { id: 'X2', kind: 'continuation-out', name: 'cabin PE' },
    );
    d.buses!.push({ id: 'BPE', name: 'Main earthing terminal' });
    d.wires!.push({ id: 'p1', ends: ['X1.t1', 'BPE'] }, { id: 'p2', ends: ['BPE', 'X2.t1'] });
    expect(codes(d, 'warning')).toEqual([]);
  });

  it('still flags a load whose only connection is the earth network', () => {
    const d = radial();
    d.elements.push({ id: 'E1', kind: 'earth' }, { id: 'L9', kind: 'load' });
    d.buses!.push({ id: 'BPE', name: 'PE' });
    d.wires!.push({ id: 'p1', ends: ['BPE', 'E1.t1'] }, { id: 'p2', ends: ['BPE', 'L9.t_top'] });
    const r = run(d).issues.filter((i) => i.code === 'unsupplied');
    expect(r).toHaveLength(1);
    expect(r[0].targets).toEqual(['L9']);
  });

  it('a large earth network does not read as a disconnected supply', () => {
    const d = radial();
    d.elements.push({ id: 'E1', kind: 'earth' });
    d.buses!.push({ id: 'BPE', name: 'PE' });
    d.wires!.push({ id: 'p0', ends: ['BPE', 'E1.t1'] });
    for (let i = 0; i < 8; i++) {
      d.elements.push({ id: `X${i}`, kind: 'continuation-out', name: `PE-${i}` });
      d.wires!.push({ id: `px${i}`, ends: ['BPE', `X${i}.t1`] });
    }
    expect(codes(d, 'warning')).toEqual([]);
  });

  it('without any supply symbol, gives one note and no island warnings', () => {
    const d = radial();
    d.elements = d.elements.filter((e) => e.id !== 'G');
    d.wires = d.wires!.filter((w) => w.id !== 'w1');
    expect(codes(d, 'warning')).toEqual([]);
    expect(codes(d, 'info')).toContain('no-origin:');
  });
});

describe('voltage', () => {
  it('flags two voltage levels joined without a transformer', () => {
    const d = radial({ buses: [{ id: 'B1', params: { Un: 0.4 } }, { id: 'B2', params: { Un: 10 } }] });
    d.wires!.push({ id: 'w9', ends: ['B1', 'B2'] });
    expect(codes(d, 'error')).toEqual(['voltage-mix:B1']);
  });

  it('accepts 230 V and 400 V on one network, and 380/400/415 V as one level', () => {
    expect(sameVoltageLevel(0.23, 0.4)).toBe(true);
    expect(sameVoltageLevel(0.38, 0.415)).toBe(true);
    expect(sameVoltageLevel(0.4, 10)).toBe(false);
  });

  it('accepts levels separated by a transformer, and checks its ratio', () => {
    const base = (ratio: string): DiagramFile => ({
      version: '1',
      elements: [
        { id: 'G', kind: 'grid-source' },
        { id: 'T1', kind: 'transformer-2w', params: { S: 1, ratio } },
      ],
      buses: [{ id: 'HV', params: { Un: 10 } }, { id: 'LV', params: { Un: 0.4 } }],
      wires: [
        { id: 'a', ends: ['G.t_bottom', 'HV'] },
        { id: 'b', ends: ['HV', 'T1.t1'] },
        { id: 'c', ends: ['T1.t2', 'LV'] },
      ],
    });
    expect(codes(base('10/0.4'))).toEqual([]);
    expect(codes(base('10kV/400V'))).toEqual([]);
    expect(codes(base('35/10.5'))).toEqual(['ratio-mismatch:T1']);
  });

  it('reads unit-less ratios as kV or V, whichever fits', () => {
    expect(parseRatio('10/0.4')).toEqual([10, 0.4]);
    expect(parseRatio('11000/415')).toEqual([11, 0.415]);
    const d: DiagramFile = {
      version: '1',
      elements: [{ id: 'G', kind: 'grid-source' }, { id: 'T1', kind: 'transformer-2w', params: { ratio: '380/220' } }],
      buses: [{ id: 'A', params: { Un: 0.38 } }, { id: 'B', params: { Un: 0.22 } }],
      wires: [{ id: 'a', ends: ['G.t_bottom', 'A'] }, { id: 'b', ends: ['A', 'T1.t1'] }, { id: 'c', ends: ['T1.t2', 'B'] }],
    };
    expect(codes(d)).toEqual([]);
  });
});

describe('labels', () => {
  const named = (name: string, params: Record<string, number>, kind = 'breaker') => {
    const d = radial();
    d.elements = d.elements.map((e) => (e.id === 'QF2' ? { ...e, kind, name, params } : e));
    return codes(d, 'warning');
  };

  it('flags a rating in the name that disagrees with the parameter', () => {
    expect(named('QF2 30A', { In: 200 })).toEqual(['label-mismatch:QF2']);
  });

  it('never reads amps against breaking capacity, or a model code as a rating', () => {
    // (63 A in front of the fixture's 90 kW is a finding of its own.)
    expect(named('Main 4P 63A', { In: 63, Icu: 10 })).not.toContain('label-mismatch:QF2');
    expect(named('A-3AH05（R23-05A）', { In: 630 })).toEqual([]);
  });

  it('reads decimal commas and leaves multiplied figures alone', () => {
    const d = radial();
    d.elements = d.elements.map((e) => (e.id === 'L1' ? { ...e, name: 'CNC - 15,5 kW', params: { P: 0.0155 } } : e));
    expect(codes(d, 'warning')).toEqual([]);
    d.elements = d.elements.map((e) => (e.id === 'L1' ? { ...e, name: '16×150kW racks', params: { P: 2.4 } } : e));
    expect(codes(d, 'warning')).toEqual([]);
  });
});

describe('load roll-up', () => {
  const withTx = (S: number, loadsMW: (number | undefined)[]): DiagramFile => ({
    version: '1',
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'T1', kind: 'transformer-2w', params: { S } },
      ...loadsMW.map((p, i) => ({ id: `L${i}`, kind: 'load', ...(p === undefined ? {} : { params: { P: p } }) })),
    ],
    buses: [{ id: 'LV', params: { Un: 0.4 } }],
    wires: [
      { id: 'a', ends: ['G.t_bottom', 'T1.t1'] },
      { id: 'b', ends: ['T1.t2', 'LV'] },
      ...loadsMW.map((_, i) => ({ id: `l${i}`, ends: ['LV', `L${i}.t_top`] as [string, string] })),
    ],
  });

  it('gives transformer loading, honest about unknown loads', () => {
    const t = run(withTx(1, [0.27, undefined, 0.18])).loads.find((l) => l.targetId === 'T1')!;
    expect(t.known).toBe(2);
    expect(t.total).toBe(3);
    expect(t.loadingPct).toBeCloseTo(50); // 450 kW / 0.9 = 500 kVA of 1000
  });

  it('warns only past 125% of the rating; a little over is a note', () => {
    expect(codes(withTx(1, [1.08]), 'warning')).toEqual([]); // 1200 kVA = 120%
    expect(codes(withTx(1, [1.08]), 'info')).toContain('overload:T1');
    expect(codes(withTx(1, [1.35]), 'warning')).toEqual(['overload:T1']); // 150%
  });

  it('transformers one above the other are not parallel, with a PV array on the lowest board either', () => {
    const d = withTx(1, [0.27]);
    d.elements.push(
      { id: 'T9', kind: 'transformer-2w', params: { S: 0.1 } },
      { id: 'L9', kind: 'load', params: { P: 0.045 } },
      { id: 'PV', kind: 'pv' },
    );
    d.buses!.push({ id: 'LV2' });
    d.wires!.push(
      { id: 'a9', ends: ['LV', 'T9.t1'] }, { id: 'b9', ends: ['T9.t2', 'LV2'] },
      { id: 'c9', ends: ['LV2', 'L9.t_top'] }, { id: 'p9', ends: ['PV.t_bottom', 'LV2'] },
    );
    const of = (id: string) => run(d).loads.find((l) => l.targetId === id)!;
    expect(of('T1')).not.toHaveProperty('parallelWith');
    expect(of('T9')).not.toHaveProperty('parallelWith');
    expect(of('T1').knownKVA).toBeCloseTo(350);
    expect(of('T9').loadingPct).toBeCloseTo(50);
  });

  it('shares a board between parallel transformers by rating', () => {
    const d = withTx(1, [0.27, 0.27, 0.36]); // 900 kW → 1000 kVA
    d.elements.push({ id: 'T2', kind: 'transformer-2w', params: { S: 0.5 } });
    d.wires!.push({ id: 'a2', ends: ['G.t_bottom', 'T2.t1'] }, { id: 'b2', ends: ['T2.t2', 'LV'] });
    const r = run(d);
    const t1 = r.loads.find((l) => l.targetId === 'T1')!;
    const t2 = r.loads.find((l) => l.targetId === 'T2')!;
    // 1000 kVA over 1500 kVA of transformers: both at 67%, not 100% and 200%.
    expect(t1.loadingPct).toBeCloseTo(66.67, 1);
    expect(t2.loadingPct).toBeCloseTo(66.67, 1);
    expect(t1.knownKVA + t2.knownKVA).toBeCloseTo(1000);
    expect(t1.parallelWith).toEqual(['T2']);
    expect(r.issues.filter((i) => i.code === 'overload')).toEqual([]);
  });

  it('reads the new kW rating on motors, and legacy MW values on them too', () => {
    const d = withTx(1, []);
    d.elements.push({ id: 'M1', kind: 'async-motor', params: { P: 7.5 } }, { id: 'M2', kind: 'async-motor', params: { P: 0.0075 } });
    d.wires!.push({ id: 'm1', ends: ['LV', 'M1.t1'] }, { id: 'm2', ends: ['LV', 'M2.t1'] });
    expect(run(d).loads.find((l) => l.targetId === 'LV')!.knownKW).toBeCloseTo(15);
  });
});

describe('dismissal', () => {
  it('marks issues the user called intentional', () => {
    const d = radial();
    d.elements.push({ id: 'QF9', kind: 'breaker' });
    d.meta = { healthDismissed: ['unwired:QF9'] };
    expect(run(d).issues.find((i) => i.id === 'unwired:QF9')!.dismissed).toBe(true);
  });
});

describe('rated current against the load behind it', () => {
  /** QF2 at `In`, feeding `loads`, at `Un` kV. */
  const feeder = (In: number | undefined, loads: DiagramFile['elements'], Un = 0.4): DiagramFile => {
    const d = radial();
    return {
      ...d,
      elements: [
        ...d.elements.filter((e) => e.id !== 'L1' && e.id !== 'QF2'),
        { id: 'QF2', kind: 'breaker', ...(In ? { params: { In } } : {}) },
        ...loads,
      ],
      buses: [{ id: 'B1', ...(Un ? { params: { Un } } : {}) }],
      wires: [
        ...d.wires!.filter((w) => w.id !== 'w4'),
        ...loads.map((l) => ({ id: `x${l.id}`, ends: ['QF2.t2', `${l.id}.${l.kind === 'async-motor' ? 't1' : l.kind === 'panelboard' ? 't_in' : 't_top'}`] as [`${string}.${string}`, `${string}.${string}`] })),
      ],
    };
  };
  const motor = (P: number) => ({ id: 'M1', kind: 'async-motor', params: { P } });
  const found = (d: DiagramFile) => run(d).issues.find((i) => i.code === 'rating-below-load');

  it('a 32 A breaker in front of a 90 kW motor', () => {
    const issue = found(feeder(32, [motor(90)]))!;
    expect(issue).toMatchObject({ severity: 'warning', targets: ['QF2', 'M1'] });
    expect(issue.data).toMatchObject({ rating: 32, load: 130, kw: 90, a: 0.4 });
    expect(run(feeder(32, [motor(90)])).ratings).toEqual({ compared: 1, total: 2 });
  });

  it('reads the least the load can draw: 15 kW on 32 A, and 20 kW, pass', () => {
    expect(found(feeder(32, [motor(15)]))).toBeUndefined();
    expect(found(feeder(32, [motor(20)]))).toBeUndefined();
    // A drive in between would keep its reactive current off the breaker.
    expect(found(feeder(32, [{ ...motor(20), params: { P: 20, cosphi: 0.8 } }]))).toBeUndefined();
  });

  it('stays silent where the voltage may be to neutral, and on a board\'s installed total', () => {
    expect(found(feeder(25, [motor(11)], 0.23))).toBeUndefined();
    expect(found(feeder(63, [{ id: 'DB1', kind: 'panelboard', params: { P: 60 } }]))).toBeUndefined();
  });

  it('does not add loads up: which run together is not on the drawing', () => {
    const loads = [1, 2, 3, 4].map((n) => ({ id: `L${n}`, kind: 'load', params: { P: 0.015 } }));
    expect(found(feeder(32, loads))).toBeUndefined();
  });

  it('says nothing where a figure is missing', () => {
    for (const d of [feeder(undefined, [motor(90)]), feeder(32, [motor(90)], 0), feeder(32, [{ id: 'M1', kind: 'async-motor' }])]) {
      expect(found(d)).toBeUndefined();
      expect(run(d).ratings.compared).toBe(0);
    }
  });

  it('a load fed from two sides is nobody\'s alone', () => {
    const d = feeder(32, [motor(90)]);
    d.elements.push({ id: 'G2', kind: 'genset' }, { id: 'QF3', kind: 'breaker', params: { In: 250 } });
    d.wires!.push({ id: 'g1', ends: ['G2.t_out', 'QF3.t1'] }, { id: 'g2', ends: ['QF3.t2', 'M1.t1'] });
    expect(found(d)).toBeUndefined();
  });

  it('follows the load through a transformer, at the breaker\'s own voltage', () => {
    // 500 kW behind a 10 kV breaker: 29 A there, 722 A below.
    const d = feeder(32, [], 10);
    d.elements.push({ id: 'T1', kind: 'transformer-2w' }, { id: 'L1', kind: 'load', params: { P: 0.5 } });
    d.buses!.push({ id: 'B2', params: { Un: 0.4 } });
    d.wires!.push(
      { id: 't1', ends: ['QF2.t2', 'T1.t1'] },
      { id: 't2', ends: ['T1.t2', 'B2'] },
      { id: 't3', ends: ['B2', 'L1.t_top'] },
    );
    expect(found(d)).toBeUndefined();
    expect(run(d).ratings.compared).toBe(1);
  });
});

describe('DC device on an AC side', () => {
  const pcs = (pin: string, extra: DiagramFile['elements'] = [], wires: DiagramFile['wires'] = []): DiagramFile => ({
    version: '1',
    elements: [{ id: 'PCS1', kind: 'converter-bidir' }, { id: 'BAT1', kind: 'battery' }, ...extra],
    wires: extra.length ? wires : [{ id: 'w', ends: ['BAT1.t_left', `PCS1.${pin}`] }],
  });
  it('a battery on the AC pin, also through a fuse', () => {
    expect(codes(pcs('t_ac'))).toContain('dc-on-ac:BAT1');
    const viaFuse = pcs('', [{ id: 'F1', kind: 'fuse' }], [
      { id: 'a', ends: ['BAT1.t_left', 'F1.t1'] },
      { id: 'b', ends: ['F1.t2', 'PCS1.t_ac'] },
    ]);
    expect(codes(viaFuse)).toContain('dc-on-ac:BAT1');
  });
  it('the DC pin is right, and a unit hung on an AC board is left alone', () => {
    expect(codes(pcs('t_dc')).join()).not.toContain('dc-on-ac');
    const board = pcs('', [{ id: 'PV1', kind: 'pv' }], [
      { id: 'a', ends: ['BAT1.t_left', 'B1'] },
      { id: 'b', ends: ['PCS1.t_ac', 'B1'] },
    ]);
    board.buses = [{ id: 'B1' }];
    expect(codes(board).join()).not.toContain('dc-on-ac');
  });
});

describe('formatLoad', () => {
  it('keeps the half kilowatt of a small load', () => {
    expect([5.5, 0.25, 9.96, 12.4, 0].map(formatLoad)).toEqual(['5.5', '0.3', '10', '12', '0']);
  });
});

describe('a board fed from another sheet', () => {
  const board = (fedFrom?: string): DiagramFile => ({
    version: '1',
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'F1', kind: 'breaker' },
      { id: 'P1', kind: 'panelboard' },
      { id: 'Q2', kind: 'breaker', ...(fedFrom ? { fedFrom } : {}) },
      { id: 'F2', kind: 'breaker' },
      { id: 'L2', kind: 'load' },
    ],
    buses: [{ id: 'B1' }, { id: 'B2' }],
    wires: [['G.t_bottom', 'B1'], ['B1', 'F1.t1'], ['F1.t2', 'P1.t_in'], ['Q2.t2', 'B2'], ['B2', 'F2.t1'], ['F2.t2', 'L2.t_top']].map((ends, i) => ({ id: `w${i}`, ends: ends as [string, string] })),
  });
  it('is supplied once it is linked, and its open top is no loose end', () => {
    expect(codes(board()).join()).toMatch(/unsupplied:|supply-disconnected:/);
    const linked = codes(board('F1')).join();
    expect(linked).not.toMatch(/unsupplied|supply-disconnected|feeder-end|open-side/);
    expect(codes(board('gone')).join()).toMatch(/unsupplied:|supply-disconnected:/);
  });
});
