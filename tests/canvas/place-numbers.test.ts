import { describe, expect, it } from 'vitest';
import { placeNumbers, type Surroundings } from '../../src/canvas/place-tags';

const box = (minX: number, minY: number, w: number, h: number) => ({ minX, minY, maxX: minX + w, maxY: minY + h });
const over = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  Math.min(a.maxX, b.maxX) > Math.max(a.minX, b.minX) && Math.min(a.maxY, b.maxY) > Math.max(a.minY, b.minY);
const D = 25;

/** Four feeders 50 px apart, each with its name at its right up to the next. */
const ids = ['P1', 'P2', 'P3', 'P4'];
const symbol = (id: string) => box(ids.indexOf(id) * 50, 100, 10, 30);
const row: Surroundings = {
  things: ids.flatMap((id) => [
    { id, box: symbol(id) },
    { id, box: box(symbol(id).minX + 12, 100, 32, 30) },
  ]),
  wires: ids.map((id) => ({ ends: [id], box: box(symbol(id).minX + 5, 0, 0, 300) })),
};
const put = (at: string[], around = row) =>
  placeNumbers(at.map((id) => ({ id, box: symbol(id), w: D, h: D })), around).map((p) => ({ ...p, r: box(p.at[0], p.at[1], D, D) }));

describe('the numbers of findings on a dense row', () => {
  it('stand on their own circuit, on no name and no symbol', () => {
    for (const [i, n] of put(ids).entries()) {
      expect(row.things.some((o) => over(n.r, o.box))).toBe(false);
      expect(n.lead).toBeNull();
      expect((n.r.minX + n.r.maxX) / 2).toBeCloseTo(symbol(ids[i]).minX + 5);
    }
  });

  it('several of one thing keep off each other', () => {
    const all = put(['P2', 'P2', 'P2']);
    for (const a of all) for (const b of all) if (a !== b) expect(over(a.r, b.r)).toBe(false);
    expect(all.some((n) => row.things.some((o) => over(n.r, o.box)))).toBe(false);
  });

  it('get a line where there is no room beside the thing', () => {
    const walls = [box(-50, 135, 300, 20), box(-50, 75, 300, 20)].map((b) => ({ box: b }));
    const [n] = put(['P2'], { ...row, things: [...row.things, ...walls] });
    expect(walls.some((o) => over(n.r, o.box))).toBe(false);
    const own = symbol('P2');
    expect(n.lead![0]).toBeGreaterThanOrEqual(own.minX);
    expect(n.lead![0]).toBeLessThanOrEqual(own.maxX);
    expect(n.lead![1]).toBeGreaterThanOrEqual(own.minY);
    expect(n.lead![1]).toBeLessThanOrEqual(own.maxY);
  });
});
