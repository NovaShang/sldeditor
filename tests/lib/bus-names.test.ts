/** Busbar names on a single-line diagram: shown when the bus asks for it,
 *  absent (and changing nothing) when the document predates the setting.
 *
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import { placeBusNames } from '../../src/lib/circuit-marks';
import type { Bus, DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const doc = (bus: Partial<Bus>, circuit = false): DiagramFile => ({
  version: '1',
  meta: circuit ? { diagramType: 'circuit' } : undefined,
  elements: [{ id: 'QF1', kind: 'breaker' }],
  buses: [{ id: 'B1', name: 'Main LV', params: { Un: 0.4 }, layout: { at: [200, 100], span: 400 }, ...bus }],
  wires: [{ id: 'w', ends: ['B1', 'QF1.t1'] }],
  layout: { QF1: { at: [200, 160] } },
});

describe('busbar names', () => {
  it('prints name and voltage in SVG and DXF when shown', async () => {
    const m = compile(doc({ showName: true }));
    const [n] = placeBusNames(m, 7);
    expect(n.text).toContain('Main LV');
    expect(n.text).toMatch(/0[.]4|400/);
    expect(buildExportSvg(m)).toContain(n.text);
    expect(await buildExportDxf(m)).toContain('Main LV');
  });

  it('says nothing on a bus from before the setting', () => {
    expect(placeBusNames(compile(doc({})), 7)).toEqual([]);
    expect(buildExportSvg(compile(doc({})))).not.toContain('Main LV');
  });

  it('leaves the voltage out in names-only mode, and everything with labels off', () => {
    const m = compile(doc({ showName: true }));
    expect(placeBusNames(m, 7, 'id')[0].text).toBe('Main LV');
    expect(buildExportSvg(m, { labelMode: 'off' })).not.toContain('Main LV');
  });

  it('can be hidden on a circuit diagram, where names show by default', () => {
    expect(placeBusNames(compile(doc({}, true)), 7)).toHaveLength(1);
    expect(placeBusNames(compile(doc({ showName: false }, true)), 7)).toEqual([]);
  });

  it('moves out of the way of what already stands at the start of the bar', () => {
    const free = placeBusNames(compile(doc({ showName: true })), 7)[0];
    const d = doc({ showName: true });
    d.elements.push({ id: 'QF2', kind: 'breaker', name: 'Incomer' });
    d.layout!.QF2 = { at: [free.x + 8, free.y - 4] };
    const moved = placeBusNames(compile(d), 7)[0];
    expect([moved.x, moved.y]).not.toEqual([free.x, free.y]);
  });
});

describe('the voltage beside the name', () => {
  const text = (name: string) => placeBusNames(compile(doc({ showName: true, name, params: { Un: 10 } })), 7)[0].text;
  it.each([
    'Bus 10 kV', 'Bus 10kv', 'Bus 10-kV', '480 V', '480VAC', '480Y/277V', 'DC 750 Vdc', 'Шина 10 кВ', '0,4 кВ', 'Секция 400 В',
    '10‑кВ', '10千伏母线', '主母线 380伏', 'شين 10 كيلوفولت', '20 کیلوولت', "פס 22 ק\"ו",
  ])('is not printed twice: %s', (name) => expect(text(name)).toBe(name));
  it.each(['Bus 1', 'Feeder 100 kVA', 'ТП 100 кВА', 'Секция 2 в щите', 'V1 main', '2 vertical bars'])('is printed: %s', (name) =>
    expect(text(name)).toBe(`${name} · 10kV`),
  );
});

describe('a new busbar', () => {
  beforeEach(() => useEditorStore.getState().setDiagram({ version: '1', elements: [] }));
  it('shows its name on a single-line diagram', () => {
    useEditorStore.getState().addBus([0, 0], 200);
    expect(useEditorStore.getState().diagram.buses?.[0].showName).toBe(true);
  });
});
