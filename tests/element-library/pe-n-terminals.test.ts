/**
 * PE / N connection points (`LibraryEntry.auxTerminals`).
 *
 * The need: on PV systems and distribution boards people want to wire the
 * protective earth and the neutral of inverters, boards, meters, chargers and
 * loads to an earth electrode / PE bar / N bar, and the symbols had no pin to
 * wire them to. The constraint: on a single-line diagram PE and N are
 * implied, so a drawing that does not use them must not change at all.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { LIBRARY } from '../../src/compiler/library-index';
import { checkHealth } from '../../src/health';
import { placePinLabels } from '../../src/lib/circuit-marks';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import { allTerminals, terminalRole, type DiagramFile } from '../../src/model';

const withAux = [...LIBRARY.values()].filter((e) => e.auxTerminals?.length);

describe('library', () => {
  it('gives the PV / distribution symbols their PE and N pins', () => {
    const pins = Object.fromEntries(
      withAux.map((e) => [e.id, e.auxTerminals!.map((t) => t.id).join(',')]),
    );
    expect(pins).toMatchObject({
      inverter: 't_pe,t_n',
      'converter-bidir': 't_pe,t_n',
      panelboard: 't_pe,t_n',
      'ev-charger': 't_pe,t_n',
      load: 't_pe,t_n',
      ups: 't_pe,t_n',
      genset: 't_pe,t_n',
      generator: 't_pe,t_n',
      pv: 't_pe',
      mppt: 't_pe',
      'dc-combiner': 't_pe',
      'socket-outlet': 't_pe',
      'energy-meter': 't_n',
      'transformer-2w': 't_n',
    });
  });

  it.each(withAux.map((e) => [e.id, e]))('%s: pins inside the frame, on the convention', (_id, e) => {
    const [x, y, w, h] = e.viewBox.split(' ').map(Number);
    const main = new Set(e.terminals.map((t) => t.id));
    for (const t of e.auxTerminals!) {
      expect(main.has(t.id)).toBe(false);
      expect(t.x).toBeGreaterThanOrEqual(x);
      expect(t.x).toBeLessThanOrEqual(x + w);
      expect(t.y).toBeGreaterThanOrEqual(y);
      expect(t.y).toBeLessThanOrEqual(y + h);
      expect(t).toMatchObject(
        t.role === 'pe'
          ? { id: 't_pe', label: 'PE', orientation: 'e' }
          : { id: 't_n', label: 'N', orientation: 'w' },
      );
    }
    expect(allTerminals(e).map((t) => t.id)).toEqual([
      ...e.terminals.map((t) => t.id),
      ...e.auxTerminals!.map((t) => t.id),
    ]);
    expect(terminalRole(e, 't_pe')).toBe(e.auxTerminals!.find((t) => t.id === 't_pe')?.role);
    expect(terminalRole(e, e.terminals[0].id)).toBeUndefined();
  });

  it('keeps every pre-existing terminal id', () => {
    expect(LIBRARY.get('inverter')!.terminals.map((t) => t.id)).toEqual(['t_dc', 't_ac']);
    expect(LIBRARY.get('load')!.terminals.map((t) => t.id)).toEqual(['t_top']);
    expect(LIBRARY.get('transformer-2w')!.terminals.map((t) => t.id)).toEqual(['t1', 't2']);
  });
});

/**
 * A small grid-tied PV system on a 0.4 kV board: grid → main breaker → bus,
 * PV → inverter → breaker → bus, a sub-board and an EV charger off the bus.
 */
