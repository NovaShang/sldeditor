/**
 * The material list against counts made by hand: what is drawn twice is bought
 * once, what only looks the same is bought twice, and a length nobody entered
 * is said to be missing.
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { materialTable } from '../../src/components/handin/MaterialList';
import { t } from '../../src/i18n';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { checkHealth } from '../../src/health';
import { isExisting, materialList, sameTagTwice } from '../../src/lib/material-list';
import type { DiagramFile, Element, WireEnd } from '../../src/model';
import { threeLevels } from './supply-drawings';

const list = (d: DiagramFile) => materialList(d, compile(d));
/** "2 breaker 16A 3P: K1 K2", cables by their metres. */
const said = (d: DiagramFile) =>
  list(d).map((r) => {
    const n = r.meters === undefined ? r.count : `${r.meters} m${r.noLength ? ` +${r.noLength}` : ''}`;
    return `${n} ${r.kind}${r.spec ? ` ${r.spec}` : ''}: ${r.names.join(' ')}`;
  });

function drawing(elements: Element[], wires: [string, string, Record<string, string | number>?][] = [], more: Partial<DiagramFile> = {}): DiagramFile {
  return {
    version: '1',
    elements,
    layout: Object.fromEntries(elements.map((e, i) => [e.id, { at: [i * 80, 100] as [number, number] }])),
    wires: wires.map(([a, b, params], i) => ({ id: `w${i}`, ends: [a, b] as [WireEnd, WireEnd], ...(params ? { params } : {}) })),
    ...more,
  };
}
const circuit = (parts: string[]) =>
  drawing(parts.map((p) => {
    const [id, kind, name] = p.split(':');
    return { id, kind, name };
  }), [], { meta: { diagramType: 'circuit' } });

describe('three boards on three sheets', () => {
  // By hand: sheet 1 QH QF1 P1 P7, sheet 2 Q0 W1 W2 W3, sheet 3 K0 K1 K2 are 11 breakers.
  const breakers = [
    '2 breaker 16A 3P: K1 K2',
    '2 breaker 25A 3P: W3 K0',
    '1 breaker 32A 3P: W1',
    '1 breaker 40A 3P: W2',
    '1 breaker 63A 3P: P7',
    '2 breaker 100A 3P: P1 Q0',
    '1 breaker 630A: QF1',
    // The same rating, and at 10 kV another device.
    '1 breaker 630A 10kV: QH',
  ];
  it('counts every sheet, and neither the arrows between them nor the network', () => {
    const rows = said(threeLevels('arrows'));
    expect(rows.filter((r) => / breaker/.test(r))).toEqual(breakers);
    expect(rows.filter((r) => / cable/.test(r))).toEqual(['20 m cable 5G6 mm²: W1', '50 m cable 5G25 mm²: P7']);
    expect(rows.join('\n')).not.toMatch(/continuation|grid|AP5|AP9/);
    expect(list(threeLevels('arrows')).filter((r) => r.kind === 'load').reduce((n, r) => n + r.count, 0)).toBe(5);
    expect(list(threeLevels('arrows')).filter((r) => r.kind === 'bus').reduce((n, r) => n + r.count, 0)).toBe(3);
  });
  it('has the incoming switch of a board that is linked by `fedFrom` as a switch of its own', () => {
    const rows = said(threeLevels('fedFrom'));
    expect(rows.filter((r) => / breaker/.test(r))).toEqual(breakers);
    expect(list(threeLevels('fedFrom')).filter((r) => r.kind === 'panelboard').flatMap((r) => r.names)).toEqual(['Floor 5', 'Kitchen']);
  });
});

describe('an enclosure and what is in it', () => {
  const d = drawing(
    [
      { id: 'a', kind: 'breaker', name: 'F1', params: { In: 16, tripCurve: 'C' } },
      { id: 'b', kind: 'breaker', name: 'F1', params: { In: 16, tripCurve: 'C' } },
      { id: 'c', kind: 'breaker', name: 'F2', params: { In: 16, tripCurve: 'B' } },
      { id: 'l', kind: 'load', name: 'Motor ×4', params: { P: 0.003 } },
      { id: 'e', kind: 'earth' },
    ],
    [],
    {
      buses: [{ id: 'B', name: 'DB', params: { Un: 0.4 }, layout: { at: [100, 0], span: 300 } }],
      annotations: [
        { id: 'E1', type: 'enclosure', at: [-40, 0], size: [200, 200], name: 'Box 1' },
        { id: 'T1', at: [0, 0], text: '10 breakers C16' },
      ],
    },
  );
  it('is counted once with everything in it once; notes, earth and a number in a name are not', () => {
    expect(said(d)).toEqual(['1 breaker B16: F2', '2 breaker C16: F1', '1 bus 0.4kV: DB', '1 enclosure: Box 1', '1 load 3kW: Motor ×4']);
  });
  it('lights all of a line', () => {
    expect(list(d).find((r) => r.count === 2)!.ids).toEqual(['a', 'b']);
  });
});

