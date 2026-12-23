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

import { isEarthName } from '../health/check';
import { targetBox } from '../health/present';
import { useEditorStore } from '../store';
import type { WireEndSpec } from '../store';
import { isLooseEnd } from '../store/connect-wire';
import { hostsOf, settle, wireAt, type Leaving } from '../store/crossing';
import { endOwner } from '../store/group-move';
import { Nets } from '../store/known-nets';
import { mayGoOn } from '../store/touching-pins';
import type { InternalModel } from '../compiler';
import { roleOfPin, type TerminalRef, type Wire, type WireEnd, type WireId } from '../model';
import { hitElement, hitTerminal, hitWire } from './hit-test';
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

/** Zoomed out, a radius above covers half a symbol; its PE, N and gate pins
 *  must be aimed at this closely, world units. */
const AUX_PIN_REACH = 10;
/** Half the width a wire can be hit in, world units (`.ole-wire-hit`). */
const WIRE_HALF = 6;
/** A pin has to be this much nearer than one before it to be the one meant. */
const NEAR_TIE = 6;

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

/** Below this zoom the canvas is an overview (`data-overview`): on touch pin
 *  dots shrink or go, they would be larger than the symbols they belong to. */
export const PIN_DOT_MIN_SCALE = 0.5;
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
  /** The wires it goes on. */
  hosts?: WireId[];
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
  skip?: (id: WireId) => boolean,
): { wireId: string; at: [number, number] } | null {
  const renders = useEditorStore.getState().internal.wireRenders;
  let best: { wireId: string; at: [number, number] } | null = null;
  let bestD = worldTol;
  for (const r of renders.values()) {
    if (r.path.length < 2 || skip?.(r.wireId)) continue;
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
 * junction, or the nearest point of a bus axis. Ties go to the pin. Inside a
 * symbol its PE, N and gate pins only count from close by (`AUX_PIN_REACH`),
 * unless the wire comes from such a pin.
 */
export function nearestConnectableWithin(
  cursor: [number, number],
  worldTol: number,
  from?: WireEnd | null,
): WireEnd | null {
  const m = useEditorStore.getState().internal;
  let best: WireEnd | null = null;
  let bestD = worldTol;
  let covering: string[] | undefined;
  const inside = () => (covering ??= devicesAt(cursor));
  const consider = (end: WireEnd, p: readonly [number, number]) => {
    const d = Math.hypot(p[0] - cursor[0], p[1] - cursor[1]);
    if (d > AUX_PIN_REACH && d <= bestD && pinRole(m, end) && !(from && pinRole(m, from)) && inside().includes(endOwner(end))) return;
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

/** What a pin is for besides the main circuit: the PE / N pins of a symbol,
 *  poles designated so, and a gate. */
function pinRole(m: InternalModel, ref: WireEnd): 'pe' | 'n' | 'gate' | null {
  const t = m.terminals.get(ref as TerminalRef);
  return t ? (t.role ?? roleOfPin(m.elements.get(t.elementId)?.libraryDef, t.pin)) : null;
}

/** Symbols whose main pins may stand on earth. Any other without a PE pin is
 *  not where a PE conductor is meant to end. */
const ON_EARTH = new Set(['earth', 'terminal', 'terminal-block', 'arrester', 'ngr', 'earthing-switch', 'busbar', 'continuation-in', 'continuation-out']);

/** Whether a wire from `end` is a PE or N conductor: by its pin, the name of
 *  its bus, or from a joint by all that hangs on it. */
function conductorRole(end: WireEnd, wires: readonly Wire[]): 'pe' | 'n' | null {
  const { internal: m } = useEditorStore.getState();
  const own = (e: WireEnd) => {
    const bus = m.buses.get(e)?.bus;
    if (bus) return isEarthName(bus.name) ? 'pe' : bus.name?.trim().toUpperCase() === 'N' ? 'n' : null;
    if (m.elements.get(endOwner(e))?.element.kind === 'earth') return 'pe';
    const role = pinRole(m, e);
    return role === 'gate' ? null : role;
  };
  if (!m.junctions.has(end)) return own(end);
  const seen = new Set<WireEnd>([end]);
  const roles = new Set<'pe' | 'n' | null>();
  for (const e of seen) {
    if (!m.junctions.has(e)) {
      roles.add(own(e));
      continue;
    }
    for (const { ends } of wires) if (ends.includes(e)) seen.add(ends[ends[0] === e ? 1 : 0]);
  }
  return roles.size === 1 ? [...roles][0] : null;
}

/**
 * The pin meant by letting go on a device beside its pins: the nearest free
 * main one, else the nearest main one. A PE or N conductor goes to a pin of
 * its own kind; an N one without such a pin to a main pin (a coil, a lamp), a
 * PE one only where that makes sense. AC and DC pins are not mixed up where
 * the symbol has both.
 *
 * On the wire's own device, and on one it already feeds, it is the end the
 * wire comes from, so nothing is drawn: the other pin would bridge the device.
 * Null when there is no such pin.
 */
function pinOfDevice(cursor: readonly [number, number], devices: string[], { from, moves }: PulledWire): WireEnd | null {
  const { internal: m, diagram } = useEditorStore.getState();
  const wires = (diagram.wires ?? []).filter((w) => w.id !== moves);
  const role = from ? conductorRole(from, wires) : null;
  const current = (ref: WireEnd) => {
    const t = m.terminals.get(ref as TerminalRef);
    return t && m.elements.get(t.elementId)?.libraryDef?.terminals.find((p) => p.id === t.pin)?.current;
  };
  const source = from ? current(from) : undefined;
  const taken = new Set<WireEnd>();
  const joined = new Set<WireEnd>();
  for (const { ends } of wires) {
    for (const k of [0, 1]) {
      taken.add(ends[k]);
      if (ends[1 - k] === from) joined.add(ends[k]);
    }
  }
  let best: WireEnd | null = null;
  let bestRank = Infinity;
  let nothing = false;
  for (const id of devices) {
    const refs = m.elementToTerminals.get(id)!;
    const main = refs.filter((r) => !pinRole(m, r));
    const alike = role ? refs.filter((r) => pinRole(m, r) === role) : main;
    const fits = alike.length ? alike : role === 'pe' && !ON_EARTH.has(m.elements.get(id)!.element.kind) ? [] : main;
    if ((from && id === endOwner(from)) || (fits.length < 3 && refs.some((r) => joined.has(r)))) {
      nothing = true;
      continue;
    }
    for (const ref of fits) {
      if (joined.has(ref)) continue;
      const { world } = m.terminals.get(ref as TerminalRef)!;
      const other = source && current(ref) && current(ref) !== source;
      const rank = Math.hypot(world[0] - cursor[0], world[1] - cursor[1]) + (taken.has(ref) ? 1e6 : 0) + (other ? 1e7 : 0);
      // Two as near as each other: the first one is the incoming side.
      if (rank < bestRank - NEAR_TIE) [best, bestRank] = [ref, rank];
    }
  }
  return best ?? (nothing ? from : null);
}

/** A press on a device's body starts at its nearest pin, a PE or N one only
 *  within `reach`: a loose end inside the symbol is never what was meant. Null
 *  off every device, and on a pin, joint, bus or wire, which have their own
 *  answer. */
export function pinOfPressedDevice(under: Element | null, cursor: [number, number], reach = 0): DragTarget | null {
  if (under && (hitTerminal(under) || hitWire(under))) return null;
  const m = useEditorStore.getState().internal;
  let best: DragTarget | null = null;
  let bestD = Infinity;
  for (const id of devicesAt(cursor)) {
    for (const ref of m.elementToTerminals.get(id)!) {
      const { world } = m.terminals.get(ref)!;
      let d = Math.hypot(world[0] - cursor[0], world[1] - cursor[1]);
      if (pinRole(m, ref) && d > Math.min(reach, AUX_PIN_REACH)) d += 1e6;
      if (d >= bestD) continue;
      bestD = d;
      best = { spec: { end: ref }, world: [world[0], world[1]], ref, isBus: false, create: false };
    }
  }
  return best;
}

/**
 * Where a wire being pulled ends if it is let go at `e`. The preview and the
 * release both take this answer. Ask while the canvas is still in the state of
 * the pull (`tool-wire`): that decides what can be hit.
 */
export function wireLanding(e: PointerEvent, viewport: ToolContext['viewport'], pulled: PulledWire): DragTarget {
  return resolveDragTarget(
    // The canvas holds the pointer, so `e.target` is not what lies under it.
    elementUnder(e.clientX, e.clientY),
    viewport.screenToSvg(e.clientX, e.clientY),
    worldTolAt({ viewport }, e.clientX, e.clientY),
    pulled,
  );
}

/** Resolve the landing under the cursor into a spec + preview info. A press or
 *  release just off a pin, junction or bus snaps onto it; on/near an existing
 *  wire it taps a junction into it; empty space drops one. With `pulled`, a
 *  release inside a symbol, where nothing else is hit, goes to one of its
 *  pins (`pinOfDevice`). On a crossing it takes every wire there. */
export function resolveDragTarget(
  under: Element | null,
  cursor: [number, number],
  worldTol: number,
  pulled?: PulledWire,
): DragTarget {
  const { diagram, internal } = useEditorStore.getState();
  const old = diagram.wires?.find((w) => w.id === pulled?.moves)?.ends.find((e) => e !== pulled?.from);
  const leaving: Leaving = { wire: pulled?.moves, ...(old && isLooseEnd(diagram, old) ? { joint: old } : {}) };
  const { raw, ...t } = landingUnder(under, cursor, worldTol, pulled);
  const spec = 'junctionAt' in t.spec ? wireAt(diagram, internal, t.spec.junctionAt, leaving) : t.spec;
  if (!spec) return t;
  // How near a crossing is counts from the pointer, not from the grid.
  const aimed = raw && 'onWire' in spec ? settle(diagram, internal, { ...spec, at: raw }, leaving) : null;
  const to = aimed && ('end' in aimed.spec || aimed.through.length) ? aimed : settle(diagram, internal, spec, leaving);
  const hosts = hostsOf(diagram, to);
  const at = to.at ?? t.world;
  if (!('end' in to.spec)) return { ...t, spec: to.spec, world: at, hosts };
  return { ...t, spec: to.spec, world: at, ref: to.spec.end, create: false, ...(hosts.length ? { hosts } : {}) };
}

function landingUnder(
  under: Element | null,
  cursor: [number, number],
  worldTol: number,
  pulled?: PulledWire,
): DragTarget & { /** On a wire, before the grid. */ raw?: [number, number] } {
  const skip = pulled?.moves;
  const skipped = (id: WireId) => id === skip;
  const devices = pulled ? devicesAt(cursor) : [];
  let ref = under ? hitTerminal(under) : null;
  if (!ref) {
    // A near miss snaps onto the pin — but a release right on another wire's
    // body taps that wire, unless the pin is where that wire ends anyway.
    const tol = screenTolerances();
    const near = nearestConnectableWithin(cursor, (worldTol * tol.pin) / tol.tap, pulled?.from);
    const { diagram } = useEditorStore.getState();
    let onWire = under && hitWire(under) !== skip ? hitWire(under) : null;
    // A symbol can lie over the wire that is meant.
    if (!onWire && devices.length) onWire = nearestWireWithin(cursor, WIRE_HALF, skipped)?.wireId ?? null;
    const wire = onWire ? diagram.wires?.find((w) => w.id === onWire) : undefined;
    if (near && (!wire || wire.ends.includes(near))) ref = near;
    // Inside a symbol, on nothing that is drawn.
    else if (!wire && pulled && devices.length) ref = pinOfDevice(cursor, devices, pulled);
  }
  if (ref) {
    const t = resolveWireTarget(ref, cursor);
    if (t) return { spec: { end: ref }, world: t.world, ref, isBus: t.isBus, create: false };
  }
  // Tap an existing wire: prefer the exact DOM hit, else snap to the nearest
  // wire within tolerance (forgiving "drop on the line" gesture).
  let wireId = under && hitWire(under) !== skip ? hitWire(under) : null;
  if (!wireId && devices.length) wireId = nearestWireWithin(cursor, WIRE_HALF, skipped)?.wireId ?? null;
  let tapRaw: [number, number] | null = null;
  if (wireId) {
    const render = useEditorStore.getState().internal.wireRenders.get(wireId);
    tapRaw = render ? nearestOnPath(render.path, cursor) : cursor;
  } else {
    const near = nearestWireWithin(cursor, worldTol, skipped);
    if (near) {
      wireId = near.wireId;
      tapRaw = near.at;
    }
  }
  if (wireId && tapRaw) {
    const at: [number, number] = [snap(tapRaw[0]), snap(tapRaw[1])];
    return { spec: { onWire: wireId, at }, world: at, ref: null, isBus: false, create: true, raw: tapRaw };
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
    ...(t.hosts ? { hosts: t.hosts } : {}),
    ...(t.create ? { create: 'junction' as const } : {}),
  };
}

/** Same landing → the gesture is a no-op and should cancel. */
export function sameLanding(a: DragTarget, b: DragTarget): boolean {
  if (a.ref && b.ref) return a.ref === b.ref;
  if (!a.ref && !b.ref) return a.world[0] === b.world[0] && a.world[1] === b.world[1];
  return false;
}

/** The wire a dragged junction is put down on, and where. Its own wires come
 *  along and are none. `refused`: the two are known to be different, so it is
 *  put there and not joined. */
export function junctionOnWire(
  jid: string,
  at: [number, number],
): { onWire: WireId; at: [number, number]; hosts: WireId[]; refused: boolean } | null {
  const { diagram, internal } = useEditorStore.getState();
  const near = nearestWireWithin(at, WIRE_HALF, (id) => endsWire(jid, id));
  if (!near) return null;
  const spec = { onWire: near.wireId, at: [snap(near.at[0]), snap(near.at[1])] as [number, number] };
  const aimed = settle(diagram, internal, { ...spec, at: near.at }, { joint: jid });
  const to = 'end' in aimed.spec || aimed.through.length ? aimed : settle(diagram, internal, spec, { joint: jid });
  const spot = to.at ?? spec.at;
  // Two phases are not joined by pushing something about.
  const refused = !isLooseEnd(diagram, jid) && !mayGoOn(internal, diagram, jid, { onWire: near.wireId, at: spot });
  return { ...spec, at: spot, hosts: hostsOf(diagram, to), refused };
}

const endsWire = (jid: string, id: WireId) =>
  !!useEditorStore.getState().diagram.wires?.find((w) => w.id === id)?.ends.includes(jid);

/**
 * The connection point a dragged junction was dropped on, by geometry (the
 * junction itself is under the cursor, so a DOM hit would only find it): the
 * nearest device pin within `worldTol`, else another junction, else a bus
 * whose axis passes within `worldTol`. Points already on the junction's own
 * node are skipped — dropping a wire's end back onto the pin it comes from
 * is a move, not a join. Failing those, a loose wire end put down on a device
 * goes to one of its pins. Null when nothing is close enough.
 *
 * A loose end is drawn onto whatever it is put on. Any other junction passes
 * over what is known to be another potential; `refused` asks for just that.
 */
export function junctionLanding(
  jid: string,
  at: [number, number],
  worldTol: number,
  refused = false,
): WireEnd | null {
  const { internal: m, diagram } = useEditorStore.getState();
  const own = m.terminalToNode.get(jid);
  const loose = isLooseEnd(diagram, jid);
  let nets: Nets | undefined;
  const notThis = (end: WireEnd) =>
    (own !== undefined && m.terminalToNode.get(end) === own) ||
    (loose ? refused : (nets ??= new Nets(m, diagram)).agree(jid, end) === refused);
  let best: WireEnd | null = null;
  let bestD = worldTol;
  const consider = (end: WireEnd, p: readonly [number, number]) => {
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d <= bestD && !notThis(end)) {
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
  // On a wire it joins the wire (`junctionOnWire`).
  if (best || nearestWireWithin(at, WIRE_HALF, (id) => endsWire(jid, id))) return best;
  const ending = (useEditorStore.getState().diagram.wires ?? []).filter((w) => w.ends.includes(jid));
  if (ending.length !== 1) return null;
  const [{ id, ends }] = ending;
  const pin = pinOfDevice(at, devicesAt(at), { from: ends[0] === jid ? ends[1] : ends[0], moves: id });
  return pin && !notThis(pin) ? pin : null;
}
