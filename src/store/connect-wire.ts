/**
 * Drawing a wire, as a pure step on the document: the store commits it, and
 * the preview compiles it, so what a drag shows is what the release draws.
 */

import type { DiagramFile, JunctionId, Wire, WireEnd, WireId } from '../model';
import { normalizePath } from '../model/wire-path';
import { wireIdFromEnds } from './id-allocator';

/**
 * How one end of a freshly-drawn wire should resolve at commit time. The wire
 * tool can land on an existing connectable, on empty space (→ mint a junction),
 * or on an existing wire body (→ split it and mint a junction at the tap).
 */
export type WireEndSpec =
  | { end: WireEnd }
  | { junctionAt: [number, number] }
  | { onWire: WireId; at: [number, number] };

/**
 * `d` with a wire from `from` to `to`, and that wire's id (null when there is
 * nothing to add: both ends on one point, or already joined by a wire).
 */
export function withNewWire(
  d: DiagramFile,
  from: WireEndSpec,
  to: WireEndSpec,
  opts?: { path?: [number, number][] },
): { diagram: DiagramFile; wireId: WireId | null } {
  // Pulled from a pin along its own wire: they are joined already, and a tap
  // would only leave a joint nobody sees.
  const onOwnWire = (a: WireEndSpec, b: WireEndSpec) =>
    'end' in a && 'onWire' in b && !!d.wires?.find((w) => w.id === b.onWire)?.ends.includes(a.end);
  if (onOwnWire(from, to) || onOwnWire(to, from)) return { diagram: d, wireId: null };
  let working = d;
  const usedIds = new Set<string>([
    ...working.elements.map((e) => e.id),
    ...(working.buses ?? []).map((b) => b.id),
    ...(working.junctions ?? []).map((j) => j.id),
  ]);
  const mintJunctionId = (): JunctionId => {
    let n = 1;
    while (usedIds.has(`J${n}`)) n++;
    const id = `J${n}`;
    usedIds.add(id);
    return id;
  };
  const addJunctionAt = (at: [number, number]): JunctionId => {
    const id = mintJunctionId();
    working = {
      ...working,
      junctions: [...(working.junctions ?? []), { id, layout: { at } }],
    };
    return id;
  };
  // Resolve a spec to a concrete WireEnd, performing any junction mint /
  // wire split as a side effect on `working`.
  const resolve = (spec: WireEndSpec): WireEnd | null => {
    if ('end' in spec) return spec.end;
    if ('junctionAt' in spec) return addJunctionAt(spec.junctionAt);
    // onWire: split the host wire at the tap point.
    const host = (working.wires ?? []).find((w) => w.id === spec.onWire);
    const jid = addJunctionAt(spec.at);
    if (!host) return jid;
    const rest = (working.wires ?? []).filter((w) => w.id !== spec.onWire);
    // Both halves stay the same conductor, so each keeps the host's label.
    const half = (a: WireEnd, b: WireEnd): Wire => ({
      id: wireIdFromEnds(a, b),
      ends: [a, b],
      ...(host.label ? { label: host.label } : {}),
    });
    working = {
      ...working,
      wires: mergeWires(rest, [
        half(host.ends[0], jid),
        half(jid, host.ends[1]),
      ]),
    };
    return jid;
  };
  const a = resolve(from);
  const b = resolve(to);
  if (a === null || b === null || a === b) return { diagram: working, wireId: null };
  const id = wireIdFromEnds(a, b);
  const existing = working.wires ?? [];
  // By its ends too: a wire from a host or an old file has an id of its own.
  const same = (w: Wire) =>
    (w.ends[0] === a && w.ends[1] === b) || (w.ends[0] === b && w.ends[1] === a);
  if (existing.some((w) => w.id === id || same(w))) return { diagram: working, wireId: null };
  const path = opts?.path && opts.path.length >= 2 ? normalizePath(opts.path) : null;
  const wire: Wire = { id, ends: [a, b], ...(path && path.length > 2 ? { path } : {}) };
  return { diagram: { ...working, wires: [...existing, wire] }, wireId: id };
}

/** Concatenate two wire lists, dropping duplicates (by content-hash id). */
export function mergeWires(a: Wire[], b: Wire[]): Wire[] {
  const seen = new Set<WireId>(a.map((w) => w.id));
  const out = a.slice();
  for (const w of b) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    out.push(w);
  }
  return out;
}
