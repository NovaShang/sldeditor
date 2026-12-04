/**
 * Pure math for the viewport's touch gesture (useViewport): one finger pans,
 * two fingers pinch-zoom around their midpoint and pan with it.
 *
 * A gesture is a *base* (the view plus the finger positions when the current
 * set of fingers went down) and the live finger positions. Whenever a finger
 * is added or lifted the caller takes a new base from the current view, so
 * the transition is continuous — the view never jumps when the count changes.
 *
 * Points are host-local CSS px (clientX/Y minus the host rect).
 */

export interface ViewTransform {
  tx: number;
  ty: number;
  scale: number;
}

export interface TouchGestureBase {
  view: ViewTransform;
  /** Midpoint of the fingers (the finger itself when there is one). */
  mid: [number, number];
  /** Distance between the two fingers; 0 for a one-finger base. */
  dist: number;
  /** How many fingers the base was taken with (1 or 2). */
  count: number;
}

function midAndDist(points: readonly [number, number][]): {
  mid: [number, number];
  dist: number;
} {
  if (points.length >= 2) {
    const [a, b] = points;
    return {
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      dist: Math.hypot(b[0] - a[0], b[1] - a[1]),
    };
  }
  return { mid: [points[0][0], points[0][1]], dist: 0 };
}

export function touchGestureBase(
  view: ViewTransform,
  points: readonly [number, number][],
): TouchGestureBase {
  const { mid, dist } = midAndDist(points);
  return {
    view: { ...view },
    mid,
    dist,
    count: Math.min(points.length, 2),
  };
}

/**
 * The view for the live finger positions. The canvas point that was under the
 * base midpoint stays under the live midpoint (pan), and the scale follows the
 * change in finger distance (zoom, clamped to [minScale, maxScale]).
 */
export function touchGestureViewport(
  base: TouchGestureBase,
  points: readonly [number, number][],
  minScale: number,
  maxScale: number,
): ViewTransform {
  if (points.length === 0) return { ...base.view };
  const { mid, dist } = midAndDist(points);
  let scale = base.view.scale;
  if (base.count >= 2 && points.length >= 2 && base.dist > 0) {
    scale = Math.min(maxScale, Math.max(minScale, base.view.scale * (dist / base.dist)));
  }
  const k = scale / base.view.scale;
  return {
    tx: mid[0] - (base.mid[0] - base.view.tx) * k,
    ty: mid[1] - (base.mid[1] - base.view.ty) * k,
    scale,
  };
}
