/**
 * Drawing health check: what the topology says that the picture does not.
 *
 * A CAD single-line diagram "looks right" while its lines may not touch and
 * its blocks may be loose strokes. This document has real topology and real
 * device kinds, so it can answer questions a drawing cannot: is everything
 * connected, does every device have a path to a supply, do voltage levels
 * meet only through a transformer, does a label say what the parameters say,
 * and how much load sits behind each bus and transformer.
 *
 * Positioning is "check hint" and "estimate", never compliance: nothing here
 * applies a code (NEC/IEC), and every rule is written to stay quiet when the
 * data to judge is missing. A false alarm costs more trust than a missed one,
 * so each rule below names the legitimate drawing it must not flag.
 *
 * Circuit diagrams (`meta.diagramType: 'circuit'`) get a different set: the
 * single-line rules about supplies, voltage levels and load totals mean
 * nothing on a drawing where one line is one conductor and the control
 * circuit has no "source" symbol, so they are skipped; the generic wiring
 * rules stay, and the device-tag rules (a contact needs its coil) join.
 *
 * Pure: (DiagramFile, InternalModel) → HealthReport. No store, no DOM.
 */

import type { DiagramFile } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { offLeg, passedDots } from '../lib/connection-dots';
import { barNodes as barNodesOf, buildGraph, demandOf, endsSupply, isEarthName, isLinkedSource, loopsOn, num, parseRatio, passesSupply, ratingOfLoad } from './graph';
import { loadSums } from '../lib/load-sums';
import { looksJoined } from './looks-joined';
import { isParamPrinted } from '../lib/param-labels';
import type { InternalModel } from '../compiler/internal-model';
import { countText, devicesOf } from '../lib/operators';
import { findReroutable } from '../compiler/wire-routing';
import { findMisreadWires, pinOwner } from '../compiler/wire-clearance';
import {
  CURRENT_RATED_KINDS,
  isActuatedTag,
  LOAD_KINDS,
  leadingTag,
  normalizeTag,
  OFF_SUPPLY_CATEGORIES,
  OFF_SUPPLY_KINDS,
  carriesContacts,
  OPERATED_KINDS,
  OPERATOR_KINDS,
  MAIN_ORIGIN_KINDS,
  ORIGIN_KINDS,
  RATED_KINDS,
  SERIES_PINS,
  UNWIRED_OK_KINDS,
  VOLTAGE_BOUNDARY_KINDS,
} from './roles';

export type HealthSeverity = 'error' | 'warning' | 'info';

export type HealthCode =
  /** A device (or bus) with none of its terminals wired. */
  | 'unwired'
  /** A wire that ends at a junction nothing else reaches. */
  | 'dangling-wire'
  /** A wire ends on top of another connection point (a junction, a
   *  terminal, a busbar) without being joined to it: it looks connected on
   *  the drawing and is not. The CAD failure this check exists for. */
  | 'looks-joined'
  /** A wire drawn through a symbol, or over a pin it is not joined to: by
   *  hand, or because the router found no way round. */
  | 'wire-crosses'
  /** An older drawing's wire on top of another net's wire: two that look like
   *  one. Only where routing it again would part them. */
  | 'wire-along'
  /** The supply is drawn but feeds (almost) nothing: most of the drawing
   *  has no path to it. Reported once, on the supply, instead of as dozens
   *  of separate islands. */
  | 'supply-disconnected'
  /** A series device whose supply side is open (a note: often the panel's
   *  incoming end on a drawing that shows no supply). */
  | 'open-side'
  /** A series device whose downstream side is open: the feeder ends here. */
  | 'feeder-end'
  /** Devices with no path to any supply (only when the drawing has one). */
  | 'unsupplied'
  /** The drawing has equipment but no supply symbol (diagram-level hint). */
  | 'no-origin'
  /** Buses of different voltage joined without a transformer. */
  | 'voltage-mix'
  /** Transformer ratio disagrees with the buses on its two sides. */
  | 'ratio-mismatch'
  /** A number in the device's name disagrees with its parameter. */
  | 'label-mismatch'
  /** Known downstream load already exceeds the rating. */
  | 'overload'
  /** A breaker, fuse, RCD or disconnector rated below what one load behind
   *  it draws at the least. */
  | 'rating-below-load'
  /** A DC-only device (PV, battery…) wired to a converter's AC side. */
  | 'dc-on-ac'
  /** Circuit diagram: a contact whose tag no coil (or overload relay)
   *  carries — nothing on the drawing operates it. */
  | 'contact-without-operator'
  /** Circuit diagram: a coil whose tag no contact carries. */
  | 'operator-without-contacts'
  /** Circuit diagram: two coils with the same tag. */
  | 'duplicate-operator'
  /** Circuit diagram: more contacts drawn than the device has. */
  | 'contact-overuse'
  /** Circuit diagram: one tag on devices of different kinds, or on contacts
   *  that carry the same terminal numbers. */
  | 'name-shared';

/** Rules that only make sense on a single-line diagram (supply paths,
 *  voltage levels, ratings); a circuit diagram skips them. */
const SINGLE_LINE_ONLY: ReadonlySet<HealthCode> = new Set<HealthCode>([
  'no-origin',
  'unsupplied',
  'supply-disconnected',
  'feeder-end',
  'overload',
  'rating-below-load',
  'voltage-mix',
  'ratio-mismatch',
]);

export { isEarthName, normalizeTag };

export interface HealthIssue {
  /** Stable across edits: code + the first target. Dismissals key on it. */
  id: string;
  code: HealthCode;
  severity: HealthSeverity;
  /** Element / bus ids the issue is about (first = where the marker goes). */
  targets: string[];
  /** The wire the issue is about, and the spot on it: the marker goes there
   *  and a click selects the wire. */
  wire?: { id: string; at: [number, number] };
  /** What routing the wire again would do: `'route'` draws it a better way,
   *  `'path'` does too but replaces a path drawn by hand. Absent when it would
   *  not help. `store.rerouteWires([issue.wire.id])` does it. */
  reroute?: 'route' | 'path';
  /** Values for the message template. */
  data?: Record<string, string | number>;
  /** The user marked this as intentional (`meta.healthDismissed`). */
  dismissed?: boolean;
}

