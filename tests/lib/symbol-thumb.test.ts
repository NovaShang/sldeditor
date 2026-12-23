import { describe, expect, it } from 'vitest';
import { CATEGORY_ORDER, libraryById, libraryEntries } from '../../src/element-library';
import { thumbViewBox } from '../../src/lib/symbol-thumb';

const box = (id: string, w = 48, h = 32) => thumbViewBox(libraryById[id], w, h).split(' ').map(Number);

describe('library pictures', () => {
  it('show the device, not its long leads', () => {
    const [, y, , h] = box('disconnector');
    // The symbol's box is 64 high, 40 of it leads.
    expect(h).toBeLessThan(40);
    expect(y).toBeGreaterThan(-32);
  });

  it('keep every symbol inside a sane window', () => {
    for (const e of libraryEntries) {
      const [x, y, w, h] = thumbViewBox(e, 48, 32).split(' ').map(Number);
      expect([x, y, w, h].every(Number.isFinite), e.id).toBe(true);
      expect(w, e.id).toBeGreaterThan(0);
      expect(h, e.id).toBeGreaterThan(0);
    }
  });
});

it('the library begins with sources and breakers, bus ducts come last', () => {
  const at = (c: string) => CATEGORY_ORDER.indexOf(c);
  expect(at('source')).toBe(0);
  expect(at('switching')).toBeLessThan(at('busbar'));
  expect(at('busbar')).toBe(CATEGORY_ORDER.length - 1);
});
