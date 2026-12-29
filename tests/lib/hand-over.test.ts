/**
 * A source symbol that stands for a circuit on another sheet: told by its name,
 * offered to be linked, and no supply of its own once it is. A real second
 * supply stays one whatever it is called.
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { checkHealth } from '../../src/health';
import type { DiagramFile, Element } from '../../src/model';
import { handOvers, isAnySupply } from '../../src/lib/hand-over';
import { suppliedBy, supplyPath, upstreamCandidates, withFedFrom } from '../../src/lib/supply';
import { supplyIndex } from '../../src/lib/supply-graph';
import { byCircuit } from '../../src/lib/supply-view';
import { Drawing } from './supply-drawings';

const sw = (id: string, In = 63, more: Partial<Element> = {}): Element => ({ id, kind: 'breaker', name: id, params: { In, poles: 3 }, ...more });

/** DB-1 on sheet 1 with F1 and F6; DB-2 on sheet 2 begins with a source of this name. */
function twoSheets(name: string | undefined, { kind = 'grid-source', f6 = 'load', title = 'Main board' }: { kind?: string; f6?: 'load' | 'none' | 'luminaire'; title?: string } = {}): DiagramFile {
  const g = new Drawing();
  const [one, two] = [g.sheet(title), g.sheet('Kitchen')];
  g.d.sheets![0].number = 'E-01';
  g.bus('B1', one, 300, 300, 600, { Un: 0.4 }).put({ id: 'G0', kind: 'grid-source', name: 'Grid', params: { Un: 0.4 } }, one, 100, 20).put(sw('Q1', 100), one, 100, 160);
  g.wire('G0.t_bottom', 'Q1.t1').wire('Q1.t2', 'B1').feeders('B1', one, 150, 300, [{ id: 'F1', In: 16, kw: 3 }]);
  g.put(sw('F6'), one, 400, 400).wire('B1', 'F6.t1');
  if (f6 !== 'none') g.put({ id: 'L6', kind: f6, name: 'Annex', params: { P: f6 === 'load' ? 0.005 : 5 } }, one, 400, 500).wire('F6.t2', 'L6.t_top');
  g.bus('B2', two, 300, 300, 400, { Un: 0.4 }).put({ id: 'G1', kind, ...(name === undefined ? {} : { name }), params: { Un: 0.4 } }, two, 100, 20).put(sw('Q2'), two, 100, 160);
  g.wire(kind === 'supply-3ph' ? 'G1.t_l1' : 'G1.t_bottom', 'Q2.t1').wire('Q2.t2', 'B2').feeders('B2', two, 150, 300, [{ id: 'K1', In: 16, kw: 2 }, { id: 'K2', In: 16, kw: 4 }]);
  g.d.buses = g.d.buses!.map((b) => ({ ...b, name: b.id === 'B1' ? 'DB-1' : 'DB-2' }));
  return g.d;
}
const of = (d: DiagramFile) => handOvers(supplyIndex(d, compile(d)));
const affected = (d: DiagramFile, id: string) => suppliedBy(d, compile(d), id);
const path = (d: DiagramFile, id: string) => supplyPath(d, compile(d), id);
const ids = (list: readonly { id: string }[]) => list.map((x) => x.id.replace('L-', '')).sort();