export interface LoadSummary {
  /** Bus id, or element id for a transformer / UPS / busbar element. */
  targetId: string;
  targetType: 'bus' | 'element';
  /** Sum over loads whose rating is known. */
  knownKW: number;
  knownKVA: number;
  /** Loads with a known rating / all loads downstream. */
  known: number;
  total: number;
  /** Rating in kVA when the target has one (transformer, UPS). */
  ratingKVA?: number;
  /** knownKVA / ratingKVA × 100, a lower bound when known < total. */
  loadingPct?: number;
  /**
   * Other units (transformers / UPSs) feeding the same loads. The figures
   * above are then this unit's share — by rating, or equal when a rating is
   * missing — and `known` / `total` count the whole shared group.
   */
  parallelWith?: string[];
}

export interface HealthReport {
  issues: HealthIssue[];
  loads: LoadSummary[];
  /** At least one origin (grid, generator, PV, battery…) on the drawing. */
  hasOrigin: boolean;
  /**
   * How far the current ratings could be judged: devices with a rated current
   * to compare (`total`), and those where it was set beside a load
   * (`compared`) because rating, voltage and load were all known. "Nothing
   * found" means little without it.
   */
  ratings: { compared: number; total: number };
  /** The drawing has electrical content at all (elements or buses). */
  hasModel: boolean;
}

// ── numbers ─────────────────────────────────────────────────────────────

/** Two nominal voltages (kV) belong to the same level. Covers the LV family
 *  (380 / 400 / 415 V) and phase vs line voltage of one system (230 / 400 V),
 *  which a single drawing legitimately mixes. */
export function sameVoltageLevel(a: number, b: number): boolean {
  if (a <= 0 || b <= 0) return true;
  const r = a > b ? a / b : b / a;
  return r <= 1.15 || (r >= 1.6 && r <= 1.85);
}

export const UNIT_SCALE: Record<string, { dim: string; scale: number }> = {
  // Amps and kiloamps are different QUANTITIES on a breaker (rated current
  // vs breaking capacity), so they never compare: "63A" is not about Icu.
  a: { dim: 'I', scale: 1 },
  ka: { dim: 'Ik', scale: 1 },
  w: { dim: 'P', scale: 0.001 },
  kw: { dim: 'P', scale: 1 },
  mw: { dim: 'P', scale: 1000 },
  va: { dim: 'S', scale: 0.001 },
  kva: { dim: 'S', scale: 1 },
  mva: { dim: 'S', scale: 1000 },
  v: { dim: 'U', scale: 0.001 },
  kv: { dim: 'U', scale: 1 },
};

/** Distinct values per dimension written in a free-text name. A value next to
 *  a slash is part of a ratio ("10/0.4kV", "630A/25kA" is fine — different
 *  dimensions) and is ignored for its dimension. */
export function namedValues(name: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  // The number must start a token: "R23-05A" is a model code, not 5 A.
  // A comma followed by one or two digits is a decimal comma ("15,5 kW");
  // followed by three it is a thousands separator ("1,250 A").
  const re = /(\/\s*)?(?<![\w.,-])(\d+(?:[.,]\d+)?)\s*(kVA|MVA|VA|kW|MW|W|kV|V|kA|A)\b(\s*\/)?/g;
  for (const m of name.matchAll(re)) {
    const u = UNIT_SCALE[m[3].toLowerCase()];
    if (!u) continue;
    // "16×150kW", "2 x 630A", "150kW ×16": a per-unit figure the parameter
    // rightly multiplies out. Not comparable — poison the dimension.
    const before = name.slice(Math.max(0, (m.index ?? 0) - 4), m.index);
    const after = name.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 4);
    if (/\d\s*[x×*]\s*$/i.test(before) || /^\s*[x×*]\s*\d/i.test(after)) {
      out.set(u.dim, [NaN]);
      continue;
    }
    if (m[1] || m[4]) {
      out.set(u.dim, [NaN]); // ratio: poison this dimension
      continue;
    }
    const raw = /,\d{3}$/.test(m[2]) ? m[2].replace(',', '') : m[2].replace(',', '.');
    const v = Number(raw) * u.scale;
    const list = out.get(u.dim) ?? [];
    if (!list.some((x) => Number.isNaN(x) || Math.abs(x - v) < 1e-9)) list.push(v);
    out.set(u.dim, list);
  }
  return out;
}

// ── the check ───────────────────────────────────────────────────────────

