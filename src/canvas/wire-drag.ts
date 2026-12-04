/**
 * Shared wire-drag resolution.
 *
 * Turns a press/release point into a `WireEndSpec` plus preview info. Used by
 * both the dedicated WireTool and the SelectTool's "drag a wire out of a
 * selected element's terminal" gesture, so the two behave identically: each end
 * resolves independently to an existing connectable (device pin, bus, or
 * junction), a tap onto an existing wire, or empty space — which mints a new
 * junction (a "free end"). This is the single source of truth for that logic.
 */

import { useEditorStore } from '../store';
import type { WireEndSpec } from '../store';
import type { WireEnd } from '../model';
import { hitTerminal, hitWire } from './hit-test';
import { resolveWireTarget } from './resolve-wire-target';
import type { WireTarget } from './wire-target-bus';

const GRID = 10;
const snap = (v: number): number => Math.round(v / GRID) * GRID;
/** Screen-px radius within which a release snaps onto an existing wire (taps a
 *  junction). Wider than the wire's own hit region so near-misses still land. */
export const SCREEN_TAP_TOL = 16;
/** Screen-px radius within which a press/release snaps onto a pin, junction
 *  or bus it just missed. A pin's hit circle is only ~11 px across, and a
 *  near miss used to mint a loose junction beside the pin instead. */
export const SCREEN_PIN_TOL = 14;

/** The same two radii for a finger (coarse primary pointer). At a phone's
 *  fit-to-screen zoom a pin is 2–3 px across and the fingertip covers ~40 px,
 *  so the desktop radii almost never catch the pin the user meant. Pins sit
 *  ≥ 10 world units apart and the nearest one wins, so a wide radius picks
 *  the closest pin rather than a wrong one. */
export const COARSE_SCREEN_TAP_TOL = 22;
export const COARSE_SCREEN_PIN_TOL = 28;

function coarsePointer(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** Screen-px snap radii for the current primary pointer. */
export function screenTolerances(): { tap: number; pin: number } {
  return coarsePointer()
    ? { tap: COARSE_SCREEN_TAP_TOL, pin: COARSE_SCREEN_PIN_TOL }
    : { tap: SCREEN_TAP_TOL, pin: SCREEN_PIN_TOL };
}

/** Where a press/release at `cursor` would land, for both preview and commit. */
export interface DragTarget {
  spec: WireEndSpec;
  world: [number, number];
  ref: WireEnd | null;
  isBus: boolean;
  create: boolean;
}

/** Nearest point on a polyline to `pt` (for a clean tap onto a wire). */
function nearestOnPath(path: [number, number][], pt: [number, number]): [number, number] {
  let best: [number, number] = path[0];
  let bestD = Infinity;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, ay] = path[i];
    const [bx, by] = path[i + 1];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = (px - pt[0]) ** 2 + (py - pt[1]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = [px, py];
    }
  }
  return best;
}

export function elementUnder(clientX: number, clientY: number): Element | null {
  return typeof document !== 'undefined'
    ? document.elementFromPoint(clientX, clientY)
    : null;
}

/** Nearest existing wire whose rendered path passes within `worldTol` of the
 *  cursor, with the snap point on it. Lets a tap land without pixel-precision. */
function nearestWireWithin(
  cursor: [number, number],
  worldTol: number,
): { wireId: string; at: [number, number] } | null {
  const renders = useEditorStore.getState().internal.wireRenders;
  let best: { wireId: string; at: [number, number] } | null = null;
  let bestD = worldTol;
  for (const r of renders.values()) {
    if (r.path.length < 2) continue;
    const p = nearestOnPath(r.path, cursor);
    const d = Math.hypot(p[0] - cursor[0], p[1] - cursor[1]);
    if (d <= bestD) {
      bestD = d;
      best = { wireId: r.wireId, at: p };
    }
  }
  return best;
}

/**
 * The connectable nearest the cursor within `worldTol`: a device pin, a
 * junction, or the nearest point of a bus axis. Ties go to the pin.
 */
export function nearestConnectableWithin(
  cursor: [number, number],
  worldTol: number,
): WireEnd | null {
  const m = useEditorStore.getState().internal;
  let best: WireEnd | null = null;
  let bestD = worldTol;
  const consider = (end: WireEnd, p: readonly [number, number]) => {
    const d = Math.hypot(p[0] - cursor[0], p[1] - cursor[1]);
    if (d < bestD || (d === bestD && best === null)) {
      bestD = d;
      best = end;
    }
  };
  for (const t of m.terminals.values()) consider(t.ref, t.world);
  for (const [id, rj] of m.junctions) consider(id, rj.world);
  for (const [id, rb] of m.buses) {
    const { axis, at: c, span } = rb.geometry;
    const half = span / 2;
    const p: [number, number] =
      axis === 'x'
        ? [Math.max(c[0] - half, Math.min(c[0] + half, cursor[0])), c[1]]
        : [c[0], Math.max(c[1] - half, Math.min(c[1] + half, cursor[1]))];
    consider(id, p);
  }
  return best;
}