describe('a source that is named after a circuit of the drawing', () => {
  it.each([
    ['引自 F6', '引自F6', '引自 F6 回路', '来自F6', '接自 DB-1 F6', '由F6引来', 'F6引来', '电源引自：F6', '引自第1张 F6'],
    ['from F6', 'From F6', 'fed from F6', 'Supply from feeder F6', 'Fed by F6 (DB-1)', 'ex F6', 'from DB-1/F6', 'from -F6'],
    ['aus F6', 'Einspeisung von F6', 'gespeist aus DB-1 F6', 'desde F6', 'Alimentación desde F6', 'viene de F6', 'de F6', 'alimentado por F6'],
    ['depuis F6', 'Arrivée de F6', 'alimenté par F6', 'vem de F6', 'proveniente do F6', 'от F6', 'Питание от F6', 'z F6'],
    ['من F6', 'تغذية من F6', 'از F6', 'تغذیه از F6', 'מ-F6', 'הזנה מ F6', 'F6から', 'DB-1 F6より'],
  ].flat())('%s', (name) => {
    const d = twoSheets(name);
    expect(of(d).get('G1')).toMatchObject({ circuits: ['F6'] });
    expect([...of(d).keys()]).toEqual(['G1']);
    expect(upstreamCandidates(d, compile(d), 'G1')[0]).toMatchObject({ upstreamId: 'F6', named: true });
  });
  it.each(['from DB-1', '引自 DB-1', '引自 Main board', 'von DB-1', 'from sheet 1', '引自第1张', 'from E-01'])('only the board or the sheet: %s', (name) => {
    const d = twoSheets(name);
    expect(of(d).get('G1')).toMatchObject({ circuits: [] });
    const list = upstreamCandidates(d, compile(d), 'G1');
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((c) => c.named)).toBe(false);
  });
  it('is not a supply that ends the way up, and its board is counted', () => {
    const d = twoSheets('引自 F6');
    expect(path(d, 'K1').routes.map((r) => r.end)).toEqual([{ kind: 'unknownUpstream', id: 'G1', from: 'F6' }]);
    expect(path(d, 'G1').routes[0]).toMatchObject({ end: { kind: 'unknownUpstream', id: 'G1' }, levels: [{ id: 'G1', kind: 'source' }] });
    for (const id of ['F6', 'Q1', 'B1', 'G0']) expect(affected(d, id), id).toMatchObject({ unlinked: 1, ownSupply: 0 });
    expect(affected(d, 'Q2').unlinked).toBe(0);
  });
  it('may keep its board live for as long as it is not linked', () => {
    const d = twoSheets('from F6');
    d.elements.push({ id: 'G2', kind: 'generator', name: 'GEN', params: { S: 100 } }, sw('QG'));
    d.wires!.push({ id: 'w1', ends: ['G2.t_bottom', 'QG.t1'] }, { id: 'w2', ends: ['QG.t2', 'B2'] });
    expect(ids(affected(d, 'QG').mayStay)).toEqual(['K1', 'K2']);
    const linked = withFedFrom(d, compile(d), 'G1', 'F6')!;
    const after = affected(linked, 'QG').mayStay;
    expect(ids(after)).toEqual(expect.arrayContaining(['K1', 'K2']));
    for (const x of after) expect(x.still.map((s) => s.id)).toEqual(['G0']);
  });
  it('linked it is the end of that line: no second supply, and still on the drawing', () => {
    const d = twoSheets('引自 F6');
    const linked = withFedFrom(d, compile(d), 'G1', 'F6')!;
    expect(linked.elements.map((e) => e.id)).toEqual(d.elements.map((e) => e.id));
    expect(of(linked).size).toBe(0);
    const s = affected(linked, 'F6');
    expect([ids(s.off), s.mayStay, s.offWithOther, s.kw, s.unlinked, s.openEnds]).toEqual([['K1', 'K2'], [], [], 6, 0, []]);
    expect(byCircuit(linked, compile(linked), 'F6', s.off)).toHaveLength(2);
    expect(path(linked, 'K1')).toMatchObject({ embedded: [], routes: [{ end: { kind: 'source', id: 'G0' }, active: true }] });
    expect(path(linked, 'K1').routes[0].levels.map((l) => l.id)).toEqual(['K1', 'Q2', 'F6', 'Q1', 'G0']);
    // 3 kW of F1 and the 6 kW of DB-2, not the 5 kW of its symbol on sheet 1.
    expect(path(linked, 'Q1').routes[0].levels[0].amps).toBeCloseTo(9 / (Math.sqrt(3) * 0.4), 1);
    expect(checkHealth(linked, compile(linked)).loads.find((l) => l.targetId === 'B1')!.knownKW).toBeCloseTo(9);
    expect(of(withFedFrom(linked, compile(linked), 'G1', undefined)!).size).toBe(1);
  });
  it('without its supply above, the board has none', () => {
    const d = twoSheets('from F6');
    const linked = withFedFrom(d, compile(d), 'G1', 'F6')!;
    linked.elements = linked.elements.map((e) => (e.id === 'F6' ? { ...e, state: { open: true } } : e));
    expect(affected(linked, 'Q2').now).toBe('dead');
  });
  it('F6 on two boards: the one that is named with it, else both are offered', () => {
    const d = twoSheets('from F6');
    d.elements = d.elements.map((e) => (e.id === 'K1' ? { ...e, name: 'F6' } : e));
    expect(of(d).get('G1')!.circuits).toEqual(['F6']);
    const both = twoSheets('from F6');
    both.elements = both.elements.map((e) => (e.id === 'F1' ? { ...e, name: 'F6' } : e));
    expect(of(both).get('G1')!.circuits).toEqual(['F1', 'F6']);
    expect(upstreamCandidates(both, compile(both), 'G1').slice(0, 2).map((c) => [c.because[0], c.named])).toEqual([['name', undefined], ['name', undefined]]);
  });
  it('one that feeds more than a load is offered all the same', () => {
    const d = twoSheets('from F6', { f6: 'luminaire' });
    expect(upstreamCandidates(d, compile(d), 'G1')[0].upstreamId).toBe('F6');
  });
});