describe('circuit diagrams', () => {
  it('the reversing starter: 20 symbols on two sheets are 9 devices', () => {
    const rows = list(reversingStarter());
    expect(rows.map((r) => [r.count, r.kind, r.names.join(' ')])).toEqual(
      expect.arrayContaining([
        [1, 'breaker-3p', '-Q1'],
        [2, 'contactor', '-K1 -K2'],
        [1, 'push-button', '-S0'],
        [2, 'push-button', '-S1 -S2'],
        [2, 'indicator-light', '-H1 -H2'],
        [1, 'motor-3ph', '-M1'],
      ]),
    );
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(9);
    // A line lights the coil, the main contacts and all contacts.
    expect(rows.find((r) => r.kind === 'contactor')!.ids.sort()).toEqual(['K1', 'K1h', 'K1i', 'K1m', 'K1s', 'K2', 'K2h', 'K2i', 'K2m', 'K2s']);
  });
  it('overload relay with its contact, one button with two contacts, terminals one by one, rails none', () => {
    const d = circuit(['F1:overload-relay-3p:-F1', 'F1c:overload-contact-break:-F1', 'S1:push-button:-S1', 'S1b:push-button-break:-S1', 'x1:terminal:-X1', 'x2:terminal:-X1', 'x3:terminal:-X1', 'K7:make-contact:-K7', 'K7b:break-contact:-K7']);
    d.buses = [{ id: 'L', name: 'L', layout: { at: [0, 0], span: 500 } }];
    expect(list(d).map((r) => [r.count, r.kind, r.ids.length])).toEqual([[1, 'thermal-overload', 2], [1, 'push-button', 2], [3, 'terminal', 3], [1, 'relay', 2]]);
  });
  it('two relays of one tag are two, their contacts no third', () => {
    const rows = list(circuit(['a:relay-coil:-K1', 'b:relay-coil:-K1', 'c:make-contact:-K1']));
    expect(rows.map((r) => [r.kind, r.count])).toEqual([['relay', 2]]);
  });
  it('says in how many places a device is drawn, and nothing where each is drawn once', () => {
    const remarks = (parts: string[]) => {
      const d = circuit(parts);
      const m = compile(d);
      return materialTable(t, m, materialList(d, m)).slice(1).map((r) => [r[3], r[6]]);
    };
    expect(remarks(['a:relay-coil:-K1', 'b:make-contact:-K1', 'c:break-contact:-K1'])).toEqual([[1, t('handin.places', { n: 3 })]]);
    // Of three relays two are drawn more than once: true of them together.
    expect(remarks(['a:relay-coil:-K1', 'b:make-contact:-K1', 'c:relay-coil:-K2', 'd:make-contact:-K2', 'e:relay-coil:-K3'])).toEqual([[3, t('handin.placesAll', { n: 5 })]]);
    expect(remarks(['a:indicator-light:-H1', 'b:indicator-light:-H2'])).toEqual([[2, undefined]]);
  });
  it('the frame around a board is no second place of it', () => {
    const d = drawing([{ id: 'P', kind: 'panelboard', name: 'DB-1' }], [], { annotations: [{ id: 'f', type: 'enclosure', name: 'DB-1', at: [0, 0], size: [200, 200] }] as DiagramFile['annotations'] });
    expect(list(d).map((r) => [r.count, r.ids.length, r.places])).toEqual([[1, 2, undefined]]);
  });
});

