/**
 * Wires as they will be, while a gesture is still going on.
 *
 * Both previews work on the document the release would leave behind, with the
 * compiler's own routing, so they cannot promise a route it then does not draw:
 *
 *  - `previewNewWire`: the wire being pulled (`WirePreview`);
 *  - `previewDrop` / `useLiveModel`: the drawing while things are dragged.
 *
 * Landings and offsets are on the 10-unit grid, so this runs once per grid
 * step and not once per pointer event.
 */

import { useSyncExternalStore } from 'react';
import { compile, dragShowed, keptForEdit, modelWhenMoved, settleWires, withCablesOf, type InternalModel } from '../compiler';
import { findMisreadWires } from '../compiler/wire-clearance';
import type { AnnotationId, DiagramFile, ElementId, TerminalRef, Wire, WireEnd, WireId } from '../model';
import { useCanvasStore, useEditorStore } from '../store';
import type { WireDragFrom, WireEndSpec } from '../store/store';
import { withNewWire, withWireEnd } from '../store/connect-wire';
import { endOwner } from '../store/group-move';
import { applyMoves } from '../store/store';
import { followIn, type Follow } from './follow';
import { transformAttr } from './transform-attr';

type Pt = [number, number];

export interface NewWirePreview {
  /** From the drag's origin to its landing. */
  path: Pt[];
  /** It would be drawn through a symbol or over a pin it is not joined to. */
  misread: boolean;
  /** The wires that are there already, as the new one leaves them. */
  others: InternalModel['wireRenders'];
  /** The others are still as they were; ask again when the pointer rests. */
  rough?: boolean;
}

/** The wire a release would draw, or null when it would draw none. With
 *  `rough` the wires that are there stay as they are. */
export function previewNewWire(
  d: DiagramFile,
  from: Pick<WireDragFrom, 'spec' | 'world' | 'ref' | 'moves'>,
  to: WireEndSpec,
  path?: Pt[],
  rough = false,
): NewWirePreview | null {
  const open = useEditorStore.getState();
  const before = open.diagram === d ? open.internal : compile(d);
  const kept = keptForEdit(d, before);
  const { moves } = from;
  const added = moves
    ? withWireEnd(kept, before, moves.wireId, moves.k, to)
    : withNewWire(kept, from.spec, to, { ...(path ? { path } : {}), model: before });
  const wireId = added?.wireId;
  if (!added || !wireId) return null;
  const still = rough ? new Map(before.wireRenders) : undefined;
  if (moves) still?.delete(moves.wireId);
  const m =
    modelWhenMoved(added.diagram, before, new Map(), still) ?? settleWires(d, before, added.diagram).internal;
  const wire = added.diagram.wires!.find((w) => w.id === wireId)!;
  const route = m.wireRenders.get(wireId)?.path.map((p) => [p[0], p[1]] as Pt);
  if (!route || route.length < 2) return null;
  const others = new Map(
    [...before.wireRenders]
      .filter(([id]) => id !== moves?.wireId)
      // A wire that is tapped comes apart in two on the same line.
      .map(([id, r]) => [id, m.wireRenders.get(id) ?? r]),
  );
  // A wire onto a bus is routed from its other end; show it from the origin.
  const gap = (p: Pt) => Math.hypot(p[0] - from.world[0], p[1] - from.world[1]);
  if (from.ref && m.buses.has(from.ref)) {
    const end = route[0];
    const bus = m.buses.get(from.ref)!.geometry;
    const v = bus.axis === 'x' ? 1 : 0;
    if (Math.abs(end[v] - bus.at[v]) > 0.5) route.reverse();
  } else {
    if (gap(route[route.length - 1]) < gap(route[0])) route.reverse();
    // The new connection makes auto-layout move the device: the route starts
    // where the pin will be, not where the pointer pressed.
    if (gap(route[0]) > 0.5) return null;
  }
  return { path: route, misread: findMisreadWires([wire], m).length > 0, others, ...(rough ? { rough } : {}) };
}

/** Like `slow`, for a wire being pulled. */
let slowPull = 0;

/**
 * `previewNewWire`, in step with the pointer: where drawing all wires again
 * takes too long, the pulled one alone runs along and the others follow when
 * the pointer rests (`rested`).
 */
export function previewPulled(
  d: DiagramFile,
  from: Pick<WireDragFrom, 'spec' | 'world' | 'ref' | 'moves'>,
  to: WireEndSpec,
  path: Pt[] | undefined,
  rested: boolean,
): NewWirePreview | null {
  if (!rested && slowPull >= 2) return previewNewWire(d, from, to, path, true);
  const at = performance.now();
  const out = previewNewWire(d, from, to, path);
  slowPull = slower(slowPull, performance.now() - at);
  return out;
}

/** The wire is let go. */
export function endPull(): void {
  slowPull = 0;
}