export function checkHealth(diagram: DiagramFile, m: InternalModel): HealthReport {
  const issues: HealthIssue[] = [];
  const circuit = isCircuitDiagram(diagram);
  const hasModel = m.elements.size > 0 || m.buses.size > 0;
  const g = buildGraph(m);
  const kindOf = (id: string) => m.elements.get(id)?.element.kind ?? '';
  const categoryOf = (id: string) => m.elements.get(id)?.libraryDef?.category ?? '';
  const known = (id: string) => !!m.elements.get(id)?.libraryDef;
  // Never reported as unsupplied: control gear, instruments, relays, earthing.
  // A device sitting IN a conductor (an energy meter, a contactor) is always
  // judged, whatever its category.
  const offSupply = (id: string) =>
    !SERIES_PINS[kindOf(id)] &&
    (OFF_SUPPLY_KINDS.has(kindOf(id)) || OFF_SUPPLY_CATEGORIES.has(categoryOf(id)));
  // Does not carry supply on to what is behind it: earthing only. Control
  // contacts, push-buttons and coils DO pass it — a control circuit's loads
  // sit behind them, and blocking there made whole circuits read as
  // unsupplied in the 10-24 evaluation.
  const blocksSupply = (id: string) => endsSupply(m.elements.get(id));
  const pinIds = (id: string) => (m.elements.get(id)?.libraryDef?.terminals ?? []).map((t) => t.id);
  const nodeOfPin = (id: string, pin: string) => {
    const i = pinIds(id).indexOf(pin);
    return i < 0 ? undefined : g.devNodes.get(id)?.[i];
  };

  const isOrigin = (id: string) => ORIGIN_KINDS.has(kindOf(id)) && !isLinkedSource(m, id);
  const origins = [...m.elements.keys()].filter(isOrigin);
  const hasOrigin = origins.length > 0;

  // 1. Supply walk. Loads are leaves (power ends there); off-supply devices
  //    neither receive nor pass it; custom kinds pass it (unknown ≠ broken).
  const reachedDev = new Set<string>();
  const reachedNode = new Set<string>();
  const bars = barNodesOf(m);
  /** The conductors it passes the supply on to. */
  const passesTo = (id: string): (string | undefined)[] => {
    const re = m.elements.get(id);
    const nodes = g.devNodes.get(id) ?? [];
    return passesSupply(re) ? nodes : loopsOn(re, nodes) ? nodes.filter((n) => n && !bars.has(n)) : [];
  };
  // Boards on sheets of their own, by the device that feeds them (`fedFrom`).
  const boardsOf = new Map<string, string[]>();
  for (const [id, { element: e }] of m.elements) {
    if (e.fedFrom && m.elements.has(e.fedFrom)) boardsOf.set(e.fedFrom, [...(boardsOf.get(e.fedFrom) ?? []), id]);
  }
  const linked = new Set([...boardsOf].flat(2));
  {
    const queue: string[] = [...origins];
    for (const o of origins) reachedDev.add(o);
    while (queue.length) {
      const d = queue.shift()!;
      for (const board of boardsOf.get(d) ?? []) {
        if (reachedDev.has(board)) continue;
        reachedDev.add(board);
        queue.push(board);
      }
      for (const n of passesTo(d)) {
        if (!n || reachedNode.has(n)) continue;
        reachedNode.add(n);
        for (const d2 of g.nodeDevs.get(n) ?? []) {
          if (reachedDev.has(d2) || blocksSupply(d2)) continue;
          reachedDev.add(d2);
          queue.push(d2);
        }
      }
    }
  }

  // 6 canvas units ≈ a few screen pixels at normal zoom: close enough that
  // the drawing reads as joined. Measured on real drawings: of wire ends that
  // stop near another connection point, nearly all are within 1 unit and the
  // rest within 6; past that there is a visible gap.
  const NEAR = 6;
  const near = (a: readonly [number, number], b: readonly [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]) <= NEAR;
  const busUnder = (p: readonly [number, number]): string | null => {
    for (const [id, rb] of m.buses) {
      const { at, span, axis } = rb.geometry;
      const half = span / 2;
      if (axis === 'x' && Math.abs(p[1] - at[1]) <= NEAR && p[0] >= at[0] - half - NEAR && p[0] <= at[0] + half + NEAR) return id;
      if (axis === 'y' && Math.abs(p[0] - at[0]) <= NEAR && p[1] >= at[1] - half - NEAR && p[1] <= at[1] + half + NEAR) return id;
    }
    return null;
  };
  /** What an unwired device visibly sits on: a bus or another device's pin
   *  under one of its own pins. The commonest unwired case in the 10-25
   *  walkthrough was a breaker pushed onto a bus, which reads as connected. */
  const touching = (id: string, pin?: string): string | undefined => {
    for (const ref of m.elementToTerminals.get(id) ?? []) {
      if (pin && ref !== `${id}.${pin}`) continue;
      const own = m.terminals.get(ref);
      // PE / N pins sit on the body outline: one under a neighbour's pin is
      // symbols drawn close together, not a missed connection.
      if (!own || own.role) continue;
      const p = own.world;
      const bus = busUnder(p);
      if (bus) return bus;
      for (const t of m.terminals.values()) {
        if (t.role) continue;
        const owner = t.ref.slice(0, t.ref.indexOf('.'));
        if (owner !== id && near(t.world, p)) return owner;
      }
    }
    return undefined;
  };
  // 2. Wiring: unwired devices, open sides, feeder ends.
  const unwired = new Set<string>();
  const wiredPv = [...m.elements.keys()].some(
    (id) => kindOf(id) === 'pv' && (g.devNodes.get(id) ?? []).some(Boolean),
  );
  for (const [id, re] of m.elements) {
    const nodes = g.devNodes.get(id) ?? [];
    if (nodes.length === 0) continue; // no terminals at all
    if (nodes.every((n) => !n)) {
      unwired.add(id);
      if (!UNWIRED_OK_KINDS.has(re.element.kind)) {
        // An unwired PV module next to wired ones is usually the "typical
        // array" drawn for illustration (10-24 evaluation): a note, not a
        // warning.
        const illustrative = re.element.kind === 'pv' && wiredPv;
        const on = touching(id);
        issues.push({
          id: `unwired:${id}`,
          code: 'unwired',
          severity: illustrative ? 'info' : 'warning',
          targets: [id],
          ...(on ? { data: { touching: on } } : {}),
        });
      }
      continue;
    }
    const pair = SERIES_PINS[re.element.kind];
    if (!pair) continue;
    const a = nodeOfPin(id, pair[0]);
    const b = nodeOfPin(id, pair[1]);
    // Its other side goes on on another sheet.
    if (!!a === !!b || linked.has(id)) continue;
    const openPin = a ? pair[1] : pair[0];
    // Reached through its wired side → the open side faces away from the
    // supply: a feeder drawn to here and no further, which is a normal way to
    // draw an outgoing circuit. Not reached → it belongs to an unsupplied
    // island, which step 3 reports once for the whole group. Without any
    // supply on the drawing, fall back to the pin convention (second pin =
    // downstream).
    // A circuit diagram has no supply walk: judge by the pin convention.
    const bySupply = hasOrigin && !circuit;
    if (bySupply && !reachedDev.has(id)) continue;
    // Without a supply on the drawing, an open upstream side is just as often
    // the panel's incoming end drawn to here (10-24 evaluation: a main
    // breaker with nothing above it), so both directions are a note.
    // Lying on something without being joined to it, it looks connected.
    const on = touching(id, openPin);
    const data = on ? { touching: on } : undefined;
    const downstreamOpen = bySupply ? true : openPin === pair[1];
    issues.push(
      downstreamOpen
        ? { id: `feeder-end:${id}`, code: 'feeder-end', severity: 'info', targets: [id], ...(data ? { data } : {}) }
        : { id: `open-side:${id}`, code: 'open-side', severity: 'info', targets: [id], data: { pin: openPin, ...data } },
    );
  }

  // A neutral or earth bar drawn for completeness carries no phase wiring
  // on a single-line diagram, and wires cross it without joining on purpose.
  const NEUTRAL_EARTH = /^(n|pe|pen|neutral|neutro|nulo|neutre|earth|ground|gnd|terra|tierra|terre|земл|нейтр|ноль)\b|零线|中性|接地|地线|地排/i;
  for (const [id, rb] of m.buses) {
    if (NEUTRAL_EARTH.test((rb.bus.name ?? '').trim())) continue;
    if (!g.busNode.has(id)) {
      issues.push({ id: `unwired:${id}`, code: 'unwired', severity: 'warning', targets: [id] });
    }
  }
  // Wire ends at a junction with nothing else attached. If another
  // connection point sits on the same spot, the drawing shows a joint that
  // the model does not have; otherwise the wire simply stops in mid-air.
  // A junction with no wire at all is invisible and ignored.
  const lying = looksJoined(diagram, m);
  const onWire = new Set(lying.flatMap((l) => (l.wire ? [l.from] : [])));
  for (const [id, rj] of m.junctions) {
    if (rj.degree !== 1 || onWire.has(id)) continue;
    const myNode = m.terminalToNode.get(id);
    // What the end sits on, so the panel can offer to join them in one click
    // (the end cannot be grabbed by hand there: the press lands on the pin's
    // device). Pins first, then joints, then buses, as the drop gesture does.
    const joins =
      [...m.terminals.values()].find((t) => near(t.world, rj.world) && m.terminalToNode.get(t.ref) !== myNode)?.ref ??
      [...m.junctions].find(([j2, r2]) => j2 !== id && near(r2.world, rj.world) && m.terminalToNode.get(j2) !== myNode)?.[0] ??
      busUnder(rj.world) ??
      undefined;
    issues.push(
      joins
        ? { id: `looks-joined:${id}`, code: 'looks-joined', severity: 'warning', targets: [id], data: { joins } }
        // A free wire end in open space is usually deliberate: an incoming
        // line from the utility, an outgoing feeder drawn to the page edge.
        // Worth a note, not a warning (10-24 evaluation: most free ends were
        // drawn that way on purpose).
        : { id: `dangling-wire:${id}`, code: 'dangling-wire', severity: 'info', targets: [id] },
    );
  }

  // A dot with a wire through it that is not joined to it. One without wires
  // of its own is only a mark on the canvas.
  for (const { wireId, end, at, lone } of passedDots(m)) {
    if (lone) continue;
    const target = end ?? (diagram.wires ?? []).find((w) => w.id === wireId)!.ends[0];
    issues.push({
      id: `looks-joined:${wireId}:${end ?? at}`,
      code: 'looks-joined',
      severity: 'warning',
      targets: [pinOwner(target) ?? target],
      wire: { id: wireId, at },
      ...(end ? { data: { joins: end } } : {}),
    });
  }

  // Wires drawn over symbols they do not belong to there.
  // A note for lines that were there or drawn that way on purpose, so opening
  // an older drawing raises no alarm; a warning where the router, asked to
  // keep a wire clear, could not.
  const better = findReroutable(diagram, m);
  const wireById = new Map((diagram.wires ?? []).map((w) => [w.id, w]));
  for (const x of findMisreadWires(diagram.wires, m)) {
    // Over one pin and not through the symbol: a T without its dot.
    const pin = !x.own && !x.body && x.pins.length === 1 ? m.terminals.get(x.pins[0]) : undefined;
    const path = m.wireRenders.get(x.wireId)!.path;
    if (pin && path.some((p, i) => i > 0 && offLeg(path[i - 1], p, pin.world) <= 0.5)) {
      issues.push({
        id: `looks-joined:${x.wireId}:${pin.ref}`,
        code: 'looks-joined',
        severity: !m.unclear || wireById.get(x.wireId)?.route === 'plain' ? 'info' : 'warning',
        targets: [x.elementId],
        wire: { id: x.wireId, at: [pin.world[0], pin.world[1]] },
        data: { joins: pin.ref },
      });
      continue;
    }
    const byHand = !!m.wireRenders.get(x.wireId)?.userEdited;
    const old = !m.unclear || wireById.get(x.wireId)?.route === 'plain';
    const reroute = better.auto.has(x.wireId) ? 'route' : better.byHand.has(x.wireId) ? 'path' : undefined;
    issues.push({
      id: `wire-crosses:${x.wireId}:${x.elementId}`,
      code: 'wire-crosses',
      severity: old || byHand ? 'info' : 'warning',
      targets: [x.elementId],
      wire: { id: x.wireId, at: x.at },
      ...(reroute ? { reroute } : {}),
      data: { ...(x.own ? { own: 1 } : {}), ...(reroute || byHand ? {} : { stuck: 1 }) },
    });
  }
  // Pins, dots and loose ends that lie on something without being joined.
  const told = new Set(issues.flatMap((i) => (i.data?.touching && !(circuit && SINGLE_LINE_ONLY.has(i.code)) ? i.targets : [])));
  for (const { from, joins, wire, at, apart } of lying) {
    const id = pinOwner(from) ?? from;
    // An open pin on something is part of what is said about its device, unless
    // the user put it there and it was not joined.
    if (!apart && [from, joins].some((e) => e && m.terminalToNode.get(e) === undefined && told.has(pinOwner(e) ?? e))) continue;
    if (wire && issues.some((i) => i.wire?.id === wire && i.targets.includes(id) && (i.code === 'looks-joined' || i.code === 'wire-crosses'))) continue;
    issues.push({
      id: `looks-joined:${from}:${joins ?? wire}`,
      code: 'looks-joined',
      // As for wires over symbols: opening an older drawing raises no alarm.
      severity: wire && !m.unclear ? 'info' : 'warning',
      targets: [id],
      ...(wire ? { wire: { id: wire, at } } : {}),
      data: { joins: joins ?? wire!, from },
    });
  }

  for (const [id, at] of better.along) {
    issues.push({
      id: `wire-along:${id}`,
      code: 'wire-along',
      severity: 'info',
      targets: [pinOwner(wireById.get(id)!.ends[0]) ?? wireById.get(id)!.ends[0]],
      wire: { id, at },
      reroute: 'route',
    });
  }

  // 3. Unsupplied islands (only meaningful when a supply exists).
  //    Flood every unreached component once, through unreached nodes.
  type Island = { members: string[]; nodes: Set<string> };
  const islands: Island[] = [];
  if (hasOrigin && !circuit) {
    const seen = new Set<string>();
    for (const [id] of m.elements) {
      if (seen.has(id) || reachedDev.has(id) || unwired.has(id) || offSupply(id)) continue;
      const members: string[] = [];
      const nodes = new Set<string>();
      const stack = [id];
      seen.add(id);
      while (stack.length) {
        const d = stack.pop()!;
        // Control gear and instruments join the island (they connect it) but
        // are not listed as unsupplied themselves.
        if (!offSupply(d)) members.push(d);
        if (blocksSupply(d)) continue;
        for (const n of g.devNodes.get(d) ?? []) {
          if (!n || reachedNode.has(n) || nodes.has(n)) continue;
          nodes.add(n);
          for (const d2 of g.nodeDevs.get(n) ?? []) {
            if (seen.has(d2) || reachedDev.has(d2) || blocksSupply(d2)) continue;
            seen.add(d2);
            stack.push(d2);
          }
        }
      }
      if (members.length > 0) islands.push({ members, nodes });
    }
  }
  // A protective-earth network (PE bar, PE continuations, terminals, an
  // equipotential bond) is never energised and must not be: an island that
  // reaches an earth electrode, or is named as earth, is an earth network.
  // Only what cannot belong on one — a load, a device sitting in a
  // conductor — is still reported there.
  const earthExempt = new Set<string>();
  for (const isl of islands) {
    const earthed =
      [...isl.nodes].some((n) => (g.nodeDevs.get(n) ?? []).some((d) => kindOf(d) === 'earth')) ||
      [...g.busNode].some(([b, n]) => isl.nodes.has(n) && isEarthName(m.buses.get(b)?.bus.name)) ||
      isl.members.some((d) => isEarthName(m.elements.get(d)?.element.name));
    if (!earthed) continue;
    for (const d of isl.members) {
      if (!LOAD_KINDS.has(kindOf(d)) && !SERIES_PINS[kindOf(d)]) earthExempt.add(d);
    }
  }
  if (hasOrigin && !circuit) {
    const eligible = [...m.elements.keys()].filter(
      (id) => !offSupply(id) && !unwired.has(id) && !earthExempt.has(id) && !ORIGIN_KINDS.has(kindOf(id)),
    );
    const unreached = eligible.filter((id) => !reachedDev.has(id));
    if (unreached.length > 0 && unreached.length * 2 > eligible.length) {
      // Most of the drawing is cut off: the supply symbol is the thing that
      // is not connected (or is wired only to earth). One issue, on it.
      issues.push({
        id: `supply-disconnected:${origins.slice().sort()[0]}`,
        code: 'supply-disconnected',
        severity: 'warning',
        targets: origins.slice().sort(),
        data: { count: unreached.length, total: eligible.length },
      });
    }
  }
  if (circuit) {
    // Supply rules are single-line only (see SINGLE_LINE_ONLY).
  } else if (hasOrigin && !issues.some((i) => i.code === 'supply-disconnected')) {
    for (const isl of islands) {
      const members = isl.members.filter((d) => !earthExempt.has(d));
      if (members.length === 0) continue;
      const buses = [...g.busNode]
        .filter(([b, n]) => isl.nodes.has(n) && !isEarthName(m.buses.get(b)?.bus.name))
        .map(([b]) => b);
      const targets = [...members.sort(), ...buses.sort()];
      issues.push({
        id: `unsupplied:${targets[0]}`,
        code: 'unsupplied',
        severity: 'warning',
        targets,
        data: { count: members.length },
      });
    }
  } else if (!hasOrigin && hasModel && [...m.elements.values()].some((re) => LOAD_KINDS.has(re.element.kind))) {
    issues.push({ id: 'no-origin', code: 'no-origin', severity: 'info', targets: [] });
  }

  // 4. Voltage zones: flood through everything except voltage boundaries.
  const zoneOf = new Map<string, number>();
  {
    let z = 0;
    for (const n of g.nodeDevs.keys()) if (!zoneOf.has(n)) floodZone(n, z++);
    for (const [, n] of g.busNode) if (!zoneOf.has(n)) floodZone(n, z++);
  }
  function floodZone(start: string, z: number) {
    const stack = [start];
    zoneOf.set(start, z);
    while (stack.length) {
      const n = stack.pop()!;
      for (const d of g.nodeDevs.get(n) ?? []) {
        if (VOLTAGE_BOUNDARY_KINDS.has(kindOf(d)) || !known(d)) continue;
        for (const n2 of g.devNodes.get(d) ?? []) {
          if (!n2 || zoneOf.has(n2)) continue;
          zoneOf.set(n2, z);
          stack.push(n2);
        }
      }
    }
  }
  const zoneVolts = new Map<number, { kv: number; bus: string }[]>();
  const noteVolt = (node: string | undefined, kv: number | undefined, bus: string) => {
    if (!node || kv === undefined || !(kv > 0)) return;
    const z = zoneOf.get(node);
    if (z === undefined) return;
    const list = zoneVolts.get(z) ?? [];
    list.push({ kv, bus });
    zoneVolts.set(z, list);
  };
  for (const [id, rb] of m.buses) noteVolt(g.busNode.get(id), num(rb.bus.params?.Un), id);
  for (const [id, re] of m.elements) {
    const k = re.element.kind;
    if (k === 'busbar') noteVolt(g.devNodes.get(id)?.[0], num(re.element.params?.Un), id);
    if (k === 'busduct') {
      const v = num(re.element.params?.Un);
      noteVolt(g.devNodes.get(id)?.find(Boolean), v === undefined ? undefined : v / 1000, id);
    }
  }
  /** Distinct voltage levels in a zone, or [] when unknown. */
  const levels = (z: number | undefined) => {
    const out: { kv: number; bus: string }[] = [];
    for (const v of (z === undefined ? undefined : zoneVolts.get(z)) ?? []) {
      if (!out.some((o) => sameVoltageLevel(o.kv, v.kv))) out.push(v);
    }
    return out;
  };
  for (const [z, vs] of zoneVolts) {
    const lv = levels(z);
    if (lv.length < 2) continue;
    const buses = [...new Set(vs.map((v) => v.bus))].sort();
    issues.push({
      id: `voltage-mix:${buses[0]}`,
      code: 'voltage-mix',
      severity: 'error',
      targets: buses,
      data: { a: lv[0].kv, b: lv[1].kv },
    });
  }

  // 4b. DC-only devices on an AC side. Certain by the symbols alone: followed
  //     from the converter's AC pin through switches and fuses only. A net
  //     with a busbar on it is left alone — a battery hung on an AC board
  //     usually stands for a unit with its own inverter.
  const currentOf = (id: string, i: number) => m.elements.get(id)?.libraryDef?.terminals[i]?.current;
  const dcOnly = (id: string) => {
    const ts = m.elements.get(id)?.libraryDef?.terminals ?? [];
    return ts.length > 0 && ts.every((t) => t.current === 'dc');
  };
  const barNodes = new Set<string>(g.busNode.values());
  for (const id of m.elements.keys()) {
    if (kindOf(id) === 'busbar') for (const n of g.devNodes.get(id) ?? []) if (n) barNodes.add(n);
  }
  const onAc = new Set<string>();
  for (const [conv, re] of m.elements) {
    const ts = re.libraryDef?.terminals ?? [];
    // Only a converter that shows both sides: on a UPS block the battery has
    // no pin of its own to go to.
    if (!ts.some((t) => t.current === 'ac') || !ts.some((t) => t.current === 'dc')) continue;
    (g.devNodes.get(conv) ?? []).forEach((start, i) => {
      if (!start || currentOf(conv, i) !== 'ac') return;
      const nodes = new Set<string>([start]);
      const found = new Set<string>();
      for (const n of nodes) {
        for (const d of g.nodeDevs.get(n) ?? []) {
          if (dcOnly(d)) found.add(d);
          else if (SERIES_PINS[kindOf(d)] && !VOLTAGE_BOUNDARY_KINDS.has(kindOf(d))) {
            for (const n2 of g.devNodes.get(d) ?? []) if (n2) nodes.add(n2);
          }
        }
      }
      if ([...nodes].some((n) => barNodes.has(n))) return;
      for (const d of found) {
        if (onAc.has(d)) continue;
        onAc.add(d);
        issues.push({
          id: `dc-on-ac:${d}`,
          code: 'dc-on-ac',
          severity: 'warning',
          targets: [d, conv],
          data: { other: conv },
        });
      }
    });
  }

  // 5. Transformer ratio vs the voltage on each side.
  for (const [id, re] of m.elements) {
    if (re.element.kind !== 'transformer-2w') continue;
    const ratio = re.element.params?.ratio;
    if (typeof ratio !== 'string') continue;
    const parsed = parseRatio(ratio);
    if (!parsed) continue;
    const s1 = levels(zoneOf.get(nodeOfPin(id, 't1') ?? ''));
    const s2 = levels(zoneOf.get(nodeOfPin(id, 't2') ?? ''));
    if (s1.length !== 1 || s2.length !== 1) continue;
    const close = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) <= 0.1;
    const fitsAs = ([hv, lv]: [number, number]) =>
      (close(hv, s1[0].kv) && close(lv, s2[0].kv)) || (close(hv, s2[0].kv) && close(lv, s1[0].kv));
    const unitless = !/\bk?V\b/i.test(ratio);
    const fits =
      fitsAs(parsed) || (unitless && fitsAs([parsed[0] / 1000, parsed[1] / 1000]));
    if (!fits) {
      issues.push({
        id: `ratio-mismatch:${id}`,
        code: 'ratio-mismatch',
        severity: 'warning',
        targets: [id],
        data: { ratio, a: s1[0].kv, b: s2[0].kv },
      });
    }
  }

  // 6. Name vs parameters, same device, same dimension, unambiguous only.
  for (const [id, re] of m.elements) {
    const name = re.element.name;
    const def = re.libraryDef;
    if (!name || !def?.params) continue;
    const named = namedValues(name);
    if (named.size === 0) continue;
    for (const p of def.params) {
      const u = p.unit ? UNIT_SCALE[p.unit.toLowerCase()] : undefined;
      const v = num(re.element.params?.[p.name]);
      // Only what the drawing prints can contradict what it prints.
      if (!u || v === undefined || (p.showOnCanvas === 'listed' && !isParamPrinted(p, re.element))) continue;
      const inName = named.get(u.dim);
      if (!inName || inName.length !== 1 || Number.isNaN(inName[0])) continue;
      const pv = v * u.scale;
      if (Math.abs(pv - inName[0]) / Math.max(Math.abs(pv), Math.abs(inName[0]), 1e-9) > 0.01) {
        issues.push({
          id: `label-mismatch:${id}:${p.name}`,
          code: 'label-mismatch',
          severity: 'warning',
          targets: [id],
          data: { param: p.name, value: `${v}${p.unit ?? ''}` },
        });
      }
    }
  }

  // 7. Load roll-up behind buses, transformers and UPSs.
  const loads: LoadSummary[] = [];
  const ratings = { compared: 0, total: 0 };
  if (!circuit) for (const id of m.elements.keys()) if (CURRENT_RATED_KINDS.has(kindOf(id))) ratings.total++;
  if (hasOrigin && !circuit) {
    const loadRating = (id: string) => ratingOfLoad(m.elements.get(id)!.element);
    /** Devices in the component of `startNodes` once `cut` is removed. */
    const behind = (startNodes: string[], cutDev: string | null, cutNode: string | null) => {
      const devs = new Set<string>();
      const nodes = new Set<string>(startNodes);
      const stack = [...startNodes];
      while (stack.length) {
        const n = stack.pop()!;
        for (const d of g.nodeDevs.get(n) ?? []) {
          if (d === cutDev || devs.has(d)) continue;
          devs.add(d);
          if (LOAD_KINDS.has(kindOf(d)) || blocksSupply(d)) continue;
          for (const n2 of g.devNodes.get(d) ?? []) {
            if (!n2 || n2 === cutNode || nodes.has(n2)) continue;
            nodes.add(n2);
            stack.push(n2);
          }
        }
      }
      return devs;
    };
    const sum = (devs: Iterable<string>, weight?: (id: string) => number) => {
      let kw = 0, kva = 0, k = 0, t = 0;
      for (const d of devs) {
        if (!LOAD_KINDS.has(kindOf(d))) continue;
        t++;
        const r = loadRating(d);
        const part = weight?.(d) ?? 1;
        if (r) { k++; kw += r.kw * part; kva += r.kva * part; }
      }
      return { kw, kva, k, t };
    };
    const hasOriginIn = (devs: Set<string>) => [...devs].some(isOrigin);

    // Factors and boards fed over `fedFrom` came later than this roll-up. With
    // either, the figures are those of the supply trace; else as ever.
    const traced =
      boardsOf.size > 0 ||
      [...m.elements.values()].some(({ element: e }) => (LOAD_KINDS.has(e.kind) || e.kind === 'busbar') && demandOf(e.params) < 1) ||
      [...m.buses.values()].some(({ bus }) => demandOf(bus.params) < 1)
        ? loadSums(diagram, m)
        : null;

    // Buses (and busbar elements): every branch hanging off the bus that does
    // not lead back to a supply is downstream.
    const busTargets: { id: string; type: 'bus' | 'element'; node: string }[] = [
      ...[...g.busNode].map(([id, node]) => ({ id, type: 'bus' as const, node })),
      ...[...m.elements]
        .filter(([, re]) => re.element.kind === 'busbar')
        .map(([id]) => ({ id, type: 'element' as const, node: g.devNodes.get(id)?.[0] }))
        .filter((t): t is { id: string; type: 'element'; node: string } => !!t.node),
    ];
    for (const t of busTargets) {
      if (!reachedNode.has(t.node)) continue;
      if (traced) {
        const s = traced.bus(t.id);
        if (s) loads.push({ targetId: t.id, targetType: t.type, ...s });
        continue;
      }
      const down = new Set<string>();
      for (const d of g.nodeDevs.get(t.node) ?? []) {
        if (t.type === 'element' && d === t.id) continue;
        if (LOAD_KINDS.has(kindOf(d))) { down.add(d); continue; }
        const branchNodes = (g.devNodes.get(d) ?? []).filter((n): n is string => !!n && n !== t.node);
        const branch = behind(branchNodes, null, t.node);
        branch.add(d);
        if (!hasOriginIn(branch)) for (const x of branch) down.add(x);
      }
      const s = sum(down);
      if (s.t === 0) continue;
      loads.push({ targetId: t.id, targetType: t.type, knownKW: s.kw, knownKVA: s.kva, known: s.k, total: s.t });
    }
    // Transformers / UPS: the output side, unless only the input side is
    // supply-free (a drawing fed from below).
    const units: { id: string; down: Set<string>; alone: boolean; fromMain: boolean; ratingKVA?: number }[] = [];
    // The grid or a generator set: what keeps a board going, unlike a PV array.
    const hasMainIn = (devs: Set<string>) => [...devs].some((d) => MAIN_ORIGIN_KINDS.has(kindOf(d)) && isOrigin(d));
    for (const [id, re] of m.elements) {
      const rated = RATED_KINDS[re.element.kind];
      const pair = SERIES_PINS[re.element.kind];
      if (!rated || !pair || !reachedDev.has(id)) continue;
      const inN = nodeOfPin(id, pair[0]);
      const outN = nodeOfPin(id, pair[1]);
      if (!inN || !outN) continue;
      let down = behind([outN], id, null);
      let fromMain = false;
      if (hasOriginIn(down)) {
        const up = behind([inN], id, null);
        if (!hasOriginIn(up)) down = up;
        else fromMain = hasMainIn(up) && !hasMainIn(down);
      }
      const loadsBehind = new Set([...down].filter((d) => LOAD_KINDS.has(kindOf(d))));
      if (loadsBehind.size === 0) continue;
      const rating = num(re.element.params?.[rated.param]);
      units.push({ id, down: loadsBehind, alone: !hasOriginIn(down), fromMain, ...(rating && rating > 0 ? { ratingKVA: rating * rated.toKVA } : {}) });
    }
    // Rated current of what sits in the conductor, against the load behind
    // it. Everything here leans towards silence: the current is the least the
    // load can draw (three-phase at the highest voltage given for this part,
    // unity power factor: a drive or a capacitor bank in between keeps the
    // load's reactive current off this device), and loads are not added up, because which of them run together is not on the drawing. One
    // load that alone is too much for the device is certain.
    for (const [id, re] of m.elements) {
      if (!CURRENT_RATED_KINDS.has(re.element.kind)) continue;
      const rated = num(re.element.params?.In);
      const pair = SERIES_PINS[re.element.kind];
      if (!rated || !(rated > 0) || !pair) continue;
      const a = nodeOfPin(id, pair[0]);
      const b = nodeOfPin(id, pair[1]);
      if (!a || !b || a === b) continue;
      const kv = Math.max(0, ...(zoneVolts.get(zoneOf.get(a) ?? -1) ?? []).map((v) => v.kv));
      // Under 0.3 kV the figure may be the phase voltage of a 230/400 V system,
      // where the same power draws much less: nothing certain to say.
      if (kv < 0.3) continue;
      // Downstream is the side without a supply. Both or neither: a tie, a
      // ring, a PV feeder — the load is not this device's alone.
      const sides = [behind([a], id, null), behind([b], id, null)].filter((devs) => !hasOriginIn(devs));
      if (sides.length !== 1) continue;
      let most: { id: string; kw: number; amps: number } | null = null;
      for (const d of sides[0]) {
        // A panelboard's figure is usually what is installed on it, not drawn.
        const r = LOAD_KINDS.has(kindOf(d)) && kindOf(d) !== 'panelboard' ? loadRating(d) : null;
        if (!r) continue;
        const amps = r.kw / (Math.sqrt(3) * kv);
        if (!most || amps > most.amps) most = { id: d, kw: r.kw, amps };
      }
      if (!most) continue;
      ratings.compared++;
      if (most.amps > rated * 1.01) {
        issues.push({
          id: `rating-below-load:${id}`,
          code: 'rating-below-load',
          severity: 'warning',
          targets: [id, most.id],
          data: {
            other: most.id,
            rating: rated,
            load: Math.round(most.amps),
            kw: most.kw,
            a: kv,
            ...(most.amps > rated * 10 ? { units: 1 } : {}),
          },
        });
      }
    }

    // One that no supply gets around carries its loads alone, whatever other
    // transformers they pass further up or down. Two with the grid on one side
    // only are one above the other, even with a PV array on the lowest board.
    // Units that feed the same loads run in parallel (two transformers onto
    // one bus, or onto two halves joined by a closed tie): the load is shared,
    // not carried by each in full. The 10-25 walkthrough found both of a pair
    // showing the whole board at 80% each. Share by rating, which is how
    // equal-impedance units divide it; equally when a rating is missing.
    const group = new Map<string, string[]>();
    for (const u of units) {
      const mates = units.filter((v) => v === u || (!u.alone && !v.alone && !(u.fromMain && v.fromMain) && [...u.down].some((d) => v.down.has(d)))).map((v) => v.id);
      group.set(u.id, mates);
    }
    /** One transformer or UPS, and what is to be said about its load. */
    const report = (summary: LoadSummary) => {
      const { targetId, knownKVA: kva, ratingKVA } = summary;
      loads.push(summary);
      // Unknown loads can only add to the total, so a known sum over the
      // rating stays over it whatever the rest turn out to be. But the sum is
      // of nameplate ratings with no diversity factor, and loads rarely peak
      // together: up to 125% is a note, beyond that a warning. Far beyond
      // (10×) is almost always a unit slip in the loads (P is in MW on the
      // generic load), and the message says so.
      if (ratingKVA && kva > ratingKVA) {
        const ratioLoad = kva / ratingKVA;
        issues.push({
          id: `overload:${targetId}`,
          code: 'overload',
          severity: ratioLoad > 1.25 ? 'warning' : 'info',
          targets: [targetId],
          data: {
            load: Math.round(kva),
            rating: Math.round(ratingKVA),
            ...(ratioLoad > 10 ? { units: 1 } : {}),
          },
        });
      }
    };
    const told = new Set<string>();
    if (traced) {
      for (const id of m.elements.keys()) {
        if (!RATED_KINDS[kindOf(id)] || !reachedDev.has(id)) continue;
        const s = traced.unit(id);
        // Several supplies in a way nobody can tell: by the parts below.
        if (s === 'unknown') continue;
        told.add(id);
        if (s) report({ targetId: id, targetType: 'element', ...s });
      }
    }
    for (const u of units) {
      if (told.has(u.id)) continue;
      // Close the group transitively (A shares with B, B with C).
      const ids = new Set<string>([u.id]);
      const stack = [u.id];
      while (stack.length) for (const v of group.get(stack.pop()!) ?? []) if (!ids.has(v)) { ids.add(v); stack.push(v); }
      const mates = units.filter((v) => ids.has(v.id));
      const shared = new Set<string>();
      for (const v of mates) for (const d of v.down) shared.add(d);
      const s = sum(shared, traced?.weights(u.id, shared));
      const allRated = mates.every((v) => v.ratingKVA);
      const share = mates.length === 1
        ? 1
        : allRated
          ? u.ratingKVA! / mates.reduce((acc, v) => acc + v.ratingKVA!, 0)
          : 1 / mates.length;
      const kva = s.kva * share;
      const ratingKVA = u.ratingKVA;
      report({
        targetId: u.id, targetType: 'element', knownKW: s.kw * share, knownKVA: kva, known: s.k, total: s.t,
        ...(ratingKVA ? { ratingKVA, loadingPct: (kva / ratingKVA) * 100 } : {}),
        ...(mates.length > 1 ? { parallelWith: mates.filter((v) => v.id !== u.id).map((v) => v.id) } : {}),
      });
    }
  }

  // 8. Circuit diagrams: contacts and coils meet by device tag.
  if (circuit) issues.push(...tagIssues(m), ...contactIssues(m));

  const kept = circuit ? issues.filter((i) => !SINGLE_LINE_ONLY.has(i.code)) : issues;
  const dismissed = new Set(diagram.meta?.healthDismissed ?? []);
  for (const i of kept) if (dismissed.has(i.id)) i.dismissed = true;
  return { issues: kept, loads, ratings, hasOrigin, hasModel };
}

