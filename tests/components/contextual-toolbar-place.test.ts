import { describe, expect, it } from 'vitest';
import {
  isUpright,
  placeContextualToolbar,
  spotRect,
  WEIGHT,
  type Obstacle,
  type ScreenBox,
} from '../../src/components/contextual-toolbar-place';
import { toolbarAnchor, toolbarObstacles } from '../../src/components/contextual-toolbar-scene';
import { compile } from '../../src/compiler';
import type { DiagramFile } from '../../src/model';

const size = { long: 140, short: 38 };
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

  it('keeps its place unless another is clearly better', () => {
    const box = { left: 400, right: 430, top: 300, bottom: 360 };
    const now = { side: 'left', gap: 14, along: 0 } as const;
    expect(placeContextualToolbar(box, size, desktop, [], now)).toBe(now);
    const symbol = { left: 340, right: 390, top: 300, bottom: 360, weight: WEIGHT.symbol };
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

  it('stands upright between the feeders, clear of symbols, wires and own pins', () => {
    const target = { elements: ['QF1'], wire: null, node: null };
    const box = toolbarAnchor(FEEDERS, m, target, view, desktop)!;
    const around = toolbarObstacles(FEEDERS, m, target, view, desktop);
    expect(around.some((o) => o.weight === WEIGHT.ownPin)).toBe(true);
    expect(around.some((o) => o.weight === WEIGHT.ownWire)).toBe(true);
    const spot = placeContextualToolbar(box, size, desktop, around);
    expect(isUpright(spot.side)).toBe(true);
    const r = spotRect(spot, box, size, desktop);
    expect(around.filter((o) => hit(r, o))).toEqual([]);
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