describe('a supply of its own', () => {
  it.each(['Grid 2', 'F6', '2#电源', '市电', 'from F61', 'from F6.1', 'from F6-1', '引自 F7', '引自10kV变电所', 'from MSB-B', 'from Q2', 'Alimentation du DB-2', 'from DB-2', 'Red de Endesa', 'Utility from TX2', 'Netz von Stadtwerke', 'from sheet 2', 'from 1', ''])('stays one: "%s"', (name) => {
    const d = twoSheets(name);
    expect(of(d).size).toBe(0);
    expect(path(d, 'K1').routes[0].end).toEqual({ kind: 'source', id: 'G1' });
  });
  it('and so does a generator, also with a link', () => {
    const d = twoSheets('from F6', { kind: 'generator' });
    expect(of(d).size).toBe(0);
    const linked = { ...d, elements: d.elements.map((e) => (e.id === 'G1' ? { ...e, fedFrom: 'F6' } : e)) };
    expect(ids(affected(linked, 'F6').mayStay)).toEqual(expect.arrayContaining(['K1', 'K2']));
    expect(affected(linked, 'F6').off).toEqual([]);
  });
  it('the supply of the board that it is named after', () => {
    const d = twoSheets('Grid');
    d.elements = d.elements.map((e) => (e.id === 'G0' ? { ...e, name: 'Alimentation de DB-1' } : e));
    expect(of(d).size).toBe(0);
  });
});

describe('a further sheet with a source that says nothing', () => {
  it.each([undefined, 'Grid', '电源', '进线 400 V', 'G1', 'Mains 230/400 V', 'Einspeisung'])('is said, where a feeder ends without loads: %s', (name) => {
    const d = twoSheets(name, { f6: 'none' });
    expect(affected(d, 'F6')).toMatchObject({ ownSupply: 1, unlinked: 0 });
    expect(affected(d, 'Q2').ownSupply).toBe(0);
    expect(path(d, 'Q1').ownSupply).toBe(1);
    expect(path(d, 'K1')).toMatchObject({ ownSupply: 1, routes: [{ end: { kind: 'source', id: 'G1' } }] });
  });
  it('not where nothing could feed it, at another voltage, with a name, or on the first sheet', () => {
    expect(affected(twoSheets('Grid'), 'F1').ownSupply).toBe(0);
    expect(affected(twoSheets('Stadtwerke Nord', { f6: 'none' }), 'F1').ownSupply).toBe(0);
    const high = twoSheets('Grid', { f6: 'none' });
    high.buses = high.buses!.map((b) => (b.id === 'B2' ? { ...b, params: { Un: 10 } } : b));
    expect(affected(high, 'F1').ownSupply).toBe(0);
    const plain = twoSheets('Grid', { f6: 'none' });
    plain.sheets = undefined;
    expect(affected(plain, 'F1').ownSupply).toBe(0);
  });
  it('names that say nothing', () => {
    expect(['', 'Utility 230 V', '市电', 'L1 L2 L3 N PE 400V', 'شبکه', 'רשת'].map(isAnySupply)).toEqual(Array(6).fill(true));
    expect(['Endesa', 'TX2 supply', '变电所', 'from MSB-B'].map(isAnySupply)).toEqual(Array(4).fill(false));
  });
});

it('chargers draw one current on the whole way up', () => {
  const d = twoSheets('Grid');
  d.elements = d.elements.map((e) => (e.kind === 'load' ? { ...e, kind: 'ev-charger', params: { P: 11 } } : e));
  const amps = path(d, 'Q2').routes[0].levels.map((l) => l.amps);
  expect(amps).toHaveLength(2);
  for (const a of amps) expect(a).toBeCloseTo(22 / (Math.sqrt(3) * 0.4), 3);
});