const pvSystem = (): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'G', kind: 'grid-source' },
    { id: 'QF1', kind: 'breaker' },
    { id: 'PV1', kind: 'pv' },
    { id: 'INV1', kind: 'inverter' },
    { id: 'QF2', kind: 'breaker' },
    { id: 'QF3', kind: 'breaker' },
    { id: 'DB1', kind: 'panelboard' },
    { id: 'QF4', kind: 'breaker' },
    { id: 'EV1', kind: 'ev-charger' },
  ],
  buses: [{ id: 'B1', params: { Un: 0.4 } }],
  wires: [
    { id: 'w1', ends: ['G.t_bottom', 'QF1.t1'] },
    { id: 'w2', ends: ['QF1.t2', 'B1'] },
    { id: 'w3', ends: ['PV1.t_dc', 'INV1.t_dc'] },
    { id: 'w4', ends: ['INV1.t_ac', 'QF2.t2'] },
    { id: 'w5', ends: ['QF2.t1', 'B1'] },
    { id: 'w6', ends: ['B1', 'QF3.t1'] },
    { id: 'w7', ends: ['QF3.t2', 'DB1.t_in'] },
    { id: 'w8', ends: ['B1', 'QF4.t1'] },
    { id: 'w9', ends: ['QF4.t2', 'EV1.t_top'] },
  ],
});

/** The same system with every PE to a PE bar + electrode, every N to an N bar. */
const bonded = (): DiagramFile => {
  const d = pvSystem();
  d.elements.push({ id: 'E1', kind: 'earth' });
  d.buses!.push({ id: 'BPE', name: 'PE' }, { id: 'BN', name: 'N' });
  d.wires!.push(
    { id: 'p0', ends: ['BPE', 'E1.t1'] },
    { id: 'p1', ends: ['PV1.t_pe', 'BPE'] },
    { id: 'p2', ends: ['INV1.t_pe', 'BPE'] },
    { id: 'p3', ends: ['DB1.t_pe', 'BPE'] },
    { id: 'p4', ends: ['EV1.t_pe', 'BPE'] },
    { id: 'n1', ends: ['INV1.t_n', 'BN'] },
    { id: 'n2', ends: ['DB1.t_n', 'BN'] },
    { id: 'n3', ends: ['EV1.t_n', 'BN'] },
  );
  return d;
};

describe('compile', () => {
  it('resolves wires to PE / N pins and marks their role', () => {
    const m = compile(bonded());
    expect(m.diagnostics.filter((x) => x.severity === 'error')).toEqual([]);
    expect(m.terminals.get('INV1.t_pe')?.role).toBe('pe');
    expect(m.terminals.get('INV1.t_n')?.role).toBe('n');
    expect(m.terminals.get('INV1.t_ac')?.role).toBeUndefined();
    expect(m.terminalToNode.get('INV1.t_pe')).toBe(m.terminalToNode.get('E1.t1'));
  });

  it('still rejects a PE pin on a symbol that has none, and lists the real ones', () => {
    const d = pvSystem();
    d.wires!.push({ id: 'bad', ends: ['QF1.t_pe', 'B1'] });
    const e = compile(d).diagnostics.find((x) => x.code === 'E003');
    expect(e?.message).toContain('t_pe');
  });

  it('does not let PE / N wiring move the auto-laid-out power drawing', () => {
    const plain = compile(pvSystem());
    const wired = compile(bonded());
    for (const id of ['G', 'QF1', 'PV1', 'INV1', 'QF2', 'QF3', 'DB1', 'QF4', 'EV1']) {
      expect(wired.layout.get(id)?.at, id).toEqual(plain.layout.get(id)?.at);
    }
    expect(wired.buses.get('B1')?.geometry).toEqual(plain.buses.get('B1')?.geometry);
  });
});

