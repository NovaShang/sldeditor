/**
 * Pins that meet are connected.
 *
 * Dropping a device so that its pin lands on another device's pin draws a
 * joint; without a wire in the model it is only a picture of one, and the two
 * drift apart on the next move. `connectTouchingPins` closes that gap at the
 * moment of the drop, inside the same edit, so one undo takes back both.
 *
 * It only ever joins what a drop has just brought together, and stays out of
 * the cases where a coincidence is not a connection:
 *
 *  - Pins that both moved, or both stayed: their being together is not news.
 *    The user may have deleted the wire between them on purpose.
 *  - Pins already on one conductor (directly, or through other wires): no
 *    second wire. With three pins on one point this gives a tree, not a ring.
 *  - Pins whose leads leave the same way: that is one symbol lying on top of
 *    another, not two devices meeting end to end.
 *  - PE and N pins: they sit on the body outline and draw nothing until
 *    wired, so two of them meeting is symbols drawn close together.
 *  - Pins of the same device, and any joint that would put both ends of a
 *    device on one conductor: nobody shorts a breaker by sliding it.
 *
 * A loose wire end lying on the pin takes part as well: the wire is attached
 * to the pin and the loose end goes. So does a busbar or rail the pin comes
 * down on, unless the device lies along it.
 */

import type { BusGeometry, InternalModel } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { clampSymbolScale, type DiagramFile, type ElementId, type Orientation, type Wire, type WireEnd } from '../model';
import { wireIdFromEnds } from './id-allocator';

type Pt = [number, number];

/** How close two pins read as one point: the distance the drawing check
 *  uses for "touching" (a few screen pixels at normal zoom). */
const NEAR = 6;
/** Two pins on the same point, float dust aside. */
const SAME = 0.5;

export interface Touch {
  /** Pin of the device that was dropped. */
  pin: WireEnd;
  /** What it meets: another device's pin, a loose wire end's junction, or a
   *  busbar. */
  other: WireEnd;
  at: Pt;
}

export interface TouchPlan {
  touches: Touch[];
  /** Move the dropped device by this much so the pins meet exactly. */
  shift: Pt;
}

const NONE: TouchPlan = { touches: [], shift: [0, 0] };

interface PinAt {
  ref: WireEnd;
  at: Pt;
  orientation?: Orientation;
}

/**
 * What the dropped devices touch. `d` is the document WITH them at their new
 * places (`d.layout`); `before` is the compiled model of the document as it
 * was, which knows where everything else is. `magnet` lets a lone device
 * move the last few units onto the pin: library pins are not all on the grid,
 * so a drop can stop 4 units short of a pin it was plainly aimed at.
 */
export function planTouchingPins(
  before: InternalModel,
  d: DiagramFile,
  dropped: Iterable<ElementId>,
  opts: { magnet?: boolean } = {},
): TouchPlan {
  const moved = new Set(dropped);
  const mine: PinAt[] = [];
  for (const el of d.elements) {
    const place = moved.has(el.id) ? d.layout?.[el.id] : undefined;
    const lib = place && before.library.get(el.kind);
    if (!place || !lib || lib.stretchable) continue;
    const frame = {
      at: place.at,
      rot: place.rot ?? 0,
      mirror: place.mirror ?? false,
      scale: clampSymbolScale(place.scale),
    };
    for (const t of lib.terminals) {
      mine.push({
        ref: `${el.id}.${t.id}`,
        at: transformPoint([t.x, t.y], frame),
        orientation: transformOrientation(t.orientation, frame),
      });
    }
  }
  if (mine.length === 0) return NONE;

  // Bucketed by NEAR-sized cells: a whole panel can be dragged at once.
  const theirs = new Map<string, PinAt[]>();
  const cell = (v: number) => Math.floor(v / NEAR);
  const add = (p: PinAt) => {
    const k = `${cell(p.at[0])},${cell(p.at[1])}`;
    const list = theirs.get(k);
    if (list) list.push(p);
    else theirs.set(k, [p]);
  };
  const around = (at: Pt): PinAt[] => {
    const out: PinAt[] = [];
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) out.push(...(theirs.get(`${cell(at[0]) + i},${cell(at[1]) + j}`) ?? []));
    return out;
  };
  for (const t of before.terminals.values()) {
    if (t.role || moved.has(t.elementId)) continue;
    if (before.elements.get(t.elementId)?.libraryDef?.stretchable) continue;
    add({ ref: t.ref, at: [t.world[0], t.world[1]], orientation: t.orientation });
  }
  for (const [id, j] of before.junctions) {
    if (j.degree === 1 && !moved.has(id)) add({ ref: id, at: [j.world[0], j.world[1]] });
  }

  // Only once two pins really meet: a drag asks at every step.
  let nets: Nets | undefined;
  const net = {
    same: (a: string, b: string) => (nets ??= new Nets(before, d)).same(a, b),
    join: (a: string, b: string) => (nets ??= new Nets(before, d)).join(a, b),
  };
  /** Joining the two would put another pin of either device on the same net. */
  const pinsOf = (ref: WireEnd): WireEnd[] => {
    if (!ref.includes('.')) return [];
    const id = ref.slice(0, ref.indexOf('.'));
    const kind = d.elements.find((e) => e.id === id)?.kind ?? '';
    return (before.library.get(kind)?.terminals ?? []).map((t) => `${id}.${t.id}`).filter((r) => r !== ref);
  };
  const shorts = (a: WireEnd, b: WireEnd) =>
    pinsOf(a).some((p) => net.same(p, b)) || pinsOf(b).some((p) => net.same(p, a));
  const pairs: { a: PinAt; b: PinAt; dx: number; dy: number }[] = [];
  for (const a of mine) {
    for (const b of around(a.at)) {
      const dx = b.at[0] - a.at[0];
      const dy = b.at[1] - a.at[1];
      if (Math.hypot(dx, dy) > NEAR) continue;
      if (a.orientation === b.orientation) continue;
      if (net.same(a.ref, b.ref) || shorts(a.ref, b.ref)) continue;
      pairs.push({ a, b, dx, dy });
    }
    for (const [id, rb] of before.buses) {
      if (moved.has(id)) continue;
      const at = onBus(rb.geometry, a);
      if (!at || net.same(a.ref, id) || shorts(a.ref, id)) continue;
      pairs.push({ a, b: { ref: id, at }, dx: at[0] - a.at[0], dy: at[1] - a.at[1] });
    }
  }
  if (pairs.length === 0) return NONE;

  let shift: Pt = [0, 0];
  if (opts.magnet && moved.size === 1) {
    const best = pairs.reduce((p, q) => (Math.hypot(q.dx, q.dy) < Math.hypot(p.dx, p.dy) ? q : p));
    shift = [best.dx, best.dy];
  }
  const touches: Touch[] = [];
  for (const { a, b, dx, dy } of pairs) {
    if (Math.hypot(dx - shift[0], dy - shift[1]) > SAME) continue;
    if (net.same(a.ref, b.ref) || shorts(a.ref, b.ref)) continue;
    net.join(a.ref, b.ref);
    touches.push({ pin: a.ref, other: b.ref, at: b.at });
  }
  return touches.length > 0 ? { touches, shift } : NONE;
}

