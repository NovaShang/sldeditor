/**
 * Which automatic wires go round what is in their way, and which keep the
 * line they always had.
 *
 * A document says so itself (`meta.wireRouting`, `Wire.route`), so every
 * renderer that compiles it agrees. Without the mark it is drawn plain, for
 * good; nothing is written when a document is only opened. The marks come
 * with an edit: `settleWires` compares the document before and after, marks
 * the unclear wires that were there and stay as they were, and leaves the
 * new and the touched ones to the router. A document in which every wire is
 * clear looks the same either way and gets no mark at all.
 */

import type { DiagramFile, Wire, WireId } from '../model';
import { routesAround } from '../model/wire-routing';
import { compile, redrawWires } from './compile';
import { keepLabelParams } from './label-params';
import type { InternalModel } from './internal-model';
import {
  addRuns,
  buildScene,
  conflictCount,
  findCrossWired,
  isHarmless,
  pathConflicts,
  pinOwner,
  type PathConflicts,
  type Pt,
} from './wire-clearance';

const isAuto = (w: Wire) => !w.path || w.path.length < 2;
const marked = (d: DiagramFile): DiagramFile => ({ ...d, meta: { ...d.meta, wireRouting: 'around' } });
const plain = (w: Wire): Wire => (w.route === 'plain' ? w : { ...w, route: 'plain' });
function unmarked(w: Wire): Wire {
  if (!w.route) return w;
  const { route: _route, ...rest } = w;
  return rest;
}

const kept = new WeakMap<DiagramFile, DiagramFile>();
const labelsKept = new WeakMap<DiagramFile, DiagramFile>();

/**
 * The same drawing with the choice written down: it looks exactly as `d`
 * does, and what is added to it later is routed round obstacles. Hosts need
 * it only to put an older document in place of the open one through
 * `dispatch` (restoring a version); the editor's own edits do it themselves.
 * Values that are in the document but not on the drawing are marked as well
 * (`keepLabelParams`).
 */
export function keepWireRoutes(d: DiagramFile, model?: InternalModel): DiagramFile {
  return keepLabelParams(routesKept(d, model), true);
}

/** The same for an edit of `d` itself, which is compared with `d` afterwards. */
export function keptForEdit(d: DiagramFile, model?: InternalModel): DiagramFile {
  const routed = routesKept(d, model);
  let out = labelsKept.get(routed);
  if (!out) labelsKept.set(routed, (out = keepLabelParams(routed)));
  return out;
}

function routesKept(d: DiagramFile, model?: InternalModel): DiagramFile {
  if (routesAround(d)) return d;
  const known = kept.get(d);
  if (known) return known;
  let out = marked(d);
  if (d.wires?.some(isAuto) && !(model?.unclear?.size === 0)) {
    const all = { ...out, wires: d.wires.map((w) => (isAuto(w) ? plain(w) : w)) };
    const { unclear } = redrawWires(all, model ?? compile(d));
    out = { ...out, wires: d.wires.map((w) => (unclear?.has(w.id) ? plain(w) : unmarked(w))) };
  }
  kept.set(d, out);
  return out;
}

/** `after`, an edit of `before`, with its wires' marks brought up to date,
 *  and its compiled model. */
export function settleWires(
  before: DiagramFile,
  beforeModel: InternalModel,
  after: DiagramFile,
): { diagram: DiagramFile; internal: InternalModel } {
  let d = after;
  if (!d.wires?.length) {
    d = routesAround(before) ? d : withoutMark(d, before);
    return { diagram: d, internal: compile(d) };
  }
  if (!routesAround(d)) {
    // Built from the document rather than from what `dispatch` handed out, or
    // a new one altogether: only wires that were there keep their line.
    const old = routesAround(before)
      ? new Set<WireId>()
      : new Set(keptForEdit(before, beforeModel).wires?.filter((w) => w.route === 'plain').map((w) => w.id));
    d = marked(d);
    if (old.size) d.wires = d.wires!.map((w) => (old.has(w.id) && isAuto(w) ? plain(w) : w));
  }
  let m = compile(d);
  if (d.wires!.some((w) => w.route)) {
    const was = new Map(before.wires?.map((w) => [w.id, w]));
    let changed = false;
    const wires = d.wires!.map((w) => {
      if (!w.route) return w;
      const b = was.get(w.id);
      if (isAuto(w) && m.unclear?.has(w.id) && !(b && isTouched(b, beforeModel, w, m))) return w;
      changed = true;
      return unmarked(w);
    });
    if (changed) {
      d = { ...d, wires };
      m = redrawWires(d, m);
    }
  }
  if (!m.unclear?.size && !routesAround(before)) d = withoutMark(d, before);
  return { diagram: d, internal: m };
}

/** Nothing to choose between: leave the document as it would have been. */
function withoutMark(d: DiagramFile, before: DiagramFile): DiagramFile {
  if (!d.meta || !('wireRouting' in d.meta)) return d;
  const { wireRouting: _mark, ...meta } = d.meta;
  if (Object.keys(meta).length || before.meta) return { ...d, meta };
  const { meta: _meta, ...rest } = d;
  return rest;
}

