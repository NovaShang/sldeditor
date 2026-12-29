/**
 * One fact is one line with one number: in the list before an export, on the
 * card of a circuit, in the table and in "fed from".
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { tableRows } from '../../src/components/table/cells';
import { lookThrough } from '../../src/components/handin/items';
import { t } from '../../src/i18n';
import { libText } from '../../src/i18n/library';
import { ampsRounded } from '../../src/lib/amps-text';
import { sizingOf } from '../../src/lib/auto-size';
import { listCircuits } from '../../src/lib/circuit-list';
import { supplyPath } from '../../src/lib/supply';
import { figuresOf } from '../../src/lib/supply-view';
import type { DiagramFile } from '../../src/model';
import complex from '../../src/fixtures/complex-substation.json';
import sample from '../../src/fixtures/sample-substation.json';
import { fifty } from './fifty-drawings';
import * as supply from './supply-drawings';
import * as switching from './switching-drawings';

const look = (d: DiagramFile) => lookThrough(d, compile(d), { t, libT: libText, locale: 'en' }).items;
const edit = (d: DiagramFile, id: string, params: Record<string, number | undefined>): DiagramFile => ({
  ...d,
  elements: d.elements.map((e) => (e.id === id ? { ...e, params: Object.fromEntries(Object.entries({ ...e.params, ...params }).filter(([, v]) => v !== undefined)) as never } : e)),
});
/** Every breaker a tenth of what it was, so that all there is to say is said. */
const small = (d: DiagramFile): DiagramFile => ({
  ...d,
  elements: d.elements.map((e) => (Number(e.params?.In) ? { ...e, params: { ...e.params, In: Math.max(1, Number(e.params!.In) / 10) } } : e)),
});
const words = { three: '3', single: '1', twoLines: '2' };

const drawings: [string, DiagramFile][] = [
  ['arrows', supply.threeLevels('arrows')], ['fed from', supply.threeLevels('fedFrom')], ['not linked', supply.threeLevels('nothing')],
  ['ring', supply.ring()], ['two transformers', supply.twoTransformers('open')], ['large', supply.large(100)],
  ['changeover', switching.ats()], ['ups', switching.ups()], ['two feeds', switching.doubleFeed()],
  ['sample', sample as unknown as DiagramFile], ['complex', complex as unknown as DiagramFile],
  ...Object.entries(fifty).map(([k, [d]]): [string, DiagramFile] => [k, d]),
];

describe('no device is said to be too small twice, and no line counts a part twice', () => {
  it.each(drawings.flatMap(([name, d]): [string, DiagramFile][] => [[name, d], [`${name}, small breakers`, small(d)]]))('%s', (_, d) => {
    const items = look(d);
    const about = items.filter((i) => /^(main|circuit|circuits:|rating-below-load)/.test(i.id) && !/cable/.test(i.id)).flatMap((i) => i.ones.map((o) => o.ids[0]));
    expect(about).toEqual([...new Set(about)]);
    for (const i of items) {
      const keys = i.ones.map((o) => o.key);
      expect(keys).toEqual([...new Set(keys)]);
    }
  });
});

describe('a feeder to another sheet', () => {
  it('has one line, with the number of the table and of "fed from"', () => {
    const d = supply.threeLevels('fedFrom');
    const m = compile(d);
    const lines = look(d).filter((i) => i.ones.some((o) => o.ids.includes('P7')) && i.part === 'fix');
    expect(lines.map((i) => i.id)).toEqual(['circuit:P7']);
    expect(lines[0].detail).toMatch(/65\.0 A.*63 A/);
    expect(tableRows(d, m, listCircuits(d, m), words).find((r) => r.id === 'P7')!.cells.current).toBe('65.0');
    expect(figuresOf(supplyPath(d, m, 'P7').routes[0].levels[0])!.text).toBe('65.0 / 63 A');
  });
  it.each([6, 6.17, 7.013, 7.4, 11.09])('the same with %s kW on it, by whichever way it is worked out', (kw) => {
    const d = edit(supply.threeLevels('fedFrom'), 'L-K1', { P: kw / 1000, cosphi: 0.83 });
    const m = compile(d);
    const r = sizingOf(d, m, 'P7');
    expect(r?.status).toBe('sized');
    const level = supplyPath(d, m, 'P7').routes[0].levels[0];
    expect(level.amps).toBeCloseTo((r as { amps: number }).amps, 6);
  });
  it('over its limit a current never reads as if it fitted', () => {
    expect([ampsRounded(200.04, 200), ampsRounded(200.04), ampsRounded(221.62, 200), ampsRounded(200, 200), ampsRounded(199.96, 200)]).toEqual([200.1, 200, 221.6, 200, 200]);
  });
});