// ---- Dragging what is there ----------------------------------------------

/** What a drag would do if it ended here. */
export interface Drop {
  /** Offset of every device, bus and joint the drag carries. */
  deltas: ReadonlyMap<ElementId, Pt>;
  annotations?: ReadonlyMap<AnnotationId, Pt>;
  sheet?: { id: string; by: Pt };
  /** Wires it adds between pins that then meet. */
  adds?: readonly Wire[];
  /** The edit the release makes, when it does more than that; `key` tells one such edit from the next. */
  edit?: { key: string; apply: (d: DiagramFile) => DiagramFile };
}

interface Live {
  /** The model the drag started from; the preview dies with it. */
  base: InternalModel;
  /** The model the release would leave behind. */
  after: InternalModel;
  key: string;
}

let live: Live | null = null;
let follow: Follow | null = null;
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};

/**
 * Routing every wire again takes a few milliseconds, on a big tangled drawing
 * more than a frame has. Then only the wires on the dragged devices are routed
 * at every step and the others catch up as soon as the pointer rests. Where
 * even those are too many, they take turns: the rest keep their shape and are
 * drawn out to where the device now is.
 */
const BUDGET = 6; // ms
export const REST = 60; // ms
const slower = (slow: number, took: number) => (took <= BUDGET ? 0 : took > 3 * BUDGET ? 2 : slow + 1);
/** Steps in a row that took too long; 2 or more: in a hurry. */
let slow = 0;
/** In a hurry: how many wires are routed at a step, and whose turn it is. */
let share = Infinity;
let turn = 0;
/** The routes that the wires still waiting for their turn were last given. */
const shapes = new Map<WireId, Pt[]>();
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Show the drawing as it will be if the drag ends here: what is dragged, with
 * all that belongs to it, and the wires. Null ends the preview; call it before
 * the edit is made.
 */
export function previewDrop(host: Element, drop: Drop | null): void {
  clearTimeout(timer);
  if (!drop) {
    follow?.release();
    follow = null;
    host.removeAttribute('data-moving');
    slow = 0;
    share = Infinity;
    shapes.clear();
    if (!live) return;
    // The drop that may follow leaves the texts where they were seen.
    dragShowed(live.base, live.after);
    live = null;
    tell();
    return;
  }
  const { internal } = useEditorStore.getState();
  const key = drop.edit?.key ?? [...drop.deltas].join(';');
  if (live?.base !== internal || live.key !== key) {
    const all = () => {
      shapes.clear();
      const at = performance.now();
      const after = keepingRenders(modelAfter(drop, false), live?.after ?? internal);
      const took = performance.now() - at;
      slow = slower(slow, took);
      live = { base: internal, after, key };
    };
    if (slow < 2) all();
    else {
      const at = performance.now();
      live = { base: internal, after: modelAfter(drop, true), key };
      const took = performance.now() - at;
      if (took > BUDGET) share = Math.max(1, Math.floor(Math.min(share, pulledCount) / 2));
      else if (took < BUDGET / 2) share += 1;
      timer = setTimeout(() => {
        all();
        tell();
      }, REST);
    }
    tell();
  }
  follow ??= followIn(host);
  host.setAttribute('data-moving', '');
  const by = ([dx, dy]: Pt) => (dx || dy ? `translate(${dx} ${dy})` : '');
  // Not only what is dragged: a drawing without positions of its own is laid
  // out afresh around it.
  const objects = new Map<string, string>();
  for (const from of [internal.layout, internal.buses, internal.junctions]) {
    for (const id of from.keys()) {
      const t = transformOf(id, internal, live!.after) ?? by(drop.deltas.get(id) ?? [0, 0]);
      if (t) objects.set(id, t);
    }
  }
  follow.show(
    objects,
    drop.annotations && new Map([...drop.annotations].map(([id, d]) => [id, by(d)])),
    drop.sheet && new Map([[drop.sheet.id, by(drop.sheet.by)]]),
  );
}

/** While a wire is pulled: draw the others as they will run then. */
export function previewOthers(wireRenders: InternalModel['wireRenders'] | null): void {
  const base = useEditorStore.getState().internal;
  if (!wireRenders && !live) return;
  live = wireRenders && { base, after: { ...base, wireRenders }, key: 'wire' };
  tell();
}

/** Wires with one end on what is dragged, at the last hurried step. */
let pulledCount = 0;