/** The wire was joined elsewhere, or a device it ends on was moved, turned,
 *  resized or replaced. Moving both ends together leaves it as it is. */
function isTouched(a: Wire, before: InternalModel, b: Wire, after: InternalModel): boolean {
  if (!isAuto(a) || a.ends[0] !== b.ends[0] || a.ends[1] !== b.ends[1]) return true;
  const shifts = b.ends.map((end) => {
    const id = pinOwner(end);
    if (id) {
      const [p, q] = [before.layout.get(id), after.layout.get(id)];
      const same =
        before.elements.get(id)?.element.kind === after.elements.get(id)?.element.kind &&
        p?.rot === q?.rot && !p?.mirror === !q?.mirror && (p?.scale ?? 1) === (q?.scale ?? 1);
      return same ? shift(before.terminals.get(end as never)?.world, after.terminals.get(end as never)?.world) : null;
    }
    const [p, q] = [before.buses.get(end)?.geometry, after.buses.get(end)?.geometry];
    if (p && q) {
      if (p.rot !== q.rot) return null;
      const by = shift(p.at, q.at)!;
      // Pulled longer or shorter, a bus has not moved.
      if (p.span !== q.span) by[p.axis === 'x' ? 0 : 1] = 0;
      return by;
    }
    return shift(before.junctions.get(end)?.world, after.junctions.get(end)?.world);
  });
  const [s, t] = shifts;
  return !s || !t || Math.abs(s[0] - t[0]) > 0.01 || Math.abs(s[1] - t[1]) > 0.01;
}

const shift = (p?: readonly [number, number], q?: readonly [number, number]): Pt | null =>
  p && q ? [q[0] - p[0], q[1] - p[1]] : null;

// ---- Routing old wires again ----------------------------------------------

/** `d` with these wires given to the router; a path drawn by hand goes. */
export function withRerouted(d: DiagramFile, ids: Iterable<WireId>, model?: InternalModel): DiagramFile {
  const again = new Set(ids);
  const base = keptForEdit(d, model);
  return {
    ...base,
    wires: base.wires?.map((w) => {
      if (!again.has(w.id)) return w;
      const { path: _path, ...rest } = unmarked(w);
      return rest;
    }),
  };
}

export interface Reroutable {
  /** Automatic wires the router would draw better now. */
  auto: Set<WireId>;
  /** Hand-drawn ones an automatic route would improve on. */
  byHand: Set<WireId>;
  /** Of `auto`, those that only run along another net's wire, and where. */
  along: Map<WireId, Pt>;
}

const answers = new WeakMap<InternalModel, Reroutable>();

/** Which wires of a drawing would come out better if they were routed again. */
export function findReroutable(d: DiagramFile, m: InternalModel): Reroutable {
  const known = answers.get(m);
  if (known) return known;
  const out: Reroutable = { auto: new Set(), byHand: new Set(), along: new Map() };
  answers.set(m, out);
  const isOld = (w: Wire) => isAuto(w) && (!routesAround(d) || w.route === 'plain');
  const wires = (d.wires ?? []).filter((w) => m.wireRenders.has(w.id));
  if (!wires.some((w) => isOld(w) || !isAuto(w))) return out;

  const conflicts = (model: InternalModel, asked = wires) => {
    const scene = buildScene(model);
    const drawn = wires.map((w) => ({ id: w.id, ends: w.ends, path: model.wireRenders.get(w.id)!.path as Pt[] }));
    for (const { ends, path } of drawn) addRuns(scene, path, model.terminalToNode.get(ends[0]));
    const of = new Map(
      asked.map((w) => [w.id, pathConflicts(scene, model.wireRenders.get(w.id)!.path as Pt[], w.ends)]),
    );
    return { scene, drawn, of };
  };
  const now = conflicts(m);
  const crossWired = findCrossWired(now.scene, now.drawn);
  /** Conflicts another route is an answer to. */
  const matters = (c: PathConflicts): boolean => {
    if (conflictCount(c) === 0) return false;
    const own = [...c.symbols].filter(([id, s]) => (s.own && crossWired.has(id)) || isHarmless(m, id, s, true));
    return own.length < c.symbols.size || (own.length === 0 && c.joints + c.shared > 0);
  };
  const auto = wires.filter((w) => isOld(w) && matters(now.of.get(w.id)!));
  const hand = wires.filter((w) => !isAuto(w) && now.of.get(w.id)!.symbols.size > 0);
  if (auto.length) {
    const next = redrawWires(withRerouted(d, auto.map((w) => w.id), m), m);
    for (const w of auto) {
      const c = now.of.get(w.id)!;
      if (String(next.wireRenders.get(w.id)?.path) === String(m.wireRenders.get(w.id)!.path)) continue;
      out.auto.add(w.id);
      if (c.symbols.size === 0) out.along.set(w.id, c.at!);
    }
  }
  if (hand.length) {
    const next = conflicts(redrawWires(withRerouted(d, hand.map((w) => w.id), m), m), hand);
    for (const w of hand) {
      if (conflictCount(next.of.get(w.id)!) < conflictCount(now.of.get(w.id)!)) out.byHand.add(w.id);
    }
  }
  return out;
}
