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
 *  - Two potentials that conflict: two phases, a phase and neutral or earth,
 *    plus and minus (`known-nets`). It lands where it was aimed all the same,
 *    and the drawing check says that the two are not joined.
 *
 * A loose wire end lying on the pin takes part as well: the wire is attached
 * to the pin and the loose end goes. So does a busbar or rail the pin comes
 * down on, unless the device lies along it, and likewise one that is drawn,
 * moved or stretched over the pin. A dot, or a crossing, has to be met exactly:
 * the pin joins all that meets there. A plain wire is joined by a device that
 * stands in it with both pins, as when it is placed there, and by a junction
 * moved onto it.
 */

import { busAxisFromRot, type BusGeometry, type InternalModel } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { clampSymbolScale, type DiagramFile, type ElementId, type JunctionId, type Orientation, type Wire, type WireEnd, type WireId } from '../model';
import { offLeg } from '../lib/connection-dots';
import { withMergedJunction, withJunctionOnWire, withWiresCut } from './connect-wire';
import { hostsOf, runsThrough, settle, wireAt } from './crossing';
import { wireIdFromEnds } from './id-allocator';
import { Nets } from './known-nets';
import { orientedRoute, polesOf, splitWiresForSeries, type SeriesCut } from './series';

type Pt = [number, number];

/** How close two pins read as one point: the distance the drawing check
 *  uses for "touching" (a few screen pixels at normal zoom). */
const NEAR = 6;
/** Two pins on the same point, float dust aside. */
const SAME = 0.5;

export interface Touch {
  /** Pin of the device that was dropped, or the busbar. */
  pin: WireEnd;
  /** What it meets: a pin, a junction or a busbar; null on a crossing. */
  other: WireEnd | null;
  /** Wires that run through the point: they are cut there and end on `pin`. */
  through?: WireId[];
  at: Pt;
}

export interface TouchPlan {
  touches: Touch[];
  /** Move the dropped device by this much so the pins meet exactly. */
  shift: Pt;
  /** The wires a lone device stands in, and goes in line with. */
  cuts?: SeriesCut[];
}

const NONE: TouchPlan = { touches: [], shift: [0, 0] };

