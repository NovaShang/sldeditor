/**
 * Switching a drawing between IEC and ANSI changes symbols and notation, never
 * what a rating claims, and every device calls its ratings by its own names.
 *
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/compiler';
import { libTextIn, paramName } from '../../src/i18n/library';
import type { DiagramFile, LibraryParamField, SymbolStandard } from '../../src/model';
import { withSizeUnit } from '../../src/model/wire-params';
import { sameQuantity } from '../../src/lib/power-units';
import { useEditorStore } from '../../src/store';
import { buildExportSvg } from '../../src/lib/export-image';

const S = useEditorStore.getState;
const en = (key: string, fallback?: string) => libTextIn('en', key, fallback);
const name = (kind: string, f: { name: string; label?: string }, std?: SymbolStandard) => paramName(en, kind, f, std);
const standard = (std: SymbolStandard) => S().dispatch((d) => ({ ...d, meta: { ...d.meta, symbolStandard: std } }));
const texts = () => [...buildExportSvg(S().internal, { title: 't' }).matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((m) => m[1]);

describe('names', () => {
  it('a name shared by devices stands for one thing', () => {
    const byKey = new Map<string, { kind: string; field: LibraryParamField }[]>();
    for (const e of LIBRARY.values()) {
      for (const f of e.params ?? []) byKey.set(f.name, [...(byKey.get(f.name) ?? []), { kind: e.id, field: f }]);
    }
    const wrong: string[] = [];
    for (const [key, uses] of byKey) {
      for (const std of ['iec', 'ansi'] as const) {
        const shared = [`param.${key}.ansi`, `param.${key}`].map((k) => en(k, '')).filter(Boolean);
        const taking = uses.filter((u) => shared.includes(name(u.kind, u.field, std)));
        // A voltage is one whether it is stored as text or as a number.
        const odd = taking.find((u) => (u.field.type !== taking[0].field.type && key !== 'Un') || (!!u.field.unit && !!taking[0].field.unit && !sameQuantity(u.field.unit, taking[0].field.unit)));
        if (odd) wrong.push(`${std} ${key}: ${taking[0].kind} and ${odd.kind}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the American names that are one device\'s own', () => {
    const of = (kind: string, key: string) => name(kind, LIBRARY.get(kind)!.params!.find((p) => p.name === key)!, 'ansi');
    for (const kind of ['relay-coil', 'time-relay']) expect(of(kind, 'Uc')).toBe('Coil voltage');
    expect(of('arrester', 'Uc')).toBe('Max. continuous voltage (Uc)');
    expect(of('arrester', 'MCOV')).toContain('(MCOV)');
    for (const kind of ['async-motor', 'motor-3ph']) expect(of(kind, 'In')).toBe('Full-load current, nameplate (FLA)');
    for (const kind of ['breaker', 'contactor', 'vfd', 'busbar']) expect(of(kind, 'In')).toBe('Rated current');
    for (const [kind, key] of [['breaker', 'Icu'], ['breaker-3p', 'Icu'], ['fuse', 'Icn'], ['mcb-1pn', 'Icn']]) expect(of(kind, key)).toBe('Interrupting rating');
    expect(of('motor-breaker-3p', 'Ir')).toBe('Current setting');
  });

  it('a symbol of the user\'s own keeps its own', () => {
    for (const std of [undefined, 'ansi'] as const) {
      expect(name('my-pump', { name: 'P', label: 'Pressure' }, std)).toBe('Pressure');
      expect(name('my-pump', { name: 'Un' }, std)).toBe('Un');
    }
  });
});

describe('ratings of one standard', () => {
  it('print the same on both, for every device', () => {
    for (const e of LIBRARY.values()) {
      for (const f of (e.params ?? []).filter((p) => p.standard)) {
        expect(f.ansi, `${e.id} ${f.name}`).toBeUndefined();
      }
    }
  });

  it('no mark of a test is put on a value by switching', () => {
    S().setDiagram({
      version: '1',
      elements: [
        { id: 'F1', kind: 'arrester', params: { spdType: '1+2', Uc: 385, Up: 1.5, Imax: 40 }, labelParams: ['spdType', 'Uc', 'Up', 'Imax'] },
        { id: 'FU1', kind: 'fuse', params: { fuseClass: 'gG' }, labelParams: ['fuseClass'] },
      ],
      buses: [{ id: 'B1', name: 'LV', showName: true, params: { Icw: 50 }, labelParams: ['Icw'], layout: { at: [0, 200], span: 200 } }],
      layout: { F1: { at: [0, 0] }, FU1: { at: [150, 0] } },
    });
    const iec = texts().sort();
    standard('ansi');
    expect(texts().filter((t) => t !== '~').sort()).toEqual(iec.filter((t) => t !== '~'));
  });
});

describe('the unit of a cross-section', () => {
  it.each<[string, string, string]>([
    ['2', '2 mm²', '2 AWG'],
    ['4/0', '4/0 AWG', '4/0 AWG'],
    ['3#4/0', '3#4/0', '3#4/0'],
    ['3#500', '3#500 kcmil', '3#500 kcmil'],
    ['(3) 4/0', '(3) 4/0 AWG', '(3) 4/0 AWG'],
    ['250', '250 mm²', '250 kcmil'],
    ['3×95+1×50', '3×95+1×50 mm²', '3×95+1×50 mm²'],
    ['4G16', '4G16 mm²', '4G16 AWG'],
    ['4×(3×1×240)', '4×(3×1×240) mm²', '4×(3×1×240) mm²'],
    ['3x2.5', '3x2.5 mm²', '3x2.5 mm²'],
    ['50 mm2', '50 mm²', '50 mm²'],
    ['500 kcmil', '500 kcmil', '500 kcmil'],
    ['see list', 'see list', 'see list'],
    ['2 sets of 3#500', '2 sets of 3#500 kcmil', '2 sets of 3#500 kcmil'],
    ['2 sets 500', '2 sets 500 mm²', '2 sets 500 kcmil'],
    ['2 sets of 3#4/0', '2 sets of 3#4/0', '2 sets of 3#4/0'],
    ['(2) 3/C 4/0', '(2) 3/C 4/0 AWG', '(2) 3/C 4/0 AWG'],
    ['3/C 250', '3/C 250', '3/C 250 kcmil'],
    ['3/C #2', '3/C #2', '3/C #2'],
    ['3-1/C 500', '3-1/C 500', '3-1/C 500 kcmil'],
    ['3C-10', '3C-10', '3C-10 AWG'],
    ['3#250+1#4', '3#250+1#4', '3#250+1#4'],
    ['3#500+1#250', '3#500+1#250 kcmil', '3#500+1#250 kcmil'],
    ['3×25+1×16', '3×25+1×16 mm²', '3×25+1×16 mm²'],
    ['3×95/50', '3×95/50 mm²', '3×95/50 mm²'],
    ['100', '100 mm²', '100'],
    ['630', '630 mm²', '630'],
    ['4 parallel 500', '4 parallel 500', '4 parallel 500'],
    ['2 or 4', '2 or 4', '2 or 4'],
  ])('%s', (text, iec, ansi) => {
    expect(withSizeUnit(text, 'iec')).toBe(iec);
    expect(withSizeUnit(text, 'ansi')).toBe(ansi);
    // Once it has a unit it keeps that one.
    if (iec !== text) expect(withSizeUnit(iec, 'ansi')).toBe(iec);
    if (ansi !== text) expect(withSizeUnit(ansi, 'iec')).toBe(ansi);
  });

  const doc = (std: SymbolStandard, params: Record<string, string>, labelParams?: string[]): DiagramFile => ({
    version: '1',
    meta: { symbolStandard: std },
    elements: [],
    junctions: [{ id: 'J1', layout: { at: [0, 0] } }, { id: 'J2', layout: { at: [200, 0] } }],
    wires: [{ id: 'w', ends: ['J1', 'J2'], params, labelParams }],
  });
  const cable = () => S().internal.wireRenders.get('w')!.cable;

  it('is stored when entered and stays on the other standard', () => {
    S().setDiagram(doc('ansi', {}));
    S().updateWire('w', { params: { cable: 'THHN', size: '2' } });
    expect(S().diagram.wires![0].params!.size).toBe('2 AWG');
    expect(cable()).toBe('2 AWG THHN');
    standard('iec');
    expect(cable()).toBe('THHN 2 AWG');
  });

  it('one without a certain unit stays without, on both standards', () => {
    S().setDiagram(doc('ansi', {}));
    S().updateWire('w', { params: { size: '100' } });
    for (const std of ['iec', 'ansi', 'iec'] as const) {
      standard(std);
      expect(cable()).toBe('100');
    }
    S().connectWire({ onWire: 'w', at: [100, 0] }, { junctionAt: [100, 80] });
    const sizes = S().diagram.wires!.map((w) => w.params?.size).filter(Boolean);
    expect(sizes).toEqual(['100', '100']);
  });

  it('a value nobody has seen is left as it is', () => {
    S().setDiagram(doc('ansi', { size: '2' }));
    standard('iec');
    expect(S().diagram.wires![0].params).toEqual({ size: '2' });
    expect(cable()).toBeUndefined();
  });
});

describe('volts on an ANSI drawing', () => {
  const bus = (): DiagramFile => ({
    version: '1',
    meta: { symbolStandard: 'ansi' },
    elements: [{ id: 'QF1', kind: 'breaker', params: { poles: '3P+N' } }],
    buses: [{ id: 'B1', name: 'MDP', showName: true, params: { Un: 0.48 }, layout: { at: [0, 0], span: 200 } }],
    layout: { QF1: { at: [0, 100] } },
  });

  it('an older bus reads as it did until its voltage is entered', () => {
    S().setDiagram(bus());
    expect(texts()).toContain('MDP · 0.48kV');
    S().dispatch((d) => ({ ...d, buses: d.buses!.map((b) => ({ ...b, note: 'x' })) }));
    expect(texts()).toContain('MDP · 0.48kV');
    S().dispatch((d) => ({ ...d, buses: d.buses!.map((b) => ({ ...b, params: { Un: 0.208 } })) }));
    expect(texts()).toContain('MDP · 208V');
    S().undo();
    expect(texts()).toContain('MDP · 0.48kV');
  });

  it('its copy reads the same', () => {
    S().setDiagram(bus());
    S().setSelection(['B1', 'QF1']);
    S().copySelection();
    S().pasteClipboard();
    expect(texts().filter((t) => t.includes('0.48kV'))).toHaveLength(2);
    expect(texts().filter((t) => t === '3P+NP')).toHaveLength(2);
  });

  it('a new bus and poles with a neutral', () => {
    S().setDiagram({ version: '1', meta: { symbolStandard: 'ansi' }, elements: [] });
    S().dispatch((d) => ({ ...d, elements: bus().elements, buses: bus().buses }));
    expect(texts()).toEqual(expect.arrayContaining(['MDP · 480V', '3P+N']));
  });
});
