import { describe, expect, it } from 'vitest';
import { touchGestureBase, touchGestureViewport } from '../../src/canvas/touch-gesture';

const view = { tx: 10, ty: 20, scale: 1 };

/** World point under a host-local point for a view. */
const worldAt = (v: { tx: number; ty: number; scale: number }, p: [number, number]) => [
  (p[0] - v.tx) / v.scale,
  (p[1] - v.ty) / v.scale,
];

describe('touchGestureViewport', () => {
  it('spreading two fingers zooms around their midpoint', () => {
    const base = touchGestureBase(view, [
      [100, 100],
      [200, 100],
    ]);
    const next = touchGestureViewport(
      base,
      [
        [50, 100],
        [250, 100],
      ],
      0.1,
      8,
    );
    expect(next.scale).toBeCloseTo(2);
    // The midpoint (150, 100) shows the same world point as before.
    expect(worldAt(next, [150, 100])).toEqual(worldAt(view, [150, 100]));
  });

  it('a pinch that also drifts pans with the midpoint', () => {
    const base = touchGestureBase(view, [
      [100, 100],
      [200, 100],
    ]);
    const next = touchGestureViewport(
      base,
      [
        [130, 140],
        [330, 140],
      ],
      0.1,
      8,
    );
    expect(next.scale).toBeCloseTo(2);
    // The world point that was under the old midpoint is now under the new one.
    const w0 = worldAt(view, [150, 100]);
    const w1 = worldAt(next, [230, 140]);
    expect(w1[0]).toBeCloseTo(w0[0]);
    expect(w1[1]).toBeCloseTo(w0[1]);
  });

  it('clamps the scale', () => {
    const base = touchGestureBase(view, [
      [100, 100],
      [110, 100],
    ]);
    const next = touchGestureViewport(
      base,
      [
        [0, 100],
        [1000, 100],
      ],
      0.1,
      8,
    );
    expect(next.scale).toBe(8);
  });

  it('one finger pans without zooming', () => {
    const base = touchGestureBase(view, [[100, 100]]);
    const next = touchGestureViewport(base, [[140, 90]], 0.1, 8);
    expect(next).toEqual({ tx: 50, ty: 10, scale: 1 });
  });

  it('a fresh base on the live view is continuous (no jump)', () => {
    const base = touchGestureBase(view, [
      [100, 100],
      [200, 100],
    ]);
    const pinched = touchGestureViewport(
      base,
      [
        [50, 100],
        [250, 100],
      ],
      0.1,
      8,
    );
    // Lift the first finger: re-base on the remaining one, unmoved.
    const rebased = touchGestureBase(pinched, [[250, 100]]);
    expect(touchGestureViewport(rebased, [[250, 100]], 0.1, 8)).toEqual(pinched);
  });
});