interface PinAt {
  ref: WireEnd;
  at: Pt;
  orientation?: Orientation;
  /** Only when it is met to the point. */
  exact?: boolean;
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
  const bars = busesOf(before, d, moved);
  if (mine.length === 0 && bars.length === 0) return NONE;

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
    if (!moved.has(id)) add({ ref: id, at: [j.world[0], j.world[1]], exact: j.degree !== 1 });
  }

  // Only once two pins really meet: a drag asks at every step.
  let nets: Nets | undefined;
  const net = {
    same: (a: string, b: string) => (nets ??= new Nets(before, d)).same(a, b),
    agree: (a: string, b: string) => (nets ??= new Nets(before, d)).agree(a, b),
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
  const apart = (a: WireEnd, b: WireEnd) => net.same(a, b) || shorts(a, b) || !net.agree(a, b);
  const pairs: { a: PinAt; b: PinAt; dx: number; dy: number }[] = [];
  /** What met and is not joined, since the two are known to be different. */
  const refused: typeof pairs = [];
  const meet = (p: (typeof pairs)[number]) => {
    if (!apart(p.a.ref, p.b.ref)) pairs.push(p);
    else if (!net.agree(p.a.ref, p.b.ref) && !shorts(p.a.ref, p.b.ref)) refused.push(p);
  };
  for (const a of mine) {
    for (const b of around(a.at)) {
      const dx = b.at[0] - a.at[0];
      const dy = b.at[1] - a.at[1];
      if (Math.hypot(dx, dy) > (b.exact ? SAME : NEAR)) continue;
      if (a.orientation === b.orientation) continue;
      meet({ a, b, dx, dy });
    }
    for (const [id, rb] of before.buses) {
      if (moved.has(id)) continue;
      const at = onBus(rb.geometry, a);
      if (at) meet({ a, b: { ref: id, at }, dx: at[0] - a.at[0], dy: at[1] - a.at[1] });
    }
  }
  for (const { id, now, was } of bars) {
    const consider = (b: PinAt) => {
      const at = onBus(now, b);
      if (!at || Math.hypot(at[0] - b.at[0], at[1] - b.at[1]) > SAME) return;
      // It lay there before: no news.
      const old = was && onBus(was, b);
      if (old && Math.hypot(old[0] - b.at[0], old[1] - b.at[1]) <= SAME) return;
      meet({ a: { ref: id, at: b.at }, b, dx: 0, dy: 0 });
    };
    for (const list of theirs.values()) {
      // A corner or a point in the middle of a wire is no dot.
      for (const b of list) if (before.junctions.get(b.ref)?.degree !== 2) consider(b);
    }
  }

  let shift: Pt = [0, 0];
  const near = pairs.length ? pairs : refused;
  if (opts.magnet && moved.size === 1 && near.length > 0) {
    const best = near.reduce((p, q) => (Math.hypot(q.dx, q.dy) < Math.hypot(p.dx, p.dy) ? q : p));
    shift = [best.dx, best.dy];
  }
  const touches: Touch[] = [];
  for (const { a, b, dx, dy } of pairs) {
    if (Math.hypot(dx - shift[0], dy - shift[1]) > SAME) continue;
    if (apart(a.ref, b.ref)) continue;
    net.join(a.ref, b.ref);
    touches.push({ pin: a.ref, other: b.ref, at: b.at });
  }

  // Wires through the very point. Where two cross they join the pin, and where
  // it met a hidden joint the dot that comes of it covers them too.
  const owner = (e: WireEnd) => (e.includes('.') ? e.slice(0, e.indexOf('.')) : e);
  for (const a of mine) {
    const at: Pt = [a.at[0] + shift[0], a.at[1] + shift[1]];
    const met = touches.filter((t) => t.pin === a.ref);
    if (met.some((t) => before.junctions.get(t.other!)?.degree !== 2)) continue;
    const legs = legsAt(before, at);
    if (!met.length && !(legs.some((l) => l.flat) && legs.some((l) => !l.flat))) continue;
    const wires = [...new Set(legs.map((l) => l.wire))].flatMap((id) => {
      const w = d.wires?.find((x) => x.id === id);
      return w && !w.ends.some((e) => moved.has(owner(e))) && !net.same(w.ends[0], a.ref) ? [w] : [];
    });
    if (wires.length < (met.length ? 1 : 2)) continue;
    // All of them or none.
    const trial = new Nets(before, d);
    for (const t of touches) if (t.other) trial.join(t.pin, t.other);
    const fits = wires.every(({ ends: [e] }) => {
      if (!trial.agree(a.ref, e) || pinsOf(a.ref).some((p) => trial.same(p, e))) return false;
      trial.join(a.ref, e);
      return true;
    });
    if (!fits) continue;
    for (const w of wires) net.join(a.ref, w.ends[0]);
    if (met.length) met[0].through = wires.map((w) => w.id);
    else touches.push({ pin: a.ref, other: null, through: wires.map((w) => w.id), at });
  }
  if (touches.length > 0 || shift[0] || shift[1]) return { touches, shift };
  const cuts = moved.size === 1 ? cutsUnder(before, d, [...moved][0]) : [];
  return cuts.length ? { touches: [], shift, cuts } : NONE;
}

/** The busbars that were moved, stretched or drawn, as they were and are. */
function busesOf(before: InternalModel, d: DiagramFile, moved: ReadonlySet<string>): { id: string; now: BusGeometry; was?: BusGeometry }[] {
  return (d.buses ?? []).flatMap((b) => {
    if (!moved.has(b.id) || !b.layout) return [];
    const { at, span, rot = 0 } = b.layout;
    return [{ id: b.id, now: { at: [at[0], at[1]], span, rot, axis: busAxisFromRot(rot) }, was: before.buses.get(b.id)?.geometry }];
  });
}

interface Leg {
  wire: WireId;
  a: Pt;
  b: Pt;
  flat: boolean;
}
const legIndex = new WeakMap<InternalModel, Map<string, Leg[]>>();