describe('health', () => {
  const run = (d: DiagramFile) => checkHealth(d, compile(d));
  const warnings = (d: DiagramFile) =>
    run(d).issues.filter((i) => i.severity !== 'info').map((i) => `${i.code}:${i.targets[0]}`);

  it('a fully bonded PV system raises nothing', () => {
    expect(warnings(pvSystem())).toEqual([]);
    expect(warnings(bonded())).toEqual([]);
  });

  it('the neutral bar is not a supply path', () => {
    // A board whose only wire is its N is not supplied — the N bar every
    // circuit shares must not carry the supply to it.
    const d = bonded();
    d.elements.push({ id: 'DB2', kind: 'panelboard' });
    d.wires!.push({ id: 'n4', ends: ['DB2.t_n', 'BN'] });
    expect(warnings(d)).toEqual(['unwired:DB2']);
  });

  it('a common earth does not join two voltage levels', () => {
    // 0.4 kV board and a 10 kV load, frames on the same PE bar: not a mix.
    const d = bonded();
    d.elements.push({ id: 'QF5', kind: 'breaker' }, { id: 'L10', kind: 'load' }, { id: 'G2', kind: 'grid-source' });
    d.buses!.push({ id: 'B10', params: { Un: 10 } });
    d.wires!.push(
      { id: 'm1', ends: ['G2.t_bottom', 'B10'] },
      { id: 'm2', ends: ['B10', 'QF5.t1'] },
      { id: 'm3', ends: ['QF5.t2', 'L10.t_top'] },
      { id: 'm4', ends: ['L10.t_pe', 'BPE'] },
    );
    expect(warnings(d)).toEqual([]);
  });

  it('the load roll-up does not leak across the PE bar', () => {
    const d = bonded();
    d.elements.find((e) => e.id === 'EV1')!.params = { P: 22 };
    const before = run(pvSystem()).loads.find((l) => l.targetId === 'B1');
    const after = run(d).loads.find((l) => l.targetId === 'B1');
    expect(after?.total).toBe(before?.total);
    expect(run(d).loads.some((l) => l.targetId === 'BPE' || l.targetId === 'BN')).toBe(false);
  });

  it('a transformer neutral earthed through its N pin is not unsupplied', () => {
    const d: DiagramFile = {
      version: '1',
      elements: [
        { id: 'G', kind: 'grid-source' },
        { id: 'T1', kind: 'transformer-2w' },
        { id: 'E1', kind: 'earth' },
        { id: 'L1', kind: 'load' },
      ],
      wires: [
        { id: 'w1', ends: ['G.t_bottom', 'T1.t1'] },
        { id: 'w2', ends: ['T1.t2', 'L1.t_top'] },
        { id: 'w3', ends: ['T1.t_n', 'E1.t1'] },
      ],
    };
    expect(warnings(d)).toEqual([]);
  });
});

describe('rendering', () => {
  it('exports the PE / N wires to SVG and DXF like any other wire', () => {
    const plain = compile(pvSystem());
    const wired = compile(bonded());
    const pe = wired.wireRenders.get('p2')!;
    expect(pe.path.length).toBeGreaterThanOrEqual(2);
    expect(pe.path[0]).toEqual(wired.terminals.get('INV1.t_pe')!.world);
    const polylines = (svg: string) => (svg.match(/<(polyline|path)\b/g) ?? []).length;
    expect(polylines(buildExportSvg(wired))).toBeGreaterThan(polylines(buildExportSvg(plain)));
    const count = (dxf: string) => dxf.split('\n').filter((l) => l.trim() === 'POLYLINE').length;
    expect(count(buildExportDxf(wired)) - count(buildExportDxf(plain))).toBeGreaterThanOrEqual(8);
  });

  it('prints the PE / N designation on a circuit diagram only once wired', () => {
    const d: DiagramFile = {
      version: '1',
      meta: { diagramType: 'circuit' },
      elements: [{ id: 'L1', kind: 'load' }, { id: 'E1', kind: 'earth' }],
      wires: [],
      layout: { L1: { at: [0, 0] }, E1: { at: [60, 60] } },
    };
    expect(placePinLabels(compile(d), 7).map((l) => l.text)).toEqual([]);
    d.wires = [{ id: 'w1', ends: ['L1.t_pe', 'E1.t1'] }];
    expect(placePinLabels(compile(d), 7).map((l) => l.text)).toEqual(['PE']);
  });
});