/** `hurried`: only the wires on what moved are routed. */
function modelAfter({ deltas, adds, edit }: Drop, hurried: boolean): InternalModel {
  const { diagram, internal } = useEditorStore.getState();
  if (!edit && [...deltas.values()].every(([dx, dy]) => dx === 0 && dy === 0)) return internal;
  // A cable that gave way to another conductor does not go back and forth.
  const last = live?.base === internal ? live.after : internal;
  const calm = (d: DiagramFile) => withCablesOf(last, d);
  if (edit) return settleWires(diagram, internal, calm(edit.apply(keptForEdit(diagram, internal)))).internal;
  // `applyMoves` also carries hand-drawn routes along, as the drop will.
  const after = { ...calm(applyMoves(keptForEdit(diagram, internal), internal, deltas)) };
  // A wire pulled at one end goes to the router, as the drop will do.
  const by = (end: WireEnd) => deltas.get(endOwner(end)) ?? [0, 0];
  const pulled = (w: Wire) => String(by(w.ends[0])) !== String(by(w.ends[1]));
  after.wires = after.wires?.map((w) => {
    if (!w.route || !pulled(w)) return w;
    const { route: _route, ...rest } = w;
    return rest;
  });
  if (adds) after.wires = [...(after.wires ?? []), ...adds];
  let still: InternalModel['wireRenders'] | undefined;
  if (hurried) {
    still = new Map(last.wireRenders);
    const mine: Wire[] = [];
    for (const w of after.wires ?? []) {
      if (!w.ends.some((e) => deltas.has(endOwner(e)))) continue;
      still.delete(w.id);
      if (!w.path && pulled(w)) mine.push(w);
    }
    pulledCount = mine.length;
    const waiting = new Set(mine);
    for (let i = 0; i < Math.min(share, mine.length); i++) waiting.delete(mine[turn++ % mine.length]);
    for (const w of mine) {
      const path = last.wireRenders.get(w.id)?.path;
      // Always from the route it last got, or each step would add a corner.
      if (path && !shapes.has(w.id)) shapes.set(w.id, inOrder(path, w, last));
    }
    after.wires = after.wires?.map((w) => {
      const path = waiting.has(w) && shapes.get(w.id);
      if (path) return { ...w, path };
      shapes.delete(w.id);
      return w;
    });
  }
  return modelWhenMoved(after, internal, deltas, still) ?? settleWires(diagram, internal, after).internal;
}

/** The path of `w` from its first end to its second: one onto a bus is routed
 *  from the other end. */
function inOrder(path: Pt[], w: Wire, m: InternalModel): Pt[] {
  const at = m.terminals.get(w.ends[0] as TerminalRef)?.world ?? m.junctions.get(w.ends[0])?.world;
  const other = m.terminals.get(w.ends[1] as TerminalRef)?.world ?? m.junctions.get(w.ends[1])?.world;
  const off = (p: Pt, q?: readonly [number, number]) => (q ? Math.hypot(p[0] - q[0], p[1] - q[1]) : 0);
  const [a, b] = [path[0], path[path.length - 1]];
  return off(a, at) + off(b, other) <= off(b, at) + off(a, other) ? path : [...path].reverse();
}

/** A wire that runs as it did stays the same object, so that nobody downstream
 *  looks at it twice. */
function keepingRenders(next: InternalModel, last: InternalModel): InternalModel {
  if (next === last) return next;
  for (const [id, r] of next.wireRenders) {
    const was = last.wireRenders.get(id);
    if (
      was && !r.drawn && !was.drawn && !r.userEdited === !was.userEdited && r.label === was.label &&
      r.color === was.color && r.cable === was.cable && JSON.stringify(r.cableAt) === JSON.stringify(was.cableAt) &&
      r.path.length === was.path.length &&
      r.path.every((p, i) => p[0] === was.path[i][0] && p[1] === was.path[i][1])
    ) {
      next.wireRenders.set(id, was);
    }
  }
  return next;
}

/** What takes object `id` from where it is drawn to where `after` has it; null
 *  when it is not there any more (a loose end that is joined to something). */
function transformOf(id: ElementId, before: InternalModel, after: InternalModel): string | null {
  const [p, q] = [before.layout.get(id), after.layout.get(id)];
  if (p && q && (p.rot !== q.rot || !p.mirror !== !q.mirror)) {
    const back = [`rotate(${-p.rot})`, `translate(${-p.at[0]} ${-p.at[1]})`];
    if (p.mirror) back.unshift('scale(-1 1)');
    return [transformAttr({ ...q, scale: 1 }), ...back].join(' ');
  }
  const [a, b] = p && q
    ? [p.at, q.at]
    : [
        before.buses.get(id)?.geometry.at ?? before.junctions.get(id)?.world,
        after.buses.get(id)?.geometry.at ?? after.junctions.get(id)?.world,
      ];
  if (!a || !b) return null;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return dx || dy ? `translate(${dx} ${dy})` : '';
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const current = () => live;

/** The model to draw from: the document's, or during a drag the one the
 *  release would leave behind. */
export function useLiveModel(): InternalModel {
  const internal = useCanvasStore((s) => s.internal);
  const now = useSyncExternalStore(subscribe, current, current);
  return now?.base === internal ? now.after : internal;
}