/** The stretches of wire that run through `p`; a wire that ends there does not. */
function legsAt(m: InternalModel, p: Pt): Leg[] {
  let index = legIndex.get(m);
  if (!index) {
    legIndex.set(m, (index = new Map()));
    for (const { wireId, path } of m.wireRenders.values()) {
      for (let i = 1; i < path.length; i++) {
        const [a, b] = [path[i - 1], path[i]];
        const flat = Math.abs(a[1] - b[1]) < Math.abs(a[0] - b[0]);
        const k = `${flat ? 'h' : 'v'}${Math.round(flat ? a[1] : a[0])}`;
        const list = index.get(k);
        if (list) list.push({ wire: wireId, a, b, flat });
        else index.set(k, [{ wire: wireId, a, b, flat }]);
      }
    }
  }
  const on = [-1, 0, 1].flatMap((o) => [...(index.get(`h${Math.round(p[1]) + o}`) ?? []), ...(index.get(`v${Math.round(p[0]) + o}`) ?? [])]);
  return on.filter((l) => offLeg(l.a, l.b, p) < SAME && runsThrough(m.wireRenders.get(l.wire)!.path, p));
}

/** The wires device `id` stands in with both pins of a pole, when nothing is
 *  wired to it yet. */
function cutsUnder(before: InternalModel, d: DiagramFile, id: ElementId): SeriesCut[] {
  const el = d.elements.find((e) => e.id === id);
  const place = d.layout?.[id];
  const lib = el && before.library.get(el.kind);
  if (!lib || !place || d.wires?.some((w) => w.ends.some((e) => e.startsWith(`${id}.`)))) return [];
  const poles = polesOf(lib, { at: place.at, rot: place.rot ?? 0, mirror: place.mirror ?? false, scale: clampSymbolScale(place.scale) });
  const cuts: SeriesCut[] = [];
  for (const { a, b, axis } of poles) {
    const under = new Set(legsAt(before, a.at).filter((l) => l.flat === (axis === 'h')).map((l) => l.wire));
    for (const wireId of under) {
      const wire = d.wires?.find((w) => w.id === wireId);
      if (!wire || cuts.some((c) => c.wireId === wireId)) continue;
      const route = orientedRoute(wire, before);
      const segment = route.findIndex((p, i) => i + 1 < route.length && offLeg(p, route[i + 1], a.at) < SAME && offLeg(p, route[i + 1], b.at) < SAME);
      if (segment < 0 || !runsThrough(route, b.at)) continue;
      const from = route[segment];
      const gap = (p: Pt) => Math.hypot(p[0] - from[0], p[1] - from[1]);
      const [toStart, toEnd] = gap(a.at) <= gap(b.at) ? [a, b] : [b, a];
      cuts.push({ wireId, segment, pinToStart: toStart, pinToEnd: toEnd });
      break;
    }
  }
  return cuts;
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

/** `d` with everything `planTouchingPins` found made a connection. */
export function connectTouchingPins(
  before: InternalModel,
  d: DiagramFile,
  dropped: readonly ElementId[],
  opts: { magnet?: boolean } = {},
): { diagram: DiagramFile; points: Pt[] } {
  if (dropped.length === 1 && before.junctions.has(dropped[0])) {
    // Whoever drags the loose end of a wire onto something is drawing.
    return joinJunction(before, d, dropped[0], !!opts.magnet && before.junctions.get(dropped[0])!.degree === 1);
  }
  const { touches, shift, cuts } = planTouchingPins(before, d, dropped, opts);
  if (cuts) {
    const places = keepOwners(before, d, cuts.flatMap((c) => d.wires!.find((w) => w.id === c.wireId)!.ends));
    return {
      diagram: splitWiresForSeries({ ...d, layout: places }, before, dropped[0], cuts),
      points: cuts.flatMap((c) => [c.pinToStart.at, c.pinToEnd.at]),
    };
  }
  if (touches.length === 0 && !shift[0] && !shift[1]) return { diagram: d, points: [] };
  // The neighbour stays where it is drawn: a device auto-layout placed
  // would otherwise be laid out afresh around its new wire.
  const layout = keepOwners(before, d, touches.flatMap((t) => (t.other ? [t.other] : [])));
  if (shift[0] !== 0 || shift[1] !== 0) {
    const p = layout[dropped[0]];
    layout[dropped[0]] = { ...p, at: [p.at[0] + shift[0], p.at[1] + shift[1]] };
  }
  let wires: Wire[] = d.wires ?? [];
  let junctions = d.junctions;
  for (const { pin, other } of touches) {
    if (other === null) continue;
    if ((before.junctions.get(other)?.degree ?? 2) < 2) {
      // A loose wire end: the wire now ends on the pin.
      wires = wires.map((w) => {
        if (!w.ends.includes(other)) return w;
        const ends = w.ends.map((e) => (e === other ? pin : e)) as [WireEnd, WireEnd];
        return { ...w, id: wireIdFromEnds(...ends), ends };
      });
      junctions = junctions?.filter((j) => j.id !== other);
      continue;
    }
    wires = [...wires, { id: wireIdFromEnds(pin, other), ends: [pin, other] }];
  }
  let diagram: DiagramFile = { ...d, layout, wires, junctions: junctions?.length ? junctions : undefined };
  for (const { pin, through, at } of touches) {
    if (through) diagram = withWiresCut(diagram, before, through, pin, at);
  }
  return { diagram, points: touches.map((t) => t.at) };
}

/** Places written down for the devices these ends are on. */
function keepOwners(before: InternalModel, d: DiagramFile, ends: readonly WireEnd[]): NonNullable<DiagramFile['layout']> {
  const layout = { ...(d.layout ?? {}) };
  for (const end of ends) {
    const owner = end.includes('.') ? end.slice(0, end.indexOf('.')) : '';
    const rp = before.layout.get(owner);
    if (layout[owner] || !rp) continue;
    layout[owner] = {
      at: [rp.at[0], rp.at[1]],
      ...(rp.rot ? { rot: rp.rot } : {}),
      ...(rp.mirror ? { mirror: true } : {}),
      ...(rp.scale && rp.scale !== 1 ? { scale: rp.scale } : {}),
    };
  }
  return layout;
}

/** A junction moved on its own joins what it is put on, to the point.
 *  `drawn`: whatever that is, as a wire that is drawn there. */
function joinJunction(before: InternalModel, d: DiagramFile, id: JunctionId, drawn: boolean): { diagram: DiagramFile; points: Pt[] } {
  const none = { diagram: d, points: [] };
  const p = d.junctions?.find((j) => j.id === id)?.layout?.at;
  if (!p) return none;
  const at: Pt = [p[0], p[1]];
  const spec = wireAt(d, before, at, { joint: id });
  if (spec) return drawn || mayGoOn(before, d, id, spec) ? { diagram: withJunctionOnWire(d, before, id, spec), points: [at] } : none;
  const end = connectionAt(before, at, id);
  const nets = new Nets(before, d);
  if (!end || nets.same(id, end) || (!drawn && !nets.agree(id, end))) return none;
  return { diagram: withMergedJunction(d, id, end), points: [at] };
}

/** The pin, junction (other than `but`) or busbar at `at`. */
export function connectionAt(m: InternalModel, at: Pt, but?: JunctionId): WireEnd | undefined {
  const on = (q: readonly [number, number]) => Math.hypot(q[0] - at[0], q[1] - at[1]) <= SAME;
  return (
    [...m.terminals.values()].find((t) => !t.role && on(t.world))?.ref ??
    [...m.junctions].find(([j, r]) => j !== but && on(r.world))?.[0] ??
    [...m.buses].find(([, b]) => {
      const q = onBus(b.geometry, { ref: '', at });
      return q && on(q);
    })?.[0]
  );
}

/** Whether junction `id` may join all that runs through a spot on a wire. */
export function mayGoOn(m: InternalModel, d: DiagramFile, id: JunctionId, spec: { onWire: WireId; at: Pt }): boolean {
  const to = settle(d, m, spec, { joint: id });
  const nets = new Nets(m, d);
  const ends = hostsOf(d, to).flatMap((w) => d.wires?.find((x) => x.id === w)?.ends[0] ?? []);
  return [...ends, ...('end' in to.spec ? [to.spec.end] : []), ...to.joints].every((e) => {
    if (!nets.agree(id, e)) return false;
    nets.join(id, e);
    return true;
  });
}