describe('a contact and whose it is', () => {
  it.each([['breaker-3p', '-Q1'], ['vfd', '-U1'], ['phase-failure-relay', '-K5'], ['switch-disconnector-3p', '-Q9'], ['plc-outputs-8', '-A1']])('%s %s with its contacts is one, and the check is content', (kind, tag) => {
    const d = circuit([`a:${kind}:${tag}`, `b:make-contact:${tag}`, `c:break-contact:${tag}`]);
    expect(list(d).map((r) => [r.count, r.ids])).toEqual([[1, ['a', 'b', 'c']]]);
    expect(checkHealth(d, compile(d)).issues.filter((i) => i.code === 'contact-without-operator')).toEqual([]);
  });
  it('a contact of nobody is still said to be one, also with the tag of a lamp or a fuse', () => {
    const d = circuit(['a:indicator-light:-H1', 'b:make-contact:-H1', 'c:fuse:-F1', 'd:make-contact:-F1', 'e:contactor-3p:-K1', 'f:make-contact:-K1']);
    expect(checkHealth(d, compile(d)).issues.filter((i) => i.code === 'contact-without-operator').map((i) => i.targets[0])).toEqual(['b', 'd', 'e', 'f']);
  });
  it('by the tag a longer name starts with, on both sorts of drawing', () => {
    const parts = ['a:contactor:KM1', 'b:relay-coil:KM1 coil', 'c:make-contact:KM1 — seal-in (NO)', 'd:thermal-overload:FR1 — 14–20 A', 'e:break-contact:FR1 95-96 (OL trip)', 'f:break-contact:SB1 — STOP'];
    const d = circuit(parts);
    delete d.meta;
    expect(list(d).map((r) => [r.count, r.kind, r.ids.length])).toEqual([[1, 'contactor', 3], [1, 'thermal-overload', 2], [1, 'push-button', 1]]);
    expect(list(circuit(['a:relay-coil:-KM2', 'b:make-contact:-KM2 seal-in'])).map((r) => [r.count, r.ids.length])).toEqual([[1, 2]]);
  });
});

it('"-KM1 seal-in" is driven by -KM1, and what nothing drives is still said', () => {
  const said = (parts: string[]) => {
    const d = circuit(parts);
    return checkHealth(d, compile(d)).issues.filter((i) => /operator/.test(i.code)).map((i) => `${i.code} ${i.targets[0]}`);
  };
  expect(said(['a:relay-coil:-KM1', 'b:make-contact:-KM1 seal-in'])).toEqual([]);
  expect(said(['a:relay-coil:KM1 coil', 'b:make-contact:-KM1'])).toEqual([]);
  expect(said(['a:relay-coil:-KM1', 'b:make-contact:-KM2 seal-in'])).toEqual(['contact-without-operator b', 'operator-without-contacts a']);
});

describe('what is there already', () => {
  it.each(['现有熔断器', '电能表（供电公司）', '供电公司，现有', '-Q0 (existing)', 'Existing meter', 'DB existing', 'Meter (by utility)', 'F1, by the utility', 'Zähler, bauseits', 'UV2 Bestand', 'Compteur existant', 'Q1 — existente', 'Щит существующий', 'QF1（利旧）', 'Bestehender Zähler', 'Bestandsanlage UV1', 'Hauptschalter (vorhanden)', '现有电缆沟旁配电柜(现有)', 'Cuadro existente'])('%s', (name) => {
    expect(isExisting({ name })).toBe(true);
    expect(isExisting({ name: 'Q1', note: name })).toBe(true);
  });
  it.each(['F7 至现有配电箱', '接现有', 'F7 to existing', 'F7 to existing DB-3', 'F7 to DB-3 (existing)', 'for existing', 'Main breaker, fed by utility', 'Main breaker, fed by the utility', 'Zuleitung Bestand UV2', 'Abgang nach UV Bestand', '非现有', 'not existing', 'new/existing DB feeder', 'QF1 utility supply', 'F2 existing pump', 'Départ vers coffret existant', 'Salida a tablero existente', 'Existing, to be replaced', '现有，待更换', '保留', 'F1', '新增，现有旁边', '现有柜旁边', 'F4 bestehende UV2', 'Zuleitung Bestandsanlage', 'Abgang zu bestehender UV2', 'F3 für vorhandene Pumpe', 'Ersatz für bestehenden Schalter', 'nicht vorhanden', 'Sustituye al existente', 'replaces existing breaker', 'next to existing panel', '替换现有断路器', 'F7 供现有水泵'])('not %s', (name) => {
    expect(isExisting({ name })).toBe(false);
  });
});

