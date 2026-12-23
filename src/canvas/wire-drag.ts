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

import { targetBox } from '../health/present';
import { useEditorStore } from '../store';
import type { WireEndSpec } from '../store';
import { endOwner } from '../store/group-move';
import type { TerminalRef, WireEnd } from '../model';
import { hitAnnotation, hitElement, hitElementLabel, hitTerminal, hitWire } from './hit-test';
import { resolveWireTarget } from './resolve-wire-target';
import type { ToolContext } from './tools/types';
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

/** Below this zoom pin dots are hidden on touch (`data-overview`): they would
 *  be larger than the symbols they belong to. */
export const PIN_DOT_MIN_SCALE = 0.5;
/** Reach of a finger press onto a pin of the device it hit, screen px. */
const TOUCH_PIN_REACH = 22;
/** …and onto a pin it just missed on empty canvas (never over 8 world units,
 *  or a zoomed-out drawing would leave nowhere to pan from). */
const TOUCH_PIN_MISS = 14;
const TOUCH_PIN_MISS_WORLD = 8;

/**
 * The pin a finger pressed, for tools where a press on a device otherwise
 * moves it: a drag from here draws a wire. A direct hit on the dot counts, and
 * so does a press on the device's outer part near a pin: within reach, and
 * closer to the pin than halfway to the device's centre, so the middle always
 * moves the device. Only pins that show their dot count.
 */
export function touchPinAt(
  target: EventTarget | null,
  client: readonly [number, number],
  ctx: ToolContext,
): TerminalRef | null {
  if (!(target instanceof Element)) return null;
  const direct = target.closest('[data-terminal-id]')?.getAttribute('data-terminal-id');
  if (direct) return direct as TerminalRef;
  if (hitAnnotation(target) || hitElementLabel(target) || hitWire(target)) return null;
  // Grips and markers draw on top of a selected device.
  if (target.closest('[class*="-handle"], .ole-health-marker')) return null;
  const { internal, selection } = useEditorStore.getState();
  const { scale } = ctx.viewport.getViewport();
  const cursor = ctx.viewport.screenToSvg(client[0], client[1]);
  const body = hitElement(target);
  let centre: [number, number] | null = null;
  if (body) {
    const r = target.closest('[data-element-id]')!.getBoundingClientRect();
    centre = ctx.viewport.screenToSvg(r.left + r.width / 2, r.top + r.height / 2);
  }
  let best: TerminalRef | null = null;
  let bestD = Infinity;
  for (const t of internal.terminals.values()) {
    if (body && t.elementId !== body) continue;
    if (scale < PIN_DOT_MIN_SCALE && !selection.includes(t.elementId)) continue;
    const d = Math.hypot(t.world[0] - cursor[0], t.world[1] - cursor[1]);
    const reach = centre
      ? Math.min(
          TOUCH_PIN_REACH / scale,
          Math.hypot(t.world[0] - centre[0], t.world[1] - centre[1]) / 2,
        )
      : Math.min(TOUCH_PIN_MISS / scale, TOUCH_PIN_MISS_WORLD);
    if (d <= reach && d < bestD) {
      bestD = d;
      best = t.ref;
    }
  }
  return best;
}

/** Reach of the mouse beside a pin's dot, screen px. */
const MOUSE_PIN_REACH = 8;

/**
 * The pin a mouse is on: a drag from here pulls a wire, and from anywhere else
 * on the device moves it, selected or not. The hover shows the answer
 * (`useHoverHighlight`) and the select tool's press asks the same question.
 *
 * On the device a pin has a third of the way to the middle, dot or no
 * dot, so that even the smallest symbol keeps a part to move it by.
 */
