/**
 * DiagramFile → InternalModel. Pipeline:
 *
 *   1. Resolve elements + library
 *   2. Resolve buses (geometry from `Bus.layout` or auto-layout below)
 *   3. Validate wire endpoints (errors → diagnostics; pipeline keeps going)
 *   4. Auto-layout for devices without `Placement` and buses without layout
 *      (circuit diagrams: a plain grid beside the drawing instead)
 *   5. Compute world-frame terminal geometry
 *   6. Union-find on wires → ConnectivityNode set with deterministic ids
 *      (sorted endpoints hashed) so `routes[nodeId]` keys stay stable
 *      across saves
 *   7. Auto-route each wire around what is in its way, unless the user
 *      supplied a path
 */

import { t } from '../i18n';
import type {
  Bus,
  BusId,
  DiagramFile,
  Element,
  ElementId,
  Junction,
  JunctionId,
  NodeId,
  TerminalRef,
  Wire,
  WireEnd,
} from '../model';
import { normalizePath } from '../model/wire-path';
import { allTerminals, type LibraryAuxTerminal } from '../model/library';
import { autoLayout } from './auto-layout';
import { gridLayout } from './grid-layout';
import { diagramTypeOf, isCircuitDiagram } from '../model/diagram-type';
import { elementLabelBoxes } from '../lib/element-labels';
import { paramLines } from '../lib/param-labels';
import { wireParams } from '../model/wire-params';
import { DOT_CLEARANCE, passedDots } from '../lib/connection-dots';
import { computeWireHops, hoppedPath, type HopPoint } from '../lib/wire-hops';
import { plainRoutes, routeWires, wireEndWorld } from './auto-route';
import { placeCables } from './label-room';
import { applySymbolStandard, mergeCustomKinds } from './library-index';
import {
  emptyInternalModel,
  resolvePlacement,
  busAxisFromRot,
  type BusGeometry,
  type InternalModel,
  type ResolvedElement,
  type ResolvedPlacement,
} from './internal-model';
import { transformOrientation, transformPoint } from './transforms';
import { UnionFind } from './union-find';
import { routesAround } from '../model/wire-routing';
import { continuationKey, isContinuation } from '../lib/kind-families';

/**
 * Stable, content-derived node id. Same set of endpoints always maps to the
 * same NodeId across compile runs and across save/load cycles, so user-edited
 * `routes[nodeId]` overrides stay attached after reload.
 */
function deterministicNodeId(members: WireEnd[]): NodeId {
  // FNV-1a 32-bit on the sorted, joined refs. Plenty of entropy for typical
  // diagram sizes (<10k nodes); collisions only cause a route override to
  // attach to the wrong node, never wrong electrical behavior.
  const sorted = [...members].sort();
  const text = sorted.join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `n_${(h >>> 0).toString(36)}`;
}

const DEFAULT_BUS_SPAN = 320;

const sources = new WeakMap<InternalModel, DiagramFile>();
/** `m` where it is the model of exactly this document, else a new one. For
 *  code that reads values off the model: one compiled before the last edit has
 *  the old ones. */
export const modelOf = (d: DiagramFile, m?: InternalModel): InternalModel =>
  m && sources.get(m) === d ? m : compile(d);

