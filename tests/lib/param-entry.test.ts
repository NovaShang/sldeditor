/** What a rating's field takes, asks about and refuses. */
import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/compiler';
import { fieldsForStandard, paramLines } from '../../src/lib/param-labels';
import { inWords, isPossible, likelyMeant, readRating, shownUnit, unitChoices } from '../../src/lib/param-entry';
import type { SymbolStandard } from '../../src/model';

const field = (kind: string, name: string, std: SymbolStandard = 'iec') =>
  fieldsForStandard(LIBRARY.get(kind)!.params!, std).find((f) => f.name === name)!;
const read = (kind: string, name: string, text: string, std: SymbolStandard = 'iec', now?: number) => {
  const f = field(kind, name, std);
  const r = readRating(text, f, unitChoices(f) ? shownUnit(f, now) : f.unit);
  return r && 'value' in r ? r.value : r;
};

it('takes back whatever the drawing prints, for every rating of every device', () => {
  let n = 0;
  for (const e of LIBRARY.values()) {
    for (const std of ['iec', 'ansi'] as const) {
      const fields = fieldsForStandard(e.params ?? [], std);
      for (const f of fields.filter((x) => x.type === 'number' && x.showOnCanvas)) {
        for (const v of [0.8, 12.5, 480]) {
          const [line] = paramLines(fields, { params: { [f.name]: v }, labelParams: [f.name] });
          expect(readRating(line, f, f.unit), `${e.id} ${f.name} ${std} ${line}`).toEqual({ value: v });
          n++;
        }
      }
    }
  }
  expect(n).toBeGreaterThan(400);
});

describe('spellings', () => {
  it.each<[string, string, string, number, SymbolStandard?]>([
    ['breaker', 'frame', '400AF', 400, 'ansi'],
    ['breaker', 'Icu', '25000 A', 25],
    ['breaker', 'Icu', '65 kAIC', 65, 'ansi'],
    ['breaker', 'In', '1.6 kA', 1600],
    ['async-motor', 'hp', '1/2', 0.5, 'ansi'],
    ['async-motor', 'hp', '7 1/2 HP', 7.5, 'ansi'],
    ['async-motor', 'hp', '7½', 7.5, 'ansi'],
    ['async-motor', 'P', '20 HP', 14.9],
    ['load', 'P', '750', 0.75],
    ['grid-source', 'Un', '480', 0.48, 'ansi'],
    ['grid-source', 'Un', '13.8 kV', 13.8, 'ansi'],
    ['grid-source', 'Un', '10', 10],
    ['busbar', 'Un', '208', 0.208, 'ansi'],
    ['arrester', 'VPR', '700', 700, 'ansi'],
    ['arrester', 'VPR', '1.2 kV', 1200, 'ansi'],
    ['rcd', 'IDn', '0.03 A', 30],
    ['capacitor', 'C', '100 nF', 0.1],
    ['generator', 'cosphi', 'cosφ=0.8', 0.8],
  ])('%s %s: %s', (kind, name, text, value, std) => {
    expect(read(kind, name, text, std)).toBe(value);
  });

  it('refuses another quantity', () => {
    expect(read('breaker', 'In', '10 kV')).toBeNull();
    expect(read('transformer-2w', 'S', '630 A')).toBeNull();
  });
});

it('a number alone is in the unit the field shows', () => {
  expect(shownUnit(field('load', 'P'), undefined)).toBe('kW');
  expect(shownUnit(field('load', 'P'), 1.5)).toBe('MW');
  expect(shownUnit(field('busbar', 'Un', 'ansi'), undefined)).toBe('V');
  expect(shownUnit(field('busbar', 'Un', 'ansi'), 13.8)).toBe('kV');
  expect(unitChoices(field('busbar', 'Un'))).toBeNull();
});

it('asks about a value that is a thousand times off, and only then', () => {
  const ask = (kind: string, name: string, v: number, std: SymbolStandard = 'iec') => {
    const f = field(kind, name, std);
    const m = likelyMeant(f, kind, v);
    return m === null ? null : inWords(f, m);
  };
  expect(ask('load', 'P', 750)).toBe('750 kW');
  expect(ask('busbar', 'Un', 480)).toBe('480 V');
  expect(ask('busbar', 'Un', 400)).toBe('400 V');
  expect(ask('grid-source', 'Un', 0.0138, 'ansi')).toBe('13.8 kV');
  expect(ask('breaker', 'Icu', 25_000)).toBe('25 kA');
  expect(ask('arrester', 'VPR', 0.7, 'ansi')).toBe('700 V');
  for (const [kind, name, v] of [['load', 'P', 50], ['transformer-2w', 'S', 1000], ['busbar', 'Un', 110], ['busbar', 'Un', 0.024], ['breaker', 'In', 6300], ['grid-source', 'Sk', 40_000]] as const) {
    expect(ask(kind, name, v), `${kind} ${name} ${v}`).toBeNull();
  }
});

it('refuses what cannot be', () => {
  expect(isPossible(field('breaker', 'In'), -5)).toBe(false);
  expect(isPossible(field('generator', 'cosphi'), 1.2)).toBe(false);
  expect(isPossible(field('generator', 'cosphi'), 1)).toBe(true);
});