describe('one tag', () => {
  const motors = (a: number, b?: number) =>
    drawing([{ id: 'a', kind: 'motor-3ph', name: '-M1', params: { P: a } }, { id: 'b', kind: 'motor-3ph', name: '-M1', ...(b ? { params: { P: b } } : {}) }], [], { meta: { diagramType: 'circuit' } });
  it('on devices of different ratings is two devices, and said to be wrong', () => {
    expect(said(motors(1, 22))).toEqual(['1 motor-3ph 1kW: -M1', '1 motor-3ph 22kW: -M1']);
    expect(sameTagTwice(motors(1, 22), compile(motors(1, 22)))).toMatchObject([{ tag: '-M1' }]);
    for (const d of [motors(1, 1), motors(1)]) {
      expect(list(d).map((r) => r.count)).toEqual([1]);
      expect(sameTagTwice(d, compile(d))).toEqual([]);
    }
  });
  it('on three single-pole fuses is three fuses, on the parts of a controller one', () => {
    expect(list(circuit(['a:fuse:-F1', 'b:fuse:-F1', 'c:fuse:-F1'])).map((r) => r.count)).toEqual([3]);
    expect(said(circuit(['a:plc-inputs-8:-A1', 'b:plc-outputs-8:-A1', 'c:plc:-A1']))).toEqual(['1 plc: -A1']);
  });
});

it('ratings that are only in the name, a board in its box, and what is there already', () => {
  const d = drawing(
    [
      { id: 'a', kind: 'ct', name: 'CT1 — 600/5' }, { id: 'b', kind: 'ct', name: 'CT2', params: { ratio: '100/5' } }, { id: 'c', kind: 'ct', name: 'CT3' },
      { id: 'd', kind: 'pv', name: 'PV', params: { P: 0.0065 } }, { id: 'e', kind: 'pv', name: 'Array 600 kWp' },
      { id: 'f', kind: 'panelboard', name: 'DB-2' }, { id: 'g', kind: 'fuse', name: '现有熔断器', params: { In: 80 } }, { id: 'h', kind: 'energy-meter', name: 'P0', note: 'Existing meter' },
    ],
    [],
    { annotations: [{ id: 'E', type: 'enclosure', at: [0, 0], size: [10, 10], name: 'DB-2' }] },
  );
  const rows = said(d);
  expect(rows).toEqual(expect.arrayContaining(['1 ct 600/5: CT1 — 600/5', '1 ct 100/5: CT2', '1 ct: CT3', '1 pv 6.5kWp: PV', '1 pv 600kWp: Array 600 kWp', '1 panelboard: DB-2']));
  expect(rows.join()).not.toContain('enclosure');
  expect(list(d).filter((r) => r.group === 'existing').map((r) => r.names[0])).toEqual(['现有熔断器', 'P0']);
});

describe('cables', () => {
  const load = (id: string): Element => ({ id, kind: 'load', name: id });
  const device = (id: string): Element => ({ id, kind: 'breaker', name: id, params: { In: 16 } });
  it('adds up the lengths of a type and size, and says how many have none', () => {
    const d = drawing([device('F1'), load('L1'), device('F2'), load('L2'), device('F3'), load('L3'), device('F4'), load('L4')], [
      ['F1.t2', 'L1.t_top', { size: '3G2.5', length: 12.4 }],
      ['F2.t2', 'L2.t_top', { size: '3G2.5 mm²', length: 7.2 }],
      ['F3.t2', 'L3.t_top', { size: '3G2.5' }],
      ['F4.t2', 'L4.t_top'],
    ]);
    const [row, ...others] = list(d).filter((r) => r.group === 'cable');
    expect(others).toEqual([]);
    expect(row).toMatchObject({ count: 3, meters: 19.6, noLength: 1, names: ['F1 / L1', 'F2 / L2', 'F3 / L3'], ids: ['w0', 'w1', 'w2'] });
  });
  it('is one cable round a bend, and never one of the drawn length', () => {
    const d = drawing([device('F1'), load('L1')], [
      ['F1.t2', 'J1', { size: '3G1.5' }],
      ['J1', 'L1.t_top', { size: '3G1.5' }],
    ], { junctions: [{ id: 'J1', layout: { at: [40, 300] } }] });
    expect(list(d).filter((r) => r.group === 'cable')).toMatchObject([{ count: 1, meters: 0, noLength: 1, ids: ['w0', 'w1'] }]);
  });
});

it('a symbol of the document itself counts by its own name', () => {
  const kind = {
    id: 'custom:panel', name: 'Way panel', category: 'custom', viewBox: '0 0 40 40', width: 40, height: 40,
    svg: '<rect x="0" y="0" width="40" height="40"/>', terminals: [{ id: 't1', x: 20, y: 0, orientation: 'n' }],
  } as unknown as NonNullable<DiagramFile['customKinds']>[number];
  const d = drawing([{ id: 'P1', kind: 'custom:panel', name: 'P1' }, { id: 'P2', kind: 'custom:panel', name: 'P2' }], [], { customKinds: [kind] });
  expect(said(d)).toEqual(['2 custom:panel: P1 P2']);
});

it('an empty drawing has no material', () => expect(list({ version: '1', elements: [] })).toEqual([]));