/** Resolve the landing under the cursor into a spec + preview info. A press or
 *  release just off a pin, junction or bus snaps onto it; on/near an existing
 *  wire it taps a junction into it; empty space drops one. */
export function resolveDragTarget(
  under: Element | null,
  cursor: [number, number],
  worldTol: number,
): DragTarget {
  let ref = under ? hitTerminal(under) : null;
  if (!ref) {
    // A near miss snaps onto the pin — but a release right on another wire's
    // body taps that wire, unless the pin is where that wire ends anyway.
    const tol = screenTolerances();
    const near = nearestConnectableWithin(cursor, (worldTol * tol.pin) / tol.tap);
    const onWire = under ? hitWire(under) : null;
    const wire = onWire
      ? useEditorStore.getState().diagram.wires?.find((w) => w.id === onWire)
      : undefined;
    if (near && (!wire || wire.ends.includes(near))) ref = near;
  }
  if (ref) {
    const t = resolveWireTarget(ref, cursor);
    if (t) return { spec: { end: ref }, world: t.world, ref, isBus: t.isBus, create: false };
  }
  // Tap an existing wire: prefer the exact DOM hit, else snap to the nearest
  // wire within tolerance (forgiving "drop on the line" gesture).
  let wireId = under ? hitWire(under) : null;
  let tapRaw: [number, number] | null = null;
  if (wireId) {
    const render = useEditorStore.getState().internal.wireRenders.get(wireId);
    tapRaw = render ? nearestOnPath(render.path, cursor) : cursor;
  } else {
    const near = nearestWireWithin(cursor, worldTol);
    if (near) {
      wireId = near.wireId;
      tapRaw = near.at;
    }
  }
  if (wireId && tapRaw) {
    const at: [number, number] = [snap(tapRaw[0]), snap(tapRaw[1])];
    return { spec: { onWire: wireId, at }, world: at, ref: null, isBus: false, create: true };
  }
  const at: [number, number] = [snap(cursor[0]), snap(cursor[1])];
  return { spec: { junctionAt: at }, world: at, ref: null, isBus: false, create: true };
}

/** Convert the screen-px tap tolerance (finger or mouse, see
 *  `screenTolerances`) to world units at the current zoom. */
export function worldTolAt(
  ctx: { viewport: { screenToSvg: (x: number, y: number) => [number, number] } },
  clientX: number,
  clientY: number,
): number {
  const a = ctx.viewport.screenToSvg(clientX, clientY);
  const b = ctx.viewport.screenToSvg(clientX + screenTolerances().tap, clientY);
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

export function toWireTarget(t: DragTarget): WireTarget {
  return {
    ref: t.ref,
    world: t.world,
    isBus: t.isBus,
    ...(t.create ? { create: 'junction' as const } : {}),
  };
}

/** Same landing → the gesture is a no-op and should cancel. */
export function sameLanding(a: DragTarget, b: DragTarget): boolean {
  if (a.ref && b.ref) return a.ref === b.ref;
  if (!a.ref && !b.ref) return a.world[0] === b.world[0] && a.world[1] === b.world[1];
  return false;
}

/**
 * The connection point a dragged junction was dropped on, by geometry (the
 * junction itself is under the cursor, so a DOM hit would only find it): the
 * nearest device pin within `worldTol`, else another junction, else a bus
 * whose axis passes within `worldTol`. Points already on the junction's own
 * node are skipped — dropping a wire's end back onto the pin it comes from
 * is a move, not a join. Null when nothing is close enough.
 */
export function junctionLanding(
  jid: string,
  at: [number, number],
  worldTol: number,
): WireEnd | null {
  const m = useEditorStore.getState().internal;
  const own = m.terminalToNode.get(jid);
  const sameNode = (end: WireEnd) => own !== undefined && m.terminalToNode.get(end) === own;
  let best: WireEnd | null = null;
  let bestD = worldTol;
  const consider = (end: WireEnd, p: readonly [number, number]) => {
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d <= bestD && !sameNode(end)) {
      bestD = d;
      best = end;
    }
  };
  for (const t of m.terminals.values()) consider(t.ref, t.world);
  if (best) return best;
  for (const [id, rj] of m.junctions) if (id !== jid) consider(id, rj.world);
  if (best) return best;
  for (const [id, rb] of m.buses) {
    const { axis, at: c, span } = rb.geometry;
    const half = span / 2;
    const p: [number, number] =
      axis === 'x'
        ? [Math.max(c[0] - half, Math.min(c[0] + half, at[0])), c[1]]
        : [c[0], Math.max(c[1] - half, Math.min(c[1] + half, at[1]))];
    consider(id, p);
  }
  return best;
}