/** Where a pin meets a busbar: anywhere along it when its lead comes from
 *  above or below, only at the end when the device lies in line with it. */
function onBus(g: BusGeometry, pin: PinAt): Pt | null {
  const k = g.axis === 'x' ? 0 : 1;
  const [lo, hi] = [g.at[k] - g.span / 2, g.at[k] + g.span / 2];
  if (Math.abs(pin.at[1 - k] - g.at[1 - k]) > NEAR) return null;
  const at: Pt = [pin.at[0], pin.at[1]];
  at[1 - k] = g.at[1 - k];
  const v = pin.at[k];
  const [towardsLo, towardsHi] = k === 0 ? ['w', 'e'] : ['n', 's'];
  if (pin.orientation === towardsLo || pin.orientation === towardsHi) {
    const end = pin.orientation === towardsLo ? hi : lo;
    if (Math.abs(v - end) > NEAR) return null;
    at[k] = end;
    return at;
  }
  return v >= lo && v <= hi ? at : null;
}

/** `d` with every touch of `planTouchingPins` made a connection. */
export function connectTouchingPins(
  before: InternalModel,
  d: DiagramFile,
  dropped: readonly ElementId[],
  opts: { magnet?: boolean } = {},
): { diagram: DiagramFile; points: Pt[] } {
  const { touches, shift } = planTouchingPins(before, d, dropped, opts);
  if (touches.length === 0) return { diagram: d, points: [] };
  const layout = { ...(d.layout ?? {}) };
  if (shift[0] !== 0 || shift[1] !== 0) {
    const p = layout[dropped[0]];
    layout[dropped[0]] = { ...p, at: [p.at[0] + shift[0], p.at[1] + shift[1]] };
  }
  let wires: Wire[] = d.wires ?? [];
  let junctions = d.junctions;
  for (const { pin, other } of touches) {
    if (before.junctions.has(other)) {
      // A loose wire end: the wire now ends on the pin.
      wires = wires.map((w) => {
        if (!w.ends.includes(other)) return w;
        const ends = w.ends.map((e) => (e === other ? pin : e)) as [WireEnd, WireEnd];
        return { ...w, id: wireIdFromEnds(...ends), ends };
      });
      junctions = junctions?.filter((j) => j.id !== other);
      continue;
    }
    // The neighbour stays where it is drawn: a device auto-layout placed
    // would otherwise be laid out afresh around its new wire.
    const owner = other.includes('.') ? other.slice(0, other.indexOf('.')) : '';
    const rp = before.layout.get(owner);
    if (!layout[owner] && rp) {
      layout[owner] = {
        at: [rp.at[0], rp.at[1]],
        ...(rp.rot ? { rot: rp.rot } : {}),
        ...(rp.mirror ? { mirror: true } : {}),
        ...(rp.scale && rp.scale !== 1 ? { scale: rp.scale } : {}),
      };
    }
    wires = [...wires, { id: wireIdFromEnds(pin, other), ends: [pin, other] }];
  }
  return {
    diagram: { ...d, layout, wires, junctions: junctions?.length ? junctions : undefined },
    points: touches.map((t) => t.at),
  };
}

/** Which ends are one conductor: the compiled nets plus wires added since. */
class Nets {
  private parent = new Map<string, string>();
  constructor(m: InternalModel, d: DiagramFile) {
    for (const [end, node] of m.terminalToNode) this.join(end, `node:${node}`);
    for (const w of d.wires ?? []) this.join(w.ends[0], w.ends[1]);
  }
  private root(x: string): string {
    let r = x;
    for (let p = this.parent.get(r); p !== undefined; p = this.parent.get(r)) r = p;
    return r;
  }
  same(a: string, b: string): boolean {
    return this.root(a) === this.root(b);
  }
  join(a: string, b: string): void {
    const ra = this.root(a);
    const rb = this.root(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}
