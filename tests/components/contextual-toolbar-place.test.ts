import { describe, expect, it } from 'vitest';
import {
  placeContextualToolbar,
  spotRect,
  WEIGHT,
  type Obstacle,
  type ScreenBox,
} from '../../src/components/contextual-toolbar-place';
import { toolbarAnchor, toolbarObstacles } from '../../src/components/contextual-toolbar-scene';
import { compile } from '../../src/compiler';
import type { DiagramFile } from '../../src/model';

const size = { width: 140, height: 38 };
const desktop = { left: 0, top: 0, right: 1440, bottom: 900 };
const phone = { left: 0, top: 0, right: 390, bottom: 664 };
const hit = (a: ScreenBox, b: ScreenBox) =>
  Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
  Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top);
const put = (box: ScreenBox, area = desktop, obstacles: Obstacle[] = []) =>
  spotRect(placeContextualToolbar(box, size, area, obstacles), box, size, area);

describe('placeContextualToolbar', () => {
  it('lies above the selection when nothing is in the way', () => {
    const r = put({ left: 400, right: 500, top: 300, bottom: 360 });
    expect(r).toEqual({ left: 380, right: 520, top: 248, bottom: 286 });
  });

  it('stays on screen and off the selection at every edge and corner', () => {
    for (const area of [desktop, phone]) {
      for (const x of [0, area.right / 2, area.right - 30]) {
        for (const y of [0, area.bottom / 2, area.bottom - 60]) {
          const box = { left: x, right: x + 30, top: y, bottom: y + 60 };
          const r = put(box, area);
          expect(hit(r, box), `${x},${y}`).toBe(false);
          expect(r.left).toBeGreaterThanOrEqual(8);
          expect(r.top).toBeGreaterThanOrEqual(8);
          expect(r.right).toBeLessThanOrEqual(area.right - 8);
          expect(r.bottom).toBeLessThanOrEqual(area.bottom - 8);
        }
      }
    }
  });

  it('never goes under a panel', () => {
    const panel = { left: 200, right: 1440, top: 0, bottom: 290, weight: WEIGHT.chrome };
    const box = { left: 400, right: 430, top: 300, bottom: 360 };
    expect(hit(put(box, desktop, [panel]), panel)).toBe(false);
  });

  it('goes below where there is no room above', () => {
    const r = put({ left: 400, right: 430, top: 30, bottom: 90 });
    expect(r.top).toBeGreaterThan(90);
  });

  it('is never under the pointer, wherever on the selection that is', () => {
    for (const area of [desktop, phone]) {
      for (const [px, py] of [[210, 262], [210, 330], [195, 300], [230, 398]]) {
        const box = { left: 200, right: 224, top: 270, bottom: 390 };
        const pointer = { left: px - 18, right: px + 18, top: py - 18, bottom: py + 18, weight: WEIGHT.pointer };
        const r = put(box, area, [pointer]);
        expect(hit(r, pointer), `${px},${py}`).toBe(false);
        expect(hit(r, box)).toBe(false);
      }
    }
  });

  it('lies at the edge of a selection that fills the view, off panel and pointer', () => {
    const box = { ...desktop };
    const bar = { left: 0, right: 1440, top: 0, bottom: 60, weight: WEIGHT.chrome };
    const pointer = { left: 700, right: 736, top: 70, bottom: 106, weight: WEIGHT.pointer };
    const r = put(box, desktop, [bar, pointer]);
    expect([bar, pointer].some((o) => hit(r, o))).toBe(false);
    expect(Math.min(r.top, desktop.bottom - r.bottom)).toBeLessThan(140);
  });

  it('stays near when panels leave room only to one side', () => {
    const left = { left: 0, right: 256, top: 0, bottom: 900, weight: WEIGHT.chrome };
    const box = { left: 270, right: 306, top: 450, bottom: 486 };
    const things = [0, 1, 2, 3, 4, 5].map((i) => ({ left: 320 + i * 90, right: 360 + i * 90, top: 260, bottom: 640, weight: WEIGHT.symbol }));
    const r = put(box, desktop, [left, ...things]);
    expect(hit(r, left)).toBe(false);
    expect(Math.min(Math.abs(box.top - r.bottom), Math.abs(r.top - box.bottom), Math.abs(r.left - box.right))).toBeLessThan(91);
  });

  it('keeps its place unless another is clearly better', () => {
    const box = { left: 400, right: 430, top: 300, bottom: 360 };
    const now = { side: 'bottom', gap: 14, along: 0 } as const;
    expect(placeContextualToolbar(box, size, desktop, [], now)).toBe(now);
    const symbol = { left: 380, right: 440, top: 380, bottom: 420, weight: WEIGHT.symbol };
    expect(placeContextualToolbar(box, size, desktop, [symbol], now)).not.toBe(now);
  });
});