describe('a load that stands for a board on the drawing', () => {
  const asLoad = (d: DiagramFile): DiagramFile => ({ ...d, elements: d.elements.map((e) => (e.id === 'L-P7' ? { id: e.id, kind: 'load', name: 'Floor 5' } : e)), wires: d.wires!.map((w) => ({ ...w, ends: w.ends.map((x) => (x === 'L-P7.t_in' ? 'L-P7.t_top' : x)) as never })) });
  const missing = (d: DiagramFile) => look(d).filter((i) => i.id.startsWith('missing:load') || i.id === 'missing:board').map((i) => [i.id, ...i.ones.map((o) => o.ids[0])]);
  it('has the power of what is there, and lacks none', () => {
    const d = asLoad(supply.threeLevels('fedFrom'));
    expect(missing(d)).toEqual([]);
    const m = compile(d);
    expect(tableRows(d, m, listCircuits(d, m), words).find((r) => r.id === 'P7')!.bare).toBe(0);
  });
  it('what is missing is missing there', () => {
    expect(missing(edit(asLoad(supply.threeLevels('fedFrom')), 'L-W1', { P: undefined }))).toEqual([['missing:load:P', 'L-W1']]);
  });
  it('a board with nothing on it is named, at the board', () => {
    const d = asLoad(supply.threeLevels('fedFrom'));
    const gone = /^(L-)?(W\d|K\d)$/;
    const empty = {
      ...d,
      elements: d.elements.filter((e) => !gone.test(e.id)),
      wires: d.wires!.filter((w) => !w.ends.some((e) => gone.test(String(e).split('.')[0]))),
    };
    expect(missing(empty)).toEqual([['missing:board', 'Q0']]);
  });
  it('one that is linked to nothing still lacks it', () => {
    const d = asLoad(supply.threeLevels('fedFrom'));
    expect(missing({ ...d, elements: d.elements.map(({ fedFrom: _, ...e }) => e) })).toEqual([['missing:load:P', 'L-P7']]);
  });
});

describe('loads without a power', () => {
  const at = (x: number, y: number) => ({ at: [x, y] as [number, number] });
  const d: DiagramFile = {
    version: '1',
    elements: [
      { id: 'G', kind: 'grid-source' },
      { id: 'Q0', kind: 'breaker', params: { In: 100 } },
      { id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 40 } },
      { id: 'E1', kind: 'ev-charger', name: 'AC 22 kW' },
      { id: 'Q2', kind: 'breaker', name: 'Q2', params: { In: 40 } },
      { id: 'E2', kind: 'ev-charger', name: 'East', params: { P: 22 } },
      { id: 'Q3', kind: 'breaker', name: 'Q3', params: { In: 32 } },
      { id: 'S', kind: 'arrester', name: 'SPD' },
      { id: 'Q4', kind: 'breaker', name: 'Q4', params: { In: 16 } },
    ],
    buses: [{ id: 'B', name: 'Bus', params: { Un: 0.4 }, layout: { at: [300, 200], span: 600, rot: 0 } }],
    wires: [
      { id: 'a', ends: ['G.t_bottom', 'Q0.t1'] },
      { id: 'b', ends: ['Q0.t2', 'B'] },
      ...[['Q1', 'E1.t'], ['Q2', 'E2.t'], ['Q3', 'S.t'], ['Q4', '']].flatMap(([q, x]) => [
        { id: `${q}u`, ends: ['B', `${q}.t1`] },
        ...(x ? [{ id: `${q}d`, ends: [`${q}.t2`, x] }] : []),
      ]),
    ] as DiagramFile['wires'],
    layout: { G: at(300, 20), Q0: at(300, 110), Q1: at(80, 300), E1: at(80, 400), Q2: at(220, 300), E2: at(220, 400), Q3: at(360, 300), S: at(360, 400), Q4: at(500, 300) },
  };
  const pin = (kind: string) => compile({ version: '1', elements: [{ id: 'x', kind }] }).elements.get('x')!.libraryDef!.terminals[0].id;
  const fixed = { ...d, wires: d.wires!.map((w) => ({ ...w, ends: w.ends.map((e) => (e.endsWith('.t') ? `${e.slice(0, -1)}${pin(e[0] === 'E' ? 'ev-charger' : 'arrester')}` : e)) as never })) };
  const m = compile(fixed);
  const rows = tableRows(fixed, m, listCircuits(fixed, m), words);

  it('are as many in the table as in the check, whatever their names say', () => {
    expect(m.diagnostics).toEqual([]);
    const told = look(fixed).filter((i) => /^missing:.*:P$/.test(i.id)).flatMap((i) => i.ones.map((o) => o.ids[0]));
    expect(told).toEqual(['E1']);
    expect(rows.filter((r) => r.bare).map((r) => r.id)).toEqual(['Q1']);
  });
  it('a circuit that has none is not said to lack a power', () => {
    expect(rows.map((r) => [r.id, r.unchecked])).toEqual([['Q1', 'power'], ['Q2', expect.anything()], ['Q3', 'noUse'], ['Q4', 'noLoad']]);
    expect(rows.find((r) => r.id === 'Q2')!.unchecked).not.toBe('power');
  });
  it('nor is one to the next busbar that has only a UPS in it asked for its phases', () => {
    const two: DiagramFile = {
      version: '1',
      elements: [
        { id: 'G', kind: 'grid-source' },
        { id: 'U', kind: 'ups', name: 'UPS' },
        { id: 'Q', kind: 'breaker', name: 'Q', params: { In: 63, poles: 3 } },
        { id: 'L', kind: 'load', name: 'Servers', params: { P: 0.02 } },
      ],
      buses: [{ id: 'A', layout: { at: [300, 200], span: 400, rot: 0 }, params: { Un: 0.4 } }, { id: 'C', layout: { at: [300, 500], span: 400, rot: 0 }, params: { Un: 0.4 } }],
      wires: [['G.t_bottom', 'A'], ['A', 'U.t_in'], ['U.t_out', 'C'], ['C', 'Q.t1'], ['Q.t2', 'L.t_top']].map((ends, i) => ({ id: `w${i}`, ends })) as DiagramFile['wires'],
      layout: { G: at(300, 60), U: at(300, 350), Q: at(300, 600), L: at(300, 720) },
    };
    const mm = compile(two);
    expect(mm.diagnostics).toEqual([]);
    const told = tableRows(two, mm, listCircuits(two, mm), words).map((r) => [r.id, r.unchecked]);
    expect(told[0]).toEqual(['U', 'noUse']);
    expect(told[1][0]).toBe('Q');
    expect(told[1][1]).not.toBe('noUse');
  });
});