export function pinUnder(
  target: EventTarget | null,
  client: readonly [number, number],
  viewport: Pick<ToolContext['viewport'], 'screenToSvg' | 'getViewport'>,
): TerminalRef | null {
  if (!(target instanceof Element)) return null;
  const dot = target.closest('[data-terminal-id]')?.getAttribute('data-terminal-id') as TerminalRef | null | undefined;
  const { internal } = useEditorStore.getState();
  const id = hitElement(target);
  const box = id && internal.elements.has(id) ? targetBox(internal, id) : null;
  if (!id || !box) return dot ?? null;
  const [x, y] = viewport.screenToSvg(client[0], client[1]);
  // The part of a dot that sticks out is the pin's alone.
  if (dot && (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY)) return dot;
  const middle = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  const side = Math.max(box.maxX - box.minX, box.maxY - box.minY);
  let best: TerminalRef | null = null;
  let bestD = Infinity;
  for (const ref of dot ? [dot] : (internal.elementToTerminals.get(id) ?? [])) {
    const [px, py] = internal.terminals.get(ref)!.world;
    const d = Math.hypot(px - x, py - y);
    const share = Math.max(Math.hypot(px - middle[0], py - middle[1]) / 3, side / 8);
    const reach = dot ? share : Math.min(MOUSE_PIN_REACH / viewport.getViewport().scale, share);
    if (d <= reach && d < bestD) [best, bestD] = [ref, d];
  }
  return best;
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
  skip?: string,
): { wireId: string; at: [number, number] } | null {
  const renders = useEditorStore.getState().internal.wireRenders;
  let best: { wireId: string; at: [number, number] } | null = null;
  let bestD = worldTol;
  for (const r of renders.values()) {
    if (r.path.length < 2 || r.wireId === skip) continue;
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
 * junction, or the nearest point of a bus axis. Ties go to the pin. With
 * `devices`, only their pins.
 */
export function nearestConnectableWithin(
  cursor: [number, number],
  worldTol: number,
  devices: readonly string[] = [],
): WireEnd | null {
  const m = useEditorStore.getState().internal;
  let best: WireEnd | null = null;
  let bestD = worldTol;
  const consider = (end: WireEnd, p: readonly [number, number]) => {
    if (devices.length && !devices.includes(endOwner(end))) return;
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

/** The devices with pins whose symbol covers `cursor`. By the box, since a symbol is
 *  mostly thin strokes with nothing to hit between them. This is the only
 *  measure of what counts as on a device for a wire. */
function devicesAt([x, y]: readonly [number, number]): string[] {
  const m = useEditorStore.getState().internal;
  return [...m.elementToTerminals].flatMap(([id, pins]) => {
    const box = pins.length ? targetBox(m, id) : null;
    const on = box && x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
    return on ? [id] : [];
  });
}

/** The wire whose end is being put down: what its other end is on (null: a
 *  spot that is nothing yet) and, when it is there already, the wire. */
export interface PulledWire {
  from: WireEnd | null;
  moves?: string;
}

/**
 * The pin meant by letting go on a device beside its pins: the nearest free
 * one, else the nearest. Not one the wire's other end is joined to already. On
 * the wire's own device it is the end it comes from, so nothing is drawn: any
 * other pin would short the device. Null when there is no such pin.
 */
function pinOfDevice(cursor: readonly [number, number], devices: string[], { from, moves }: PulledWire): WireEnd | null {
  const { internal: m, diagram } = useEditorStore.getState();
  const own = from ? endOwner(from) : null;
  const taken = new Set<WireEnd>();
  const joined = new Set<WireEnd>();
  for (const { id, ends } of diagram.wires ?? []) {
    if (id === moves) continue;
    for (const k of [0, 1]) {
      taken.add(ends[k]);
      if (ends[1 - k] === from) joined.add(ends[k]);
    }
  }
  let best: WireEnd | null = null;
  let bestD = Infinity;
  for (const id of devices) {
    if (id === own) continue;
    for (const ref of m.elementToTerminals.get(id) ?? []) {
      if (joined.has(ref)) continue;
      const { world } = m.terminals.get(ref)!;
      const d = Math.hypot(world[0] - cursor[0], world[1] - cursor[1]) + (taken.has(ref) ? 1e6 : 0);
      if (d < bestD) [best, bestD] = [ref, d];
    }
  }
  return best ?? (own && devices.includes(own) ? from : null);
}

/** A press on a device's body starts at its nearest pin: a loose end inside
 *  the symbol is never what was meant. Null off every device, and on a pin, joint, bus or wire, which have their own answer. */
export function pinOfPressedDevice(under: Element | null, cursor: [number, number]): DragTarget | null {
  if (under && (hitTerminal(under) || hitWire(under))) return null;
  const m = useEditorStore.getState().internal;
  const [x, y] = cursor;
  let best: DragTarget | null = null;
  let bestD = Infinity;
  for (const id of devicesAt(cursor)) {
    for (const ref of m.elementToTerminals.get(id)!) {
      const { world } = m.terminals.get(ref)!;
      const d = Math.hypot(world[0] - x, world[1] - y);
      if (d >= bestD) continue;
      bestD = d;
      best = { spec: { end: ref }, world: [world[0], world[1]], ref, isBus: false, create: false };
    }
  }
  return best;
}

/** Resolve the landing under the cursor into a spec + preview info. A press or
 *  release just off a pin, junction or bus snaps onto it; on/near an existing
 *  wire it taps a junction into it; empty space drops one. With `pulled`, a
 *  release anywhere on a device goes to one of its pins (`pinOfDevice`). */
export function resolveDragTarget(
  under: Element | null,
  cursor: [number, number],
  worldTol: number,
  pulled?: PulledWire,
): DragTarget {
  const skip = pulled?.moves;
  const devices = pulled ? devicesAt(cursor) : [];
  const meant = pulled && devices.length ? pinOfDevice(cursor, devices, pulled) : null;
  let ref = under ? hitTerminal(under) : null;
  if (!ref) {
    // A near miss snaps onto the pin — but a release right on another wire's
    // body taps that wire, unless the pin is where that wire ends anyway.
    const tol = screenTolerances();
    const near = nearestConnectableWithin(cursor, (worldTol * tol.pin) / tol.tap, meant ? devices : []);
    const onWire = under && hitWire(under) !== skip ? hitWire(under) : null;
    const wire = onWire
      ? useEditorStore.getState().diagram.wires?.find((w) => w.id === onWire)
      : undefined;
    if (near && (!wire || wire.ends.includes(near))) ref = near;
    else if (!wire) ref = meant;
  }
  if (ref) {
    const t = resolveWireTarget(ref, cursor);
    if (t) return { spec: { end: ref }, world: t.world, ref, isBus: t.isBus, create: false };
  }
  // Tap an existing wire: prefer the exact DOM hit, else snap to the nearest
  // wire within tolerance (forgiving "drop on the line" gesture).
  let wireId = under && hitWire(under) !== skip ? hitWire(under) : null;
  let tapRaw: [number, number] | null = null;
  if (wireId) {
    const render = useEditorStore.getState().internal.wireRenders.get(wireId);
    tapRaw = render ? nearestOnPath(render.path, cursor) : cursor;
  } else {
    const near = nearestWireWithin(cursor, worldTol, skip);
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
    spec: t.spec,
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
 * is a move, not a join. Failing those, a loose wire end put down on a device
 * goes to one of its pins. Null when nothing is close enough.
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
  if (best) return best;
  const ending = (useEditorStore.getState().diagram.wires ?? []).filter((w) => w.ends.includes(jid));
  if (ending.length !== 1) return null;
  const [{ id, ends }] = ending;
  const pin = pinOfDevice(at, devicesAt(at), { from: ends[0] === jid ? ends[1] : ends[0], moves: id });
  return pin && !sameNode(pin) ? pin : null;
}