/** Three feeders under a bus. */
const FEEDERS: DiagramFile = {
  version: '1',
  elements: [0, 1, 2].map((i) => ({ id: `QF${i}`, kind: 'breaker', name: `Feeder ${i}` })),
  buses: [{ id: 'B1', name: 'Main' }],
  wires: [0, 1, 2].map((i) => ({ id: `w${i}`, ends: ['B1', `QF${i}.t1`] })),
  layout: {
    B1: { at: [100, 0], span: 260 },
    ...Object.fromEntries([0, 1, 2].map((i) => [`QF${i}`, { at: [i * 100, 80] }])),
  },
} as unknown as DiagramFile;

describe('the toolbar on a drawing', () => {
  const m = compile(FEEDERS);
  const view = { x: 500, y: 200, scale: 2 };

  it('lies above a feeder, off its symbol, pins and name and every other device', () => {
    const target = { elements: ['QF1'], wire: null, node: null };
    const box = toolbarAnchor(FEEDERS, m, target, view, desktop)!;
    const around = toolbarObstacles(FEEDERS, m, target, view, desktop);
    expect(around.some((o) => o.weight === WEIGHT.ownPin)).toBe(true);
    expect(around.some((o) => o.weight === WEIGHT.ownLabel)).toBe(true);
    const spot = placeContextualToolbar(box, size, desktop, around);
    expect(spot.side).toBe('top');
    const r = spotRect(spot, box, size, desktop);
    expect(around.filter((o) => o.weight > WEIGHT.label && hit(r, o))).toEqual([]);
  });

  it('stands beside a selected wire, not on it or its ends', () => {
    const target = { elements: [], wire: 'w1', node: null };
    const box = toolbarAnchor(FEEDERS, m, target, view, desktop)!;
    const around = toolbarObstacles(FEEDERS, m, target, view, desktop);
    const r = spotRect(placeContextualToolbar(box, size, desktop, around), box, size, desktop);
    expect(around.filter((o) => o.weight >= WEIGHT.ownWire && hit(r, o))).toEqual([]);
  });

  it('has no place for a selection that is off screen', () => {
    const target = { elements: ['QF1'], wire: null, node: null };
    expect(toolbarAnchor(FEEDERS, m, target, { ...view, x: -3000 }, desktop)).toBeNull();
  });
});

describe('a breaker dragged down in its row', () => {
  const bar = { width: 249, height: 40 };
  const row = (by: number): DiagramFile => {
    const d: DiagramFile = { version: '1', elements: [], wires: [], buses: [{ id: 'B1', layout: { at: [430, 330], span: 760 } }], layout: {} };
    for (let i = 1; i <= 6; i++) {
      const x = 168 + 92 * i;
      const motor = i === 3;
      d.elements.push({ id: `F${i}`, kind: 'breaker', params: { In: 16, tripCurve: 'C', poles: 1 } }, { id: `L${i}`, kind: motor ? 'async-motor' : 'load', params: { P: 3 } });
      Object.assign(d.layout!, { [`F${i}`]: { at: [x, 400 + (i === 4 ? by : 0)] }, [`L${i}`]: { at: [x, motor ? 610 : 550] } });
      d.wires!.push({ id: `a${i}`, ends: ['B1', `F${i}.t1`] }, { id: `b${i}`, ends: [`F${i}.t2`, `L${i}.${motor ? 't2' : 't_top'}`] });
    }
    return d;
  };
  it.each([0, 30, 40, 44, 50, 60, 75])('by %i: the bar stays over or under it, on no other part', (by) => {
    const d = row(by);
    const m = compile(d);
    const area = { left: 0, right: 1366, top: 0, bottom: 854 };
    const view = { x: 451, y: 132, scale: 0.902 };
    const target = { elements: ['F4'], wire: null, node: null };
    const box = toolbarAnchor(d, m, target, view, area)!;
    const all = toolbarObstacles(d, m, target, view, area);
    const r = spotRect(placeContextualToolbar(box, bar, area, all), box, bar, area);
    expect(r.left).toBeLessThan(box.left);
    expect(r.right).toBeGreaterThan(box.right);
    expect(all.filter((o) => hit(o, r) && o.weight > WEIGHT.wire)).toEqual([]);
  });
});