/**
 * Contacts without their coil, coils without contacts, and one tag on two
 * coils. Untagged devices are left alone (nothing to judge by), and so is
 * every kind not listed in `OPERATOR_KINDS` / `OPERATED_KINDS`: a push-button
 * or a limit switch is operated by hand or by the machine, not by a tag.
 *
 * Only coils are judged for having no contacts or a duplicate: a protection
 * device without auxiliary contacts is normal, and a 3-pole overload relay
 * drawn as three single-pole symbols legitimately repeats its tag.
 */
function tagIssues(m: InternalModel): HealthIssue[] {
  const out: HealthIssue[] = [];
  const coils = new Map<string, string[]>();
  const protection = new Set<string>();
  /** Breakers, drives, monitoring relays: their contacts are their own. */
  const carriers = new Set<string>();
  const coilOperated = new Set<string>();
  const contacts: { id: string; tag: string }[] = [];
  /** "-KM1 seal-in" is a contact of -KM1. */
  const tagsOf = (id: string, tag: string) => [tag, leadingTag(m.elements.get(id)!.element.name)];
  for (const [id, re] of m.elements) {
    const tag = normalizeTag(re.element.name);
    if (!tag) continue;
    const kind = re.element.kind;
    const family = OPERATOR_KINDS[kind];
    if (carriesContacts(kind, re.libraryDef?.category)) carriers.add(tag);
    if (family === 'coil') coils.set(tag, [...(coils.get(tag) ?? []), id]);
    else if (family === 'protection') protection.add(tag);
    const owners = OPERATED_KINDS[kind];
    // Worked by hand or by the machine: no coil to look for.
    if (owners && !kind.startsWith('contactor') && isActuatedTag(tag)) continue;
    if (owners) {
      contacts.push({ id, tag });
      if (owners.includes('coil')) for (const x of tagsOf(id, tag)) coilOperated.add(x);
    }
  }
  /** "KM1 coil" works what is called KM1. */
  const coilTags = new Set([...coils].flatMap(([tag, ids]) => tagsOf(ids[0], tag)));
  const display = (id: string) => (m.elements.get(id)?.element.name ?? '').split(/\r\n|\r|\n/)[0].trim();
  for (const { id, tag } of contacts) {
    const owners = OPERATED_KINDS[m.elements.get(id)!.element.kind];
    const owned = tagsOf(id, tag).some((x) => (owners.includes('coil') && coilTags.has(x)) || (owners.includes('protection') && protection.has(x)) ||
      (!owners.every((f) => f === 'protection') && !m.elements.get(id)!.element.kind.startsWith('contactor') && carriers.has(x)));
    if (!owned) {
      out.push({
        id: `contact-without-operator:${id}`,
        code: 'contact-without-operator',
        severity: 'warning',
        targets: [id],
        data: { tag: display(id) },
      });
    }
  }
  for (const [tag, ids] of coils) {
    const sorted = ids.slice().sort();
    if (sorted.length > 1) {
      out.push({
        id: `duplicate-operator:${sorted[0]}`,
        code: 'duplicate-operator',
        severity: 'warning',
        targets: sorted,
        data: { tag: display(sorted[0]), count: sorted.length },
      });
    }
    if (!tagsOf(ids[0], tag).some((x) => coilOperated.has(x))) {
      for (const id of sorted) {
        out.push({
          id: `operator-without-contacts:${id}`,
          code: 'operator-without-contacts',
          severity: 'info',
          targets: [id],
          data: { tag: display(id) },
        });
      }
    }
  }
  return out;
}

