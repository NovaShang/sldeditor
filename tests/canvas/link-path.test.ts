import { describe, expect, it } from 'vitest';
import { curvedLink, linkPath } from '../../src/canvas/link-path';
import { placeTags, placeTagsClear, type TagSpot } from '../../src/canvas/place-tags';
import { sheetRect, type Sheet } from '../../src/model';

const box = (x: number, y: number, w = 20, h = 40) => ({ minX: x, minY: y, maxX: x + w, maxY: y + h });
const sheet = (id: string, x: number, y: number): Sheet => ({ id, paper: 'a3', orientation: 'landscape', at: [x, y], scale: 1 });
const { w: W, h: H } = sheetRect(sheet('', 0, 0));
const GAP = 80;
const sheets = [0, 1, 2, 3, 4, 5].map((i) => sheet(`s${i}`, (i % 3) * (W + GAP), Math.floor(i / 3) * (H + GAP)));
const on = (i: number, x: number, y: number) => box(sheets[i].at[0] + x, sheets[i].at[1] + y);

const square = (p: [number, number][]) => p.slice(1).every((q, i) => q[0] === p[i][0] || q[1] === p[i][1]);
/** Sheets the way runs across, besides its own two. */
const crossed = (p: [number, number][], own: number[]) =>
  sheets.flatMap((s, k) => {
    if (own.includes(k)) return [];
    const r = sheetRect(s);
    const hit = p.slice(1).some((q, i) => {
      const [x1, x2] = [Math.min(q[0], p[i][0]), Math.max(q[0], p[i][0])];
      const [y1, y2] = [Math.min(q[1], p[i][1]), Math.max(q[1], p[i][1])];
      return x1 < r.x + r.w && x2 > r.x && y1 < r.y + r.h && y2 > r.y;
    });
    return hit ? [k] : [];
  });

describe('linkPath', () => {
  it('goes to the next row through the gap between the sheets', () => {
    const p = linkPath(on(0, 300, 500), on(4, 100, 80), sheets);
    expect(p).toEqual([[310, 540], [310, H + GAP / 2], [W + GAP + 110, H + GAP / 2], [W + GAP + 110, H + GAP + 80]]);
  });
  it.each([[0, 1], [0, 2], [2, 0], [4, 1], [5, 0]])('from sheet %i to %i: right angles, across no other sheet', (i, j) => {
    const p = linkPath(on(i, 300, 500), on(j, 100, 200), sheets);
    expect(square(p)).toBe(true);
    expect(crossed(p, [i, j])).toEqual([]);
    expect(p[0]).toEqual([sheets[i].at[0] + 310, sheets[i].at[1] + 540]);
    expect(p.at(-1)).toEqual([sheets[j].at[0] + 110, sheets[j].at[1] + 200]);
  });
  it('without sheets: foot to head, or below both', () => {
    expect(linkPath(box(0, 0), box(100, 200), undefined)).toEqual([[10, 40], [10, 120], [110, 120], [110, 200]]);
    expect(linkPath(box(0, 0), box(0, 200), undefined)).toEqual([[10, 40], [10, 200]]);
    expect(square(linkPath(box(0, 0), box(100, 10), undefined))).toBe(true);
  });
});

describe('curvedLink', () => {
  const nums = (d: string) => d.match(/-?[\d.]+/g)!.map(Number);
  it('leaves at the side that faces the other, and ends at its near foot', () => {
    // `box`: 20 wide, 40 high.
    const right = nums(curvedLink(box(0, 200), box(100, 0), undefined)!);
    expect([right.slice(0, 2), right.slice(-2)]).toEqual([[26, 220], [94, 40]]);
    const left = nums(curvedLink(box(100, 200), box(0, 0), undefined)!);
    expect([left.slice(0, 2), left.slice(-2)]).toEqual([[94, 220], [26, 40]]);
  });
  it('is for what stands side by side on one sheet', () => {
    expect(curvedLink(box(0, 200), box(0, 0), undefined)).toBeNull();
    expect(curvedLink(on(0, 300, 500), on(1, 100, 80), sheets)).toBeNull();
  });
});

describe('placeTags', () => {
  const at = (x: number, y: number): TagSpot => ({ box: box(x, y), w: 90, h: 25 });
  it('stands at the right of its thing', () => expect(placeTags([at(0, 0)])).toEqual([[27, 7.5]]));
  it('keeps neighbours apart', () => {
    const spots = [0, 30, 60, 90].map((x) => at(x, 0));
    const p = placeTags(spots);
    p.forEach(([x, y], i) =>
      p.slice(i + 1).forEach(([x2, y2]) => expect(Math.abs(x - x2) >= 90 || Math.abs(y - y2) >= 25).toBe(true)),
    );
  });
  it('is done with several hundred in no time', () => {
    const t = performance.now();
    expect(placeTags(Array.from({ length: 600 }, (_, i) => at((i % 30) * 40, Math.floor(i / 30) * 60)))).toHaveLength(600);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

describe('placeTagsClear', () => {
  const at = (x: number, y: number, w = 90): TagSpot => ({ box: box(x, y), w, h: 25 });
  const hits = (p: { at: [number, number]; small: boolean }, w: number, o: ReturnType<typeof box>) => {
    const k = p.small ? 0.8 : 1;
    return p.at[0] < o.maxX && p.at[0] + w * k > o.minX && p.at[1] < o.maxY && p.at[1] + 25 * k > o.minY;
  };
  it('as ever where there is room', () => expect(placeTagsClear([at(0, 0)], [])).toEqual([{ at: [27, 7.5], small: false }]));
  it('never stands on a neighbour: elsewhere, smaller, or not at all', () => {
    const row = (step: number) => [-2, -1, 1, 2].map((i) => box(i * step, 0));
    for (const step of [30, 60, 110, 125, 140]) {
      const [p] = placeTagsClear([at(0, 0)], row(step));
      for (const o of row(step)) expect(p && hits(p, 90, o)).toBeFalsy();
    }
    expect(placeTagsClear([at(0, 0)], [box(105, 0), box(-105, 0), box(-40, -40, 100, 40), box(-40, 40, 100, 40)])).toEqual([
      { at: [27, 10], small: true },
    ]);
    expect(placeTagsClear([at(0, 0)], [box(30, 0), box(-30, 0), box(-40, -40, 100, 40), box(-40, 40, 100, 40)])).toEqual([null]);
  });
});