export function compile(diagram: DiagramFile): InternalModel {
  const m = emptyInternalModel();
  sources.set(m, diagram);
  // Resolve kinds against the built-ins AND whatever this document defines.
  // Computed once and published on the model so no consumer has to redo it.
  const library = applySymbolStandard(
    mergeCustomKinds(diagram.customKinds),
    diagram.meta?.symbolStandard,
  );
  m.library = library;
  m.diagramType = diagramTypeOf(diagram);

  // ---- 1. Resolve elements + library ------------------------------------
  const elementById = new Map<ElementId, Element>();
  diagram.elements.forEach((el, idx) => {
    if (elementById.has(el.id)) {
      m.diagnostics.push({
        code: 'E001',
        severity: 'error',
        message: t('compile.duplicateId', { id: el.id }),
        pointer: `/elements/${idx}`,
      });
      return;
    }
    elementById.set(el.id, el);
    const libDef = library.get(el.kind);
    if (!libDef) {
      m.diagnostics.push({
        code: 'E003',
        severity: 'error',
        message: `${t('compile.unknownKind', { kind: el.kind })} (id=${el.id})`,
        pointer: `/elements/${idx}`,
      });
    }
    m.elements.set(el.id, { element: el, libraryDef: libDef });
  });

  // ---- 2. Resolve buses (preliminary; layout filled by auto-layout) -----
  const busById = new Map<BusId, Bus>();
  const userBusLayout = new Map<BusId, BusGeometry>();
  (diagram.buses ?? []).forEach((bus, idx) => {
    if (elementById.has(bus.id) || busById.has(bus.id)) {
      m.diagnostics.push({
        code: 'E001',
        severity: 'error',
        message: t('compile.duplicateId', { id: bus.id }),
        pointer: `/buses/${idx}`,
      });
      return;
    }
    busById.set(bus.id, bus);
    if (bus.layout) {
      const rot = bus.layout.rot ?? 0;
      userBusLayout.set(bus.id, {
        at: bus.layout.at,
        span: bus.layout.span,
        rot,
        axis: busAxisFromRot(rot),
      });
    }
  });

  // ---- 2b. Resolve junctions (preliminary; world filled after layout) ----
  const junctionById = new Map<JunctionId, Junction>();
  (diagram.junctions ?? []).forEach((j, idx) => {
    if (elementById.has(j.id) || busById.has(j.id) || junctionById.has(j.id)) {
      m.diagnostics.push({
        code: 'E001',
        severity: 'error',
        message: t('compile.duplicateId', { id: j.id }),
        pointer: `/junctions/${idx}`,
      });
      return;
    }
    junctionById.set(j.id, j);
  });

  // ---- 3. Validate wire endpoints ---------------------------------------
  // A bare end is a node — bus or junction; a dotted end is a device pin.
  const isBus = (end: WireEnd): boolean => !end.includes('.') && busById.has(end);
  const isJunction = (end: WireEnd): boolean => !end.includes('.') && junctionById.has(end);
  const validEnd = (end: WireEnd, pointer: string): boolean => {
    if (isBus(end) || isJunction(end)) return true;
    const dot = end.indexOf('.');
    if (dot <= 0) {
      m.diagnostics.push({
        code: 'E003',
        severity: 'error',
        message: t('compile.invalidTermRef', { ref: end }),
        pointer,
      });
      return false;
    }
    const elemId = end.slice(0, dot);
    const pin = end.slice(dot + 1);
    const re = m.elements.get(elemId);
    if (!re) {
      m.diagnostics.push({
        code: 'E002',
        severity: 'error',
        message: t('compile.elementMissing', { id: elemId }),
        pointer,
      });
      return false;
    }
    if (!re.libraryDef) return false;
    if (!allTerminals(re.libraryDef).find((term) => term.id === pin)) {
      const avail = allTerminals(re.libraryDef).map((term) => term.id).join(', ');
      m.diagnostics.push({
        code: 'E003',
        severity: 'error',
        message: t('compile.missingPin', {
          id: elemId,
          kind: re.element.kind,
          pin,
          available: avail,
        }),
        pointer,
      });
      return false;
    }
    return true;
  };

  const validWires: Wire[] = [];
  (diagram.wires ?? []).forEach((w, i) => {
    const pointer = `/wires/${i}`;
    const a = validEnd(w.ends[0], pointer);
    const b = validEnd(w.ends[1], pointer);
    if (a && b) validWires.push(w);
  });

  // ---- 4. Auto-layout ----------------------------------------------------
  const userLayout = new Map<ElementId, ResolvedPlacement>();
  if (diagram.layout) {
    for (const [id, p] of Object.entries(diagram.layout)) {
      if (m.elements.has(id)) userLayout.set(id, resolvePlacement(p));
      else
        m.diagnostics.push({
          code: 'E004',
          severity: 'error',
          message: t('compile.layoutMissingElement', { id }),
          pointer: `/layout/${id}`,
        });
    }
  }
  // Circuit diagrams have no auto-layout: unplaced items only get a plain
  // grid beside the drawing (see grid-layout.ts).
  const layoutResult = (isCircuitDiagram(diagram) ? gridLayout : autoLayout)({
    elements: diagram.elements,
    buses: diagram.buses ?? [],
    junctions: diagram.junctions ?? [],
    wires: validWires,
    library,
    userLayout,
    userBusLayout,
  });
  m.layout = layoutResult.devices;
  for (const [busId, geom] of layoutResult.buses) {
    const bus = busById.get(busId);
    if (!bus) continue;
    m.buses.set(busId, { bus, geometry: geom });
  }
  // Any bus that still has no geometry (auto-layout couldn't position it)
  // gets a default. Defensive — shouldn't happen with non-empty wires.
  for (const [busId, bus] of busById) {
    if (m.buses.has(busId)) continue;
    m.buses.set(busId, {
      bus,
      geometry: {
        at: bus.layout?.at ?? [0, 0],
        span: bus.layout?.span ?? DEFAULT_BUS_SPAN,
        rot: bus.layout?.rot ?? 0,
        axis: busAxisFromRot(bus.layout?.rot ?? 0),
      },
    });
  }

  // ---- 5. Compute terminal geometry --------------------------------------
  for (const re of m.elements.values()) placeTerminals(m, re);

  // ---- 5b. Resolve junction world points ---------------------------------
  // Explicit `layout.at` wins (verbatim, like bus/element placements). A
  // junction without a position falls back to the average of its wire
  // neighbours' world coords so hand-authored / AI-authored junctions that
  // omit coordinates still render somewhere sensible.
  // Fixed anchors: junctions with an explicit `at` or a tree-layout position.
  const jWorld = new Map<string, [number, number]>();
  const jFixed = new Set<string>();
  for (const [jid, junction] of junctionById) {
    if (junction.layout?.at) {
      jWorld.set(jid, [junction.layout.at[0], junction.layout.at[1]]);
      jFixed.add(jid);
    } else if (layoutResult.junctions.has(jid)) {
      // Auto-positioned by the bus-less tree layout.
      jWorld.set(jid, layoutResult.junctions.get(jid)!);
      jFixed.add(jid);
    }
  }

  // World point of a wire end for junction fallback: a device terminal, a bus,
  // or an already-resolved junction. Crucially, junction→junction wires DO
  // contribute here — otherwise a chain of coordinate-less junctions collapses
  // onto its single device neighbour (or to the origin when it has none).
  const endWorld = (end: WireEnd): [number, number] | null => {
    if (!end.includes('.')) {
      const rb = m.buses.get(end);
      if (rb) return rb.geometry.at as [number, number];
      return jWorld.get(end) ?? null;
    }
    const term = m.terminals.get(end as TerminalRef);
    return term ? (term.world as [number, number]) : null;
  };

  // Wire neighbours of each coordinate-less junction.
  const jNeighbours = new Map<string, WireEnd[]>();
  for (const [jid] of junctionById) if (!jFixed.has(jid)) jNeighbours.set(jid, []);
  for (const w of validWires) {
    const [a, b] = w.ends;
    if (jNeighbours.has(a)) jNeighbours.get(a)!.push(b);
    if (jNeighbours.has(b)) jNeighbours.get(b)!.push(a);
  }

  // Relax iteratively (Gauss-Seidel): each pass re-averages every unfixed
  // junction over whatever neighbours now have a position, so device/bus
  // anchors propagate outward along junction chains. Converges to a sensible
  // spread (no collapse); breaks early once stable.
  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    for (const [jid, ends] of jNeighbours) {
      let sx = 0;
      let sy = 0;
      let n = 0;
      for (const e of ends) {
        const p = endWorld(e);
        if (p) {
          sx += p[0];
          sy += p[1];
          n++;
        }
      }
      if (!n) continue;
      const nx = sx / n;
      const ny = sy / n;
      const prev = jWorld.get(jid);
      if (!prev || Math.abs(prev[0] - nx) > 0.01 || Math.abs(prev[1] - ny) > 0.01) {
        jWorld.set(jid, [nx, ny]);
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Junction degree: how many wire ends physically terminate at each junction.
  // The solder-dot convention only draws a dot where 3+ conductors meet.
  const jDegree = degrees(junctionById.keys(), validWires);

  for (const [jid, junction] of junctionById) {
    m.junctions.set(jid, {
      junction,
      world: jWorld.get(jid) ?? [0, 0],
      degree: jDegree.get(jid) ?? 0,
    });
  }

  // ---- 6. Union-find over wires -----------------------------------------
  connectNodes(m, validWires);

  // Warn about isolated elements / buses (no terminal in any node).
  for (const re of m.elements.values()) {
    const refs = m.elementToTerminals.get(re.element.id) ?? [];
    if (refs.length === 0) continue;
    const anyConnected = refs.some((r) => m.terminalToNode.has(r));
    if (!anyConnected) {
      m.diagnostics.push({
        code: 'W001',
        severity: 'warning',
        message: t('compile.elementUnconnected', { id: re.element.id }),
      });
    }
  }
  for (const busId of m.buses.keys()) {
    if (!m.terminalToNode.has(busId)) {
      m.diagnostics.push({
        code: 'W001',
        severity: 'warning',
        message: t('compile.elementUnconnected', { id: busId }),
      });
    }
  }
  for (const jid of m.junctions.keys()) {
    if (!m.terminalToNode.has(jid)) {
      m.diagnostics.push({
        code: 'W001',
        severity: 'warning',
        message: t('compile.elementUnconnected', { id: jid }),
      });
    }
  }

  // ---- 7. Per-wire rendering (Wire.path override; otherwise routeWires) --
  drawWires(validWires, m, diagram);

  // ---- 8. Wire-crossing hops (document setting; absent = off) ------------
  if (diagram.meta?.wireHops === true) applyWireHops(m);

  return m;
}

/** Wire ends at each junction. */
function degrees(junctions: Iterable<JunctionId>, validWires: Wire[]): Map<JunctionId, number> {
  const out = new Map<JunctionId, number>();
  for (const jid of junctions) out.set(jid, 0);
  for (const w of validWires) {
    for (const end of w.ends) {
      const cur = out.get(end);
      if (cur !== undefined) out.set(end, cur + 1);
    }
  }
  return out;
}

/** Fill `m.nodes` and `m.terminalToNode`: what the wires make one conductor. */
function connectNodes(m: InternalModel, validWires: Wire[]): void {
  const uf = new UnionFind<WireEnd>();
  for (const w of validWires) {
    uf.add(w.ends[0]);
    uf.add(w.ends[1]);
    uf.union(w.ends[0], w.ends[1]);
  }
  // Continuation (off-page) connectors with the same name are one conductor.
  // Only wired ones join: two named connectors with nothing attached are
  // still two dangling symbols, and W001 should keep saying so.
  const wiredEnds = new Set<string>(validWires.flatMap((w) => w.ends));
  const continuationByKey = new Map<string, WireEnd[]>();
  for (const re of m.elements.values()) {
    if (!isContinuation(re.element.kind)) continue;
    const key = continuationKey(re.element.name);
    if (!key) continue;
    for (const ref of m.elementToTerminals.get(re.element.id) ?? []) {
      if (!wiredEnds.has(ref)) continue;
      const list = continuationByKey.get(key) ?? [];
      list.push(ref as WireEnd);
      continuationByKey.set(key, list);
    }
  }
  for (const refs of continuationByKey.values()) {
    for (let i = 1; i < refs.length; i++) uf.union(refs[0], refs[i]);
  }
  for (const [, members] of uf.groups()) {
    const id = deterministicNodeId(members);
    m.nodes.set(id, { id, terminals: members });
    for (const end of members) m.terminalToNode.set(end, id);
  }
}

/** World geometry of an element's pins, once it has a place. */
function placeTerminals(m: InternalModel, re: ResolvedElement): void {
  const place = m.layout.get(re.element.id);
  if (!re.libraryDef || !place) return;
  const refs: TerminalRef[] = [];
  // Main terminals first, then the PE / N ones: `elementToTerminals` keeps
  // that order, so index i < terminals.length is still main pin i.
  for (const lt of allTerminals(re.libraryDef)) {
    const ref = `${re.element.id}.${lt.id}` as TerminalRef;
    const world = transformPoint([lt.x, lt.y], place);
    const orientation = transformOrientation(lt.orientation, place);
    const role = 'role' in lt ? (lt as LibraryAuxTerminal).role : undefined;
    m.terminals.set(ref, {
      ref,
      elementId: re.element.id,
      pin: lt.id,
      world,
      orientation,
      ...(role ? { role } : {}),
    });
    refs.push(ref);
  }
  m.elementToTerminals.set(re.element.id, refs);
}

/** The routes `wires` would get if one more device stood there with them on
 *  it: for the ghost of a symbol about to be placed. */
export function routesOfPlaced(
  diagram: DiagramFile,
  model: InternalModel,
  element: Element,
  place: ResolvedPlacement,
  wires: Wire[],
): Map<string, [number, number][]> {
  const re = { element, libraryDef: model.library.get(element.kind) };
  const m: InternalModel = {
    ...model,
    elements: new Map(model.elements).set(element.id, re),
    layout: new Map(model.layout).set(element.id, place),
    terminals: new Map(model.terminals),
    elementToTerminals: new Map(model.elementToTerminals),
  };
  placeTerminals(m, re);
  const { wireRenders } = redrawWires({ ...diagram, wires: [...(diagram.wires ?? []), ...wires] }, m);
  return new Map(wires.flatMap((w) => (wireRenders.has(w.id) ? [[w.id, wireRenders.get(w.id)!.path]] : [])));
}

/** Fill `m.wireRenders`: where each of `wires` runs, from the geometry in `m`.
 *  Those in `still` stay on the line given there. */
function drawWires(validWires: Wire[], m: InternalModel, diagram: DiagramFile, still?: InternalModel['wireRenders']): void {
  const manual = new Map<string, [number, number][]>();
  const automatic: Wire[] = [];
  for (const w of validWires) {
    if (still?.has(w.id)) continue;
    if (w.path && w.path.length >= 2) {
      // Rebase endpoints to current terminal / bus positions so the wire
      // tracks its connected elements when they move. Any diagonal that
      // appears as a result is fixed by normalizePath (inserts L-corner).
      const stored = w.path;
      const approachA = stored.length >= 2 ? (stored[1] as [number, number]) : null;
      const approachB = stored.length >= 2 ? (stored[stored.length - 2] as [number, number]) : null;
      const endA = wireEndWorld(w.ends[0], approachA, m);
      const endB = wireEndWorld(w.ends[1], approachB, m);
      if (endA && endB) {
        const rebased: [number, number][] = [
          [endA[0], endA[1]],
          ...stored.slice(1, -1).map((p) => [p[0], p[1]] as [number, number]),
          [endB[0], endB[1]],
        ];
        const cleaned = normalizePath(rebased);
        if (cleaned.length >= 2) {
          manual.set(w.id, cleaned);
          continue;
        }
      }
      // Endpoint resolution failed; fall back to auto-route below.
    }
    automatic.push(w);
  }
  const settled = validWires.flatMap((wire) => {
    const kept = still?.get(wire.id)?.path;
    const path = kept ?? manual.get(wire.id);
    // One that went round something gives way to the wires that need not.
    return path ? [{ wire, path, late: !!kept && !!m.unclear?.has(wire.id) }] : [];
  });
  let routed: ReadonlyMap<string, [number, number][]>;
  if (routesAround(diagram)) {
    const { routes, unclear } = routeWires(automatic, settled, m, () => {
      const { labelMode, labelFontSize } = diagram.meta ?? {};
      return elementLabelBoxes(m, { labelMode, labelFontSize, sheets: diagram.sheets }).values();
    });
    routed = routes;
    m.unclear = unclear;
  } else {
    routed = plainRoutes(automatic, m);
    delete m.unclear;
  }
  const fields = wireParams(diagram.meta?.symbolStandard);
  const cableOf = (w: Wire) => {
    const cable = paramLines(fields, w).join(' ');
    return cable ? { cable } : {};
  };
  m.wireNodes = new Map(validWires.map((w) => [w.id, m.terminalToNode.get(w.ends[0])!]));
  if (diagram.meta?.wireHops === true) m.hops = true;
  else delete m.hops;
  if (diagram.meta?.contactIndex === true && isCircuitDiagram(diagram)) {
    m.contactIndex = { sheets: diagram.sheets, annotations: diagram.annotations };
  } else delete m.contactIndex;
  // One pass in document order: it is the drawing order.
  for (const w of validWires) {
    const kept = still?.get(w.id);
    if (kept) {
      if (kept.cableAt) {
        const { cableAt: _then, cablePlace: _place, ...line } = kept;
        m.wireRenders.set(w.id, line);
      } else m.wireRenders.set(w.id, kept);
      continue;
    }
    const path = manual.get(w.id) ?? routed.get(w.id);
    if (!path) continue;
    m.wireRenders.set(w.id, {
      wireId: w.id,
      path,
      ...(manual.has(w.id) ? { userEdited: true } : {}),
      ...(w.label ? { label: w.label } : {}),
      ...cableOf(w),
      ...(w.color ? { color: w.color } : {}),
    });
  }
  placeCables(m, diagram);
}

/**
 * The model as `compile` would make it after `deltas` move some elements,
 * buses and junctions: the same routing on shifted geometry, without the rest
 * of the pipeline. For a drag, which asks at every grid step. Null when a
 * position is not explicit, since auto-layout would then have a say.
 *
 * `still`: wires to leave on these lines instead of routing them again, when
 * there is no time for all of them.
 */
export function modelWhenMoved(
  diagram: DiagramFile,
  model: InternalModel,
  deltas: ReadonlyMap<string, readonly [number, number]>,
  still?: InternalModel['wireRenders'],
): InternalModel | null {
  if (diagram.elements.some((e) => !diagram.layout?.[e.id])) return null;
  if (diagram.buses?.some((b) => !b.layout) || diagram.junctions?.some((j) => !j.layout?.at)) return null;
  return redrawWires(diagram, model, deltas, still);
}

/** `model` with its wires drawn afresh for `diagram`, which has the same
 *  devices and positions, `deltas` apart, and may differ in its wires' routes
 *  or have other wires and joints. */
export function redrawWires(
  diagram: DiagramFile,
  model: InternalModel,
  deltas: ReadonlyMap<string, readonly [number, number]> = new Map(),
  still?: InternalModel['wireRenders'],
): InternalModel {
  const shift = (p: readonly [number, number], [dx, dy]: readonly [number, number]): [number, number] => [
    p[0] + dx,
    p[1] + dy,
  ];
  const m: InternalModel = {
    ...model,
    layout: new Map(model.layout),
    terminals: new Map(model.terminals),
    buses: new Map(model.buses),
    junctions: new Map(model.junctions),
    wireRenders: new Map(),
  };
  for (const [id, by] of deltas) {
    const place = m.layout.get(id);
    if (place) m.layout.set(id, { ...place, at: shift(place.at, by) });
    for (const ref of m.elementToTerminals.get(id) ?? []) {
      const t = m.terminals.get(ref)!;
      m.terminals.set(ref, { ...t, world: shift(t.world, by) });
    }
    const bus = m.buses.get(id);
    if (bus) m.buses.set(id, { ...bus, geometry: { ...bus.geometry, at: shift(bus.geometry.at, by) } });
    const joint = m.junctions.get(id);
    if (joint) m.junctions.set(id, { ...joint, world: shift(joint.world, by) });
  }
  // A joint that has a place in the drawing is there.
  for (const { id, layout } of diagram.junctions ?? []) {
    const joint = m.junctions.get(id);
    const at = layout?.at;
    if (joint && at && (joint.world[0] !== at[0] || joint.world[1] !== at[1])) {
      m.junctions.set(id, { ...joint, world: [at[0], at[1]] });
    }
  }
  const wires = rewire(m, diagram, model);
  drawWires(wires, m, diagram, still);
  if (diagram.meta?.wireHops === true) applyWireHops(m);
  return m;
}

/** The wires of `diagram` that can be drawn. Where they are not the ones
 *  `model` was made of, `m` gets their joints and nodes. */
function rewire(m: InternalModel, diagram: DiagramFile, model: InternalModel): Wire[] {
  const all = diagram.wires ?? [];
  const same = all.filter((w) => model.wireRenders.has(w.id));
  const joints = diagram.junctions ?? [];
  if (
    same.length === model.wireRenders.size && joints.length === model.junctions.size &&
    all.every(({ id, ends }) =>
      model.wireRenders.has(id)
        ? m.terminalToNode.has(ends[0]) && m.terminalToNode.get(ends[0]) === m.terminalToNode.get(ends[1])
        : !ends.every((e) => isThere(m, e)),
    )
  ) {
    return same;
  }
  m.junctions = new Map(
    joints.map((j) => [j.id, m.junctions.get(j.id) ?? { junction: j, world: j.layout?.at ?? [0, 0], degree: 0 }]),
  );
  const wires = all.filter((w) => w.ends.every((e) => isThere(m, e)));
  for (const [id, degree] of degrees(m.junctions.keys(), wires)) {
    m.junctions.set(id, { ...m.junctions.get(id)!, degree });
  }
  m.nodes = new Map();
  m.terminalToNode = new Map();
  connectNodes(m, wires);
  return wires;
}

const isThere = (m: InternalModel, end: WireEnd) =>
  m.terminals.has(end as TerminalRef) || m.buses.has(end) || m.junctions.has(end);

/** Give every hopping wire its `drawn` polyline (see `lib/wire-hops`). */
function applyWireHops(m: InternalModel): void {
  const runs = [...m.wireRenders.values()].map((r) => ({ id: r.wireId, path: r.path }));
  const dots = [...m.junctions.values()].map((j) => j.world);
  const hops: Map<string, Map<number, HopPoint[]>> = computeWireHops(runs, dots);
  // Under a dot that a wire is not joined to it would look joined. Where it
  // cannot hop (`breaks`) `wireLines` breaks it.
  for (const { wireId, seg, at, breaks } of passedDots(m)) {
    if (breaks) continue;
    const bySeg = hops.get(wireId) ?? new Map<number, HopPoint[]>();
    bySeg.set(seg, [...(bySeg.get(seg) ?? []), [at[0], at[1], DOT_CLEARANCE]]);
    hops.set(wireId, bySeg);
  }
  for (const [id, bySeg] of hops) {
    const r = m.wireRenders.get(id);
    if (r) r.drawn = hoppedPath(r.path, bySeg);
  }
}
