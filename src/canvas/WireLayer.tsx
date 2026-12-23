/**
 * Renders one polyline per Wire. Each polyline carries `data-wire-id` so
 * hit-test resolves to the specific wire (not the whole electrical node)
 * and `data-node-id` for "select-whole-node" affordances.
 *
 * Each visible wire is paired with a wider invisible hit polyline. A 1px
 * wire is too thin to comfortably click; the hit poly catches pointer
 * events within ~8px of the line and carries the same data attributes.
 *
 * Crossing ≠ connecting: where two wires of *different* electrical nodes
 * cross with no junction, the deterministically-chosen "under" wire is drawn
 * with a small gap at the crossing so it's unambiguous they aren't joined —
 * or, when the document has `meta.wireHops`, one of them hops the other with
 * a small arc (geometry from the compiler, identical in every export).
 * A wire that comes to lie under a dot without being joined there breaks or
 * hops likewise. A junction dot (rendered separately) remains the only "connected" signal.
 * The hit polyline is never gapped, so selection still spans the whole wire.
 *
 * A green-yellow (PE) wire gets a second, dashed polyline in the stripe
 * colour over its green base — the IEC 60445 look of the conductor itself.
 */

import { memo, useMemo } from 'react';
import { useCanvasStore } from '../store';
import { useLiveModel } from './live-routes';
import { DOT_CLEARANCE, passedDots } from '../lib/connection-dots';
import { findWireCrossings } from '../lib/wire-hops';
import type { WireRender } from '../compiler';
import { inkClass } from '../lib/colors';
import { PE_STRIPE_DASHARRAY } from '../lib/circuit-marks';
import { endOwner } from '../store/group-move';
import { maxAlarm, useRuntime } from '../runtime/runtime-context';
import type { AlarmLevel, Wire } from '../model';

type Pt = [number, number];

/** World-space half-width of the break drawn where a wire crosses under. */
const GAP_HALF = 4;

/** Split a polyline into sub-polylines, opening a 2·GAP_HALF gap at each cut. */
function gapPath(path: Pt[], cutsBySeg: Map<number, Pt[]>): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [path[0]];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const cuts = cutsBySeg.get(i);
    if (!cuts || cuts.length === 0) {
      cur.push(b);
      continue;
    }
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const along = (p: Pt) => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
    const sorted = cuts.slice().sort((p, q) => along(p) - along(q));
    for (const c of sorted) {
      const d = along(c);
      const d1 = Math.max(0, d - GAP_HALF);
      const d2 = Math.min(len, d + GAP_HALF);
      cur.push([a[0] + ux * d1, a[1] + uy * d1]);
      out.push(cur);
      cur = [[a[0] + ux * d2, a[1] + uy * d2]];
    }
    cur.push(b);
  }
  out.push(cur);
  return out.filter((s) => s.length >= 2);
}

/** `lines` without what lies within `DOT_CLEARANCE` of one of `dots`. */
function clearOf(lines: Pt[][], dots: readonly Pt[]): Pt[][] {
  for (const [cx, cy] of dots) {
    lines = lines.flatMap((line) => {
      const out: Pt[][] = [];
      let cur: Pt[] = [];
      const end = () => {
        if (cur.length > 1) out.push(cur);
        cur = [];
      };
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(dx, dy);
        if (len === 0) continue;
        const along = ((cx - a[0]) * dx + (cy - a[1]) * dy) / len;
        const off2 = (a[0] + (dx / len) * along - cx) ** 2 + (a[1] + (dy / len) * along - cy) ** 2;
        const half = off2 < DOT_CLEARANCE ** 2 ? Math.sqrt(DOT_CLEARANCE ** 2 - off2) : 0;
        const at = (d: number): Pt => [a[0] + (dx / len) * d, a[1] + (dy / len) * d];
        const [from, to] = [Math.max(0, along - half), Math.min(len, along + half)];
        if (half === 0 || from >= len || to <= 0) {
          if (!cur.length) cur.push(a);
          cur.push(b);
          continue;
        }
        if (from > 0) {
          if (!cur.length) cur.push(a);
          cur.push(at(from));
        }
        end();
        if (to < len) cur.push(at(to), b);
      }
      end();
      return out;
    });
  }
  return lines;
}

/** Cut points of the legacy crossing break, per "under" wire and segment. */
function gapCuts(
  renders: readonly WireRender[],
  wires: readonly Wire[] | undefined,
  terminalToNode: ReadonlyMap<string, string>,
): Map<string, Map<number, Pt[]>> {
  const cuts = new Map<string, Map<number, Pt[]>>();
  const wireToNode = new Map<string, string>();
  for (const w of wires ?? []) {
    const node = terminalToNode.get(w.ends[0]);
    if (node) wireToNode.set(w.id, node);
  }
  const runs = renders.map((r) => ({ id: r.wireId, path: r.path }));
  for (const x of findWireCrossings(runs)) {
    const a = renders[x.a.run].wireId;
    const b = renders[x.b.run].wireId;
    // Only gap genuinely different electrical nodes (same node = connected).
    const na = wireToNode.get(a);
    const nb = wireToNode.get(b);
    if (!(na && nb && na !== nb)) continue;
    const under = a < b ? x.a : x.b;
    const id = renders[under.run].wireId;
    let bySeg = cuts.get(id);
    if (!bySeg) {
      bySeg = new Map();
      cuts.set(id, bySeg);
    }
    const arr = bySeg.get(under.seg) ?? [];
    arr.push(x.at);
    bySeg.set(under.seg, arr);
  }
  return cuts;
}

