/**
 * Ratings declared after drawings were in the field: a drawing prints one only
 * once it is filled in, and an older file that carries the same name for its
 * own reasons looks as it did.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { compile, keepWireRoutes, LIBRARY } from '../../src/compiler';
import { checkHealth } from '../../src/health';
import { labelLines } from '../../src/lib/element-labels';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import { formatParamValueAuto } from '../../src/lib/power-units';
import type { DiagramFile, Element, SymbolStandard } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = useEditorStore.getState;
const svg = (d: DiagramFile) => buildExportSvg(compile(d), { title: 't' });
const texts = (d: DiagramFile) => [...svg(d).matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]).filter((s) => s !== '~');

/** Values nobody ever saw on the drawing. */
const OLD: DiagramFile = {
  version: '1',
  elements: [
    { id: 'T1', kind: 'transformer-2w', params: { S: 0.63, ratio: '10/0.4kV', uk: 6, vectorGroup: 'Dyn11' } },
    { id: 'L1', kind: 'grid-source', name: 'Grid 10 kV', params: { Un: 400, Isc: '25 kA' } },
    { id: 'QF1', kind: 'breaker', params: { In: 160 } },
  ],
  buses: [{ id: 'B1', name: 'LV', showName: true, params: { Un: 0.4, In: 1000 }, layout: { at: [0, 0], span: 300 } }],
  wires: [{ id: 'w', ends: ['T1.t2', 'B1'], label: 'W1', params: { cable: 'YJV', size: '4x95' } }],
  layout: { T1: { at: [0, -100] }, L1: { at: [0, -400] }, QF1: { at: [60, 100] } },
};
const SHOWN = ['Grid 10 kV', '10/0.4kV', '160A', '630kVA', 'LV · 0.4kV', 'QF1', 'T1', 'W1'].sort();
const el = (id: string) => S().diagram.elements.find((e) => e.id === id)!;

beforeEach(() => S().setDiagram(structuredClone(OLD)));

describe('an older file with values under the new names', () => {
  it('shows none of them, opened or edited elsewhere', () => {
    expect(texts(OLD).sort()).toEqual(SHOWN);
    S().updateElement('QF1', { note: 'x' });
    expect(texts(S().diagram).sort()).toEqual(SHOWN);
  });

  it('is not told that they contradict its names', () => {
    expect(checkHealth(OLD, compile(OLD)).issues.filter((i) => i.code === 'label-mismatch')).toEqual([]);
  });

  it('keeps them off a copy', () => {
    S().setSelection(['T1', 'L1', 'QF1', 'B1']);
    S().copySelection();
    S().pasteClipboard();
    expect(texts(S().diagram)).toHaveLength(2 * SHOWN.length);
    expect(S().diagram.wires).toHaveLength(2);
    expect(S().diagram.wires![1].params).toEqual({ cable: 'YJV', size: '4x95' });
  });

  it('keeps them off when a host puts it in place of the open drawing', () => {
    S().setDiagram({ version: '1', elements: [{ id: 'T1', kind: 'transformer-2w', params: { uk: 4 } }] });
    S().dispatch(() => keepWireRoutes(structuredClone(OLD)));
    expect(texts(S().diagram).sort()).toEqual(SHOWN);
  });

  it('prints the one that is filled in, and undo takes it off', () => {
    S().updateElement('T1', { params: { ...el('T1').params, uk: 6.5 } });
    expect(texts(S().diagram)).toContain('uk=6.5%');
    expect(texts(S().diagram)).not.toContain('Dyn11');
    S().undo();
    expect(S().diagram).toEqual(OLD);
  });
});

describe('filling a rating in', () => {
  it('prints it whoever does it: a new device, a busbar, a wire', () => {
    S().dispatch((d) => ({
      ...d,
      elements: [...d.elements, { id: 'F1', kind: 'fuse', params: { In: 63, fuseClass: 'gG', Icn: 50 } }],
      buses: d.buses!.map((b) => ({ ...b, params: { ...b.params, In: 1250, Icw: 50 } })),
      wires: d.wires!.map((w) => ({ ...w, params: { cable: 'YJV22', size: '4×95' } })),
    }));
    const t = texts(S().diagram);
    expect(t).toEqual(expect.arrayContaining(['63A', 'gG', '50kA', 'LV · 0.4kV · 1250A · Icw=50kA', 'W1', 'YJV22 4×95 mm²']));
  });

  it('prints nothing for an empty one', () => {
    S().updateElement('T1', { params: { S: 0.63, uk: '', vectorGroup: '' } });
    expect(labelLines(S().internal.elements.get('T1')!, 'all')).toEqual(['T1', '630kVA']);
  });

  it('respects a list the edit writes itself', () => {
    S().updateElement('T1', { params: { uk: 4 }, labelParams: [] });
    expect(labelLines(S().internal.elements.get('T1')!, 'all')).toEqual(['T1']);
  });

  it('leaves the amps of a busbar out when its name says them', () => {
    const named = (name: string) => {
      const b = { ...OLD.buses![0], name, params: { In: 400 }, labelParams: ['In'] };
      return texts({ version: '1', elements: [], buses: [b] });
    };
    expect(named('Main 400 A')).toEqual(['Main 400 A']);
    expect(named('Main 65kA')).toEqual(['Main 65kA · 400A']);
    expect(named('Bus A')).toEqual(['Bus A · 400A']);
  });

  it('survives a change of device where the new one has the rating too', () => {
    S().changeKind('QF1', 'load-switch');
    expect(labelLines(S().internal.elements.get('QF1')!, 'all')).toEqual(['QF1', '160A']);
  });

  it('is the same in SVG and DXF', () => {
    S().updateElement('T1', { params: { uk: 4, vectorGroup: 'Dyn5' } });
    const dxf = buildExportDxf(S().internal, { title: 't' });
    for (const line of ['uk=4%', 'Dyn5']) {
      expect(texts(S().diagram)).toContain(line);
      expect(dxf).toContain(line);
    }
  });
});

