/**
 * No cable is counted too low without a word. Each drawing has a count by
 * hand; and on any drawing every piece is in a total, or its line says how it
 * was taken.
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import * as supply from './supply-drawings';
import * as switching from './switching-drawings';
import { COUNTED } from './cable-drawings';
import { fifty } from './fifty-drawings';
import complex from '../../src/fixtures/complex-substation.json';
import sample from '../../src/fixtures/sample-substation.json';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { materialTable } from '../../src/components/handin/MaterialList';
import { lookThrough } from '../../src/components/handin/items';
import { t } from '../../src/i18n';
import { libText } from '../../src/i18n/library';
import { cableRuns } from '../../src/lib/cable-list';
import { cableText, coresIn, coresOf, joinsOf, lengthOfWire } from '../../src/lib/cable-runs';
import { givenParam } from '../../src/lib/param-labels';
import { materialList } from '../../src/lib/material-list';
import type { DiagramFile } from '../../src/model';

it.each<[string, number | undefined]>([
  ['4G2.5', 4], ['3×2,5', 3], ['4 x 2.5 mm²', 4], ['3 g 1.5', 3], ['3x95+1x50', 4], ['3x95+50', 4], ['3+1', 4], ['3+N+PE', 5], ['3x95+N+PE', 5],
  ['4/C 10 AWG', 4], ['4C 10 AWG', 4], ['3/C #12+G', 4], ['3#4/0 AWG', 3], ['2 sets of 4#500', 8], ['(2) 3/C 500 kcmil', 6], ['2x(4x95)', 8], ['3x(1x95)', 3], ['1x95', 1],
  ['NYY-J 4x2.5', 4], ['W1 4G4', 4], ['H07RN-F', undefined], ['2.5', undefined], ['10 AWG', undefined], ['#12 Cu', undefined], ['25 mm²', undefined], ['', undefined],
])('%s has %s cores', (size, n) => expect(coresIn(size)).toBe(n));

const cables = (d: DiagramFile) => materialList(d, compile(d)).filter((r) => r.kind === 'cable');
describe('counted by hand', () => {
  it.each(COUNTED.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const m = compile(c.d);
    expect(c.d.wires!.filter((w) => !m.wireRenders.has(w.id))).toEqual([]);
    expect(cables(c.d).map((r) => [r.spec, r.meters, r.noLength]).sort()).toEqual([...c.cables].sort());
  });
});

describe('and it is said where it was not certain', () => {
  const notes = (name: string) => {
    const { d } = COUNTED.find((c) => c.name === name)!;
    const m = compile(d);
    return materialTable(t, m, materialList(d, m)).filter((r) => String(r[1]) === t('circ.cable')).map((r) => r[6]);
  };
  it.each([
    ['isolator, the same on both sides', 'handin.bothSides'],
    ['isolator, only a length behind it', 'handin.noSection'],
    ['strip to strip, cores not said', 'handin.coresOpen'],
  ] as const)('%s', (name, key) => expect(notes(name)).toContain(t(key)));
  it('and the card before an export names the cables without a core count', () => {
    const cores = (name: string) => {
      const { d } = COUNTED.find((c) => c.name === name)!;
      return lookThrough(d, compile(d), { t, libT: libText, locale: 'en' }).items.filter((i) => i.id === 'missing:cores');
    };
    const [line] = cores('strip to strip, cores not said');
    expect(line).toMatchObject({ part: 'fill', quiet: true, title: t('handin.noCores', { n: 1 }) });
    expect(line.ones[0].ids).toHaveLength(4);
    expect(line.ones[0].field).toBeUndefined();
    expect(cores('strip to strip, two')).toEqual([]);
  });
  it('and nothing where it was', () => expect(notes('strip to strip, two')).toEqual([undefined]));
});

const drawings: [string, DiagramFile][] = [
  ...COUNTED.map((c): [string, DiagramFile] => [c.name, c.d]),
  ...Object.entries(fifty).map(([k, [d]]): [string, DiagramFile] => [k, d]),
  ['arrows', supply.threeLevels('arrows')], ['fed from', supply.threeLevels('fedFrom')], ['ring', supply.ring()], ['two transformers', supply.twoTransformers('open')], ['large', supply.large(100)],
  ['two cables', switching.twoCables()], ['step up', switching.stepUp()], ['ups', switching.ups()],
  ['sample', sample as unknown as DiagramFile], ['complex', complex as unknown as DiagramFile], ['reversing starter', reversingStarter()],
];
/** The same drawing with a cable on every wire that has none: it has to hold
 *  wherever they are. */