export function WireLayer() {
  const model = useLiveModel();
  const { wireRenders, terminalToNode } = model;
  const wires = useCanvasStore((s) => s.diagram.wires);
  const selectedWire = useCanvasStore((s) => s.selectedWire);
  const selectedNode = useCanvasStore((s) => s.selectedNode);
  const hops = useCanvasStore((s) => s.diagram.meta?.wireHops === true);
  const runtime = useRuntime().props;

  // Build a quick wireId → nodeId lookup so each rendered polyline knows
  // its containing electrical node. In the same pass, a wire inherits the
  // alarm of whatever it is attached to: "the symbol AND the wires leaving
  // it" light up together, and a wire between two alarmed devices takes the
  // worse of the two. Deliberately per-wire, not per-node — the whole net
  // turning red would say "de-energised", which is a different feature.
  const wireToNode = new Map<string, string>();
  const wireAlarm = new Map<string, AlarmLevel>();
  for (const w of wires ?? []) {
    const node = terminalToNode.get(w.ends[0]);
    if (node) wireToNode.set(w.id, node);
    const level = maxAlarm(
      runtime[endOwner(w.ends[0])]?.alarm,
      runtime[endOwner(w.ends[1])]?.alarm,
    );
    if (level !== 'none') wireAlarm.set(w.id, level);
  }

  // ---- Crossings. A document with `meta.wireHops` draws the compiled
  // `drawn` polyline (arcs already sampled in by the compiler). Otherwise the
  // legacy break: for each different-net crossing, gap the "under" wire (the
  // one with the smaller wire id, deterministic). Memoised — the crossing scan
  // used to run all-pairs on every render, selection changes included.
  const renders = useMemo(
    () => Array.from(wireRenders.values()).filter((r) => r.path.length >= 2),
    [wireRenders],
  );
  const cuts = useMemo(
    () =>
      hops
        ? new Map<string, Map<number, Pt[]>>()
        : gapCuts(renders, wires, terminalToNode),
    [renders, hops, terminalToNode, wires],
  );

  // Dots a wire runs through without being joined there: it breaks beside them.
  // With hops on it has gone round them already, except where only the canvas
  // shows the dot, or where the wire has its corner.
  const apart = useMemo(() => {
    const out = new Map<string, Pt[]>();
    for (const { wireId, at, lone, corner } of passedDots(model, wires)) {
      if (!hops || lone || corner) out.set(wireId, [...(out.get(wireId) ?? []), at]);
    }
    return out;
  }, [model, wires, hops]);

  return (
    <g className="ole-wire-layer" fill="none" stroke="currentColor" strokeWidth={1}>
      {renders.map((r) => {
        const path = r.path as Pt[];
        const nodeId = wireToNode.get(r.wireId);
        const isNodeSelected = selectedNode != null && selectedNode === nodeId;
        const bySeg = cuts.get(r.wireId);
        // Visible geometry: a single polyline, or gapped sub-polylines where
        // this wire crosses under another net.
        const drawn = r.drawn ? [r.drawn] : bySeg ? gapPath(path, bySeg) : [path];
        const dots = apart.get(r.wireId);
        const visible = dots ? clearOf(drawn, dots) : drawn;
        return (
          <WireShape
            key={r.wireId}
            wireId={r.wireId}
            nodeId={nodeId}
            points={toPoints(path)}
            visible={visible.map(toPoints).join('|')}
            manual={r.userEdited}
            selected={selectedWire === r.wireId || isNodeSelected}
            alarm={wireAlarm.get(r.wireId)}
            color={r.color}
          />
        );
      })}
    </g>
  );
}

const strings = new WeakMap<object, string>();
function toPoints(path: readonly (readonly [number, number])[]): string {
  let s = strings.get(path);
  if (s === undefined) {
    s = path.map((p) => `${p[0]},${p[1]}`).join(' ');
    strings.set(path, s);
  }
  return s;
}

/** One wire. Memoised on plain values: a drag redraws the layer at every grid
 *  step, and nearly all of its wires are where they were. */
const WireShape = memo(function WireShape({
  wireId,
  nodeId,
  points,
  visible,
  manual,
  selected,
  alarm,
  color,
}: {
  wireId: string;
  nodeId: string | undefined;
  points: string;
  /** Visible polylines, `|` between them. */
  visible: string;
  manual: boolean | undefined;
  selected: boolean;
  alarm: AlarmLevel | undefined;
  color: WireRender['color'];
}) {
  const parts = visible.split('|');
  const isSelected = selected ? 'true' : undefined;
  return (
    <>
      <polyline data-wire-id={wireId} data-node-id={nodeId} className="ole-wire-hit" points={points} />
      {parts.map((seg, idx) => (
        <polyline
          key={idx}
          data-wire-id={wireId}
          data-node-id={nodeId}
          data-manual={manual ? 'true' : undefined}
          data-selected={isSelected}
          data-alarm={alarm}
          className={inkClass(color) ? `ole-wire ${inkClass(color)}` : 'ole-wire'}
          points={seg}
        />
      ))}
      {color === 'green-yellow' &&
        parts.map((seg, idx) => (
          <polyline
            key={`pe-${idx}`}
            data-selected={isSelected}
            className="ole-pe-stripe"
            strokeDasharray={PE_STRIPE_DASHARRAY}
            points={seg}
          />
        ))}
    </>
  );
});