describe('the cable of a wire', () => {
  const cabled = () => S().dispatch((d) => ({ ...d, wires: d.wires!.map((w) => ({ ...w, params: { cable: 'NYY', size: '4x16' } })) }));

  it('stays on both halves when the wire is tapped', () => {
    cabled();
    S().connectWire({ onWire: S().diagram.wires![0].id, at: [0, -40] }, { junctionAt: [80, -40] });
    const halves = S().diagram.wires!.filter((w) => w.params);
    expect(halves).toHaveLength(2);
    expect(halves.every((w) => w.labelParams?.length === 2)).toBe(true);
  });

  it('stands on the other side of a level run than the label, which stays', () => {
    const d: DiagramFile = {
      version: '1',
      elements: [],
      junctions: [{ id: 'J1', layout: { at: [0, 0] } }, { id: 'J2', layout: { at: [200, 0] } }],
      wires: [{ id: 'w', ends: ['J1', 'J2'], label: 'W1', params: { size: '4x16 mm²' }, labelParams: ['size'] }],
    };
    const ys = [...svg(d).matchAll(/<text x="[^"]+" y="([^"]+)"[^>]*>(?:W1|4x16 mm²)</g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(2);
    expect(ys[0]).toBe(-8);
    expect(ys[1]).toBeGreaterThan(5);
  });
});

describe('wording', () => {
  const lines = (e: Omit<Element, 'id'>, standard?: SymbolStandard) => {
    const m = compile({
      version: '1',
      ...(standard ? { meta: { symbolStandard: standard } } : {}),
      elements: [{ id: 'X', ...e, labelParams: Object.keys(e.params ?? {}) }],
    });
    return labelLines(m.elements.get('X')!, 'all').slice(1);
  };

  it.each<[string, Element['params'], string[], string[]]>([
    ['grid-source', { Un: 0.48, Sk: 500, Isc: 25 }, ['0.48kV', 'Sk=500MVA', 'Ik=25kA'], ['480V', '500MVAsc', 'Isc=25kA']],
    ['grid-source', { Sk: 0.5 }, ['Sk=0.5MVA'], ['0.5MVAsc']],
    ['transformer-2w', { uk: 5.75, vectorGroup: 'Dyn11' }, ['uk=5.75%', 'Dyn11'], ['5.75%Z', 'Dyn11']],
    ['transformer-3w', { S: 40, Uk12: 10.5 }, ['40MVA', 'uk12=10.5%'], ['40MVA', '10.5%Z H-X']],
    ['genset', { S: 1250, cosphi: 0.8 }, ['1250kVA', 'cosφ=0.8'], ['1250kVA', '0.8PF']],
    ['async-motor', { P: 15, In: 28 }, ['15kW', '28A'], ['15kW', '28A FLA']],
    ['async-motor', { hp: 20 }, ['20HP'], ['20HP']],
    ['async-motor', { hp: 0.3333 }, ['1/3HP'], ['1/3HP']],
    ['async-motor', { hp: 0.4 }, ['0.4HP'], ['0.4HP']],
    ['ct', { ratio: '400/5A', accuracy: '5P20', burden: 15 }, ['400/5A', '5P20', '15VA'], ['400/5A', '5P20', '15VA']],
    ['fuse', { In: 60, ulFuseClass: 'J' }, ['60A', 'Class J'], ['60A', 'Class J']],
    ['fuse', { fuseClass: 'gG' }, ['gG'], ['gG']],
    ['fuse', { ulFuseClass: 'Class RK1' }, ['Class RK1'], ['Class RK1']],
    ['breaker', { In: 300, frame: 400 }, ['300A', 'Frame 400A'], ['300A', '400AF']],
    ['contactor', { nemaSize: '2' }, ['Size 2'], ['Size 2']],
    ['contactor', { nemaSize: 'NEMA 1' }, ['NEMA 1'], ['NEMA 1']],
    ['ct', { ansiBurden: 'B-0.5' }, ['B-0.5'], ['B-0.5']],
    [
      'arrester',
      { spdType: '1+2', Uc: 385, Inom: 20, Imax: 40, Iimp: 12.5, Up: 0.7 },
      ['T1+2', 'Uc=385V', 'In=20kA', 'Imax=40kA', 'Iimp=12.5kA', 'Up=0.7kV'],
      ['T1+2', 'Uc=385V', 'In=20kA', 'Imax=40kA', 'Iimp=12.5kA', 'Up=0.7kV'],
    ],
    [
      'arrester',
      { ulType: '2', MCOV: 320, surgePerPhase: 200, VPR: 700, SCCR: 200 },
      ['Type 2', 'MCOV=320V', '200kA/phase', 'VPR=700V', '200kA SCCR'],
      ['Type 2', 'MCOV=320V', '200kA/phase', 'VPR=700V', '200kA SCCR'],
    ],
    ['arrester', { dutyVoltage: 10, MCOV: 8400 }, ['10kV duty cycle', 'MCOV=8.4kV'], ['10kV duty cycle', 'MCOV=8.4kV']],
  ])('%s %o', (kind, params, iec, ansi) => {
    expect(lines({ kind, params })).toEqual(iec);
    expect(lines({ kind, params }, 'ansi')).toEqual(ansi);
  });

  it('a wire: type and size the IEC way, size and type the American way', () => {
    const cable = (params: Element['params'], standard: SymbolStandard) =>
      [
        ...compile({
          version: '1',
          meta: { symbolStandard: standard },
          elements: [],
          junctions: [{ id: 'J1', layout: { at: [0, 0] } }, { id: 'J2', layout: { at: [90, 0] } }],
          wires: [{ id: 'w', ends: ['J1', 'J2'], params, labelParams: ['cable', 'size'] }],
        }).wireRenders.values(),
      ][0].cable;
    expect(cable({ cable: 'NYY-J', size: '5x16 mm²' }, 'iec')).toBe('NYY-J 5x16 mm²');
    expect(cable({ size: '95mm²' }, 'iec')).toBe('95mm²');
    expect(cable({ size: '2 AWG' }, 'iec')).toBe('2 AWG');
    expect(cable({ cable: 'THHN', size: '3#4/0 AWG' }, 'ansi')).toBe('3#4/0 AWG THHN');
  });

  it('units step up and down only where they read better', () => {
    expect(formatParamValueAuto(2500, 'kVA')).toBe('2500kVA');
    expect(formatParamValueAuto(25_000, 'kVA')).toBe('25MVA');
    expect(formatParamValueAuto(400, 'V')).toBe('400V');
    expect(formatParamValueAuto(12_000, 'V')).toBe('12kV');
    expect(formatParamValueAuto(0.48, 'kV')).toBe('480V');
  });
});

it('no new rating starts with a value', () => {
  for (const e of LIBRARY.values()) {
    for (const p of e.params ?? []) if (p.showOnCanvas === 'listed') expect(p.default).toBeUndefined();
  }
});

it('a motor in horsepower counts in the load totals', () => {
  const d: DiagramFile = {
    version: '1',
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'M1', kind: 'async-motor', params: { hp: 100 }, labelParams: ['hp'] },
    ],
    buses: [{ id: 'B1', layout: { at: [0, 0], span: 200 } }],
    wires: [{ id: 'a', ends: ['G.t_bottom', 'B1'] }, { id: 'b', ends: ['B1', 'M1.t2'] }],
  };
  const load = checkHealth(d, compile(d)).loads.find((l) => l.targetId === 'B1')!;
  expect(load.known).toBe(1);
  expect(load.knownKW).toBeCloseTo(74.57, 2);
  // In an older file nobody has seen it: no load figure appears either.
  delete d.elements[1].labelParams;
  expect(checkHealth(d, compile(d)).loads.find((l) => l.targetId === 'B1')!.known).toBe(0);
});

describe('the type of a residual current device', () => {
  it('goes behind its current, only where it is listed', () => {
    const d = (listed: boolean): DiagramFile => ({
      version: '1',
      elements: [{ id: 'F1', kind: 'gfci-breaker', params: { In: 16, tripCurve: 'C', IDn: 30, rcdType: 'B' }, ...(listed ? { labelParams: ['rcdType'] } : {}) }],
      layout: { F1: { at: [100, 100] } },
    });
    expect(JSON.stringify(svg(d(true)))).toContain('30mA B');
    expect(buildExportDxf(compile(d(true)), { title: 't' })).toContain('30mA B');
    expect(JSON.stringify(svg(d(false)))).not.toContain('30mA B');
  });
});