/** What the tags cannot settle, and contacts the device does not have. */
function contactIssues(m: InternalModel): HealthIssue[] {
  return devicesOf(m).flatMap((d): HealthIssue[] => {
    if (d.clash) {
      const coils = d.operators.filter((id) => OPERATOR_KINDS[m.elements.get(id)!.element.kind] === 'coil');
      // Two coils: said above.
      if (coils.length > 1) return [];
      const targets = [...d.clash].sort();
      return [{ id: `name-shared:${targets[0]}`, code: 'name-shared', severity: 'warning', targets, data: { tag: d.tag } }];
    }
    const twice: HealthIssue[] = d.doubled.length
      ? [{ id: `name-shared:${[...d.doubled].sort()[0]}`, code: 'name-shared', severity: 'warning', targets: [...d.doubled].sort(), data: { tag: d.tag } }]
      : [];
    if (!d.over || !d.has) return twice;
    const extra = d.contacts.filter((x) => x.form !== 'main').map((x) => x.id);
    return [
      ...twice,
      {
        id: `contact-overuse:${d.operators[0]}`,
        code: 'contact-overuse',
        severity: 'warning',
        targets: [d.operators[0], ...extra],
        data: { tag: d.tag, has: countText(d.has), drawn: countText(d.drawn) },
      },
    ];
  });
}