const everywhere = (d: DiagramFile, length: (i: number) => number | undefined): DiagramFile => ({
  ...d,
  wires: d.wires?.map((w, i) => ({ ...w, params: { ...w.params, size: '5G6', ...(length(i) !== undefined ? { length: length(i)! } : { length: '' }) } })),
});
const all = drawings.flatMap(([name, d]): [string, DiagramFile][] => [
  [name, d],
  [`${name}, 10 m everywhere`, everywhere(d, () => 10)],
  [`${name}, every other`, everywhere(d, (i) => (i % 2 ? 7 : undefined))],
  [`${name}, all different`, everywhere(d, (i) => i + 1)],
]);

it.each(all)('nothing is left out without a word: %s', (_, d) => {
  const m = compile(d);
  const [rows, runs, joins] = [cables(d), cableRuns(d, m), joinsOf(d, m)];
  const circuit = d.meta?.diagramType === 'circuit';
  const drawn = (d.wires ?? []).filter((w) => m.wireRenders.has(w.id));
  const said = drawn.filter((w) => cableText(w, d.meta?.symbolStandard) || givenParam(w.params, 'length') !== undefined);
  // Every wire that says something is in one cable, and in the list.
  expect(runs.flatMap((r) => r.wires.map((w) => w.id)).sort()).toEqual(said.map((w) => w.id).sort());
  expect(rows.flatMap((r) => r.ids).sort()).toEqual(said.map((w) => w.id).sort());
  const sum = (list: (number | undefined)[]) => list.reduce<number>((a, b) => a + (b ?? 0), 0);
  expect(sum(rows.map((r) => r.meters))).toBeCloseTo(sum(runs.map((r) => r.meters)));
  const lacking = runs.filter((r) => r.meters === undefined);
  expect(sum(rows.map((r) => r.noLength))).toBe(lacking.length);
  // The card names each that has none.
  if (lacking.length) {
    const items = lookThrough(d, m, { t, libT: libText, locale: 'en' }).items.filter((i) => i.id === 'missing:length');
    expect(items.flatMap((i) => i.ones)).toHaveLength(lacking.length);
  }
  for (const run of runs) {
    // A length that is not that of the cable is nowhere hidden in it.
    for (const w of run.wires) if (givenParam(w.params, 'length') !== undefined) expect(lengthOfWire(w)).toBe(run.meters);
    if (run.wires.length === 1) continue;
    if (circuit) {
      const cores = run.wires.map(coresOf).find((n) => n !== undefined);
      if (cores === undefined) expect(run.coresOpen || run.wires.length < 2 || run.wires.some((w) => w.ends.some((e) => m.junctions.has(e)))).toBeTruthy();
      continue;
    }
    // Put together over what is no device, or over one with the same length on
    // both sides, which the line says.
    const ids = new Set(run.wires.map((w) => w.id));
    const devices = run.wires.flatMap((w) => (joins.get(w.id) ?? []).filter((j) => ids.has(j.to) && j.by === 'device'));
    if (devices.length) expect(run.bothSides).toBe(true);
    for (const w of run.wires) if ((joins.get(w.id) ?? []).some((j) => ids.has(j.to) && j.by === 'device')) expect(givenParam(w.params, 'length')).toBeDefined();
  }
  expect(sum(rows.map((r) => r.bothSides))).toBe(runs.filter((r) => r.bothSides).length);
});
