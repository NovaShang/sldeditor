/**
 * Load sums for the health panel by the supply graph, so that panel, drawing
 * and supply trace give one number: with the factors, over `fedFrom` links,
 * and by the switches as they are drawn.
 */

import type { InternalModel } from '../compiler/internal-model';
import { num } from '../health/graph';
import { RATED_KINDS, SERIES_PINS } from '../health/roles';
import type { DiagramFile } from '../model';
import { unitFlow } from './supply';
import { deviceAt, devicesAt, flood, sumLoads, supplyIndex, weightsFrom } from './supply-graph';

export interface LoadSum {
  knownKW: number;
  knownKVA: number;
  known: number;
  total: number;
  ratingKVA?: number;
  loadingPct?: number;
  parallelWith?: string[];
}

export function loadSums(d: DiagramFile, m: InternalModel) {
  const ix = supplyIndex(d, m);
  return {
    /** Every branch of a busbar that does not lead back to a supply. */
    bus(id: string): LoadSum | null {
      const own = ix.points.get(id);
      const cut = own ? { dev: id } : { point: id };
      const starts = own ?? [id];
      const below = new Set<string>();
      for (const p of starts) {
        for (const e of ix.edges.get(p) ?? []) {
          if (e.open || deviceAt(e.to) === id) continue;
          const branch = devicesAt(flood(ix, [e.to], cut));
          if (!ix.mains.some((x) => branch.has(x))) for (const x of branch) below.add(x);
        }
      }
      const s = sumLoads(ix, below, weightsFrom(ix, starts, below));
      return s.total ? { knownKW: s.kw, knownKVA: s.kva, known: s.known, total: s.total } : null;
    },
    /** A transformer or UPS. Null: not in service, or nothing behind it. */
    unit(id: string): LoadSum | null | 'unknown' {
      const flow = unitFlow(ix, id);
      if (!flow) return null;
      if (!flow.sum) return 'unknown';
      if (!flow.sum.total) return null;
      const { sum: s, share = 1, mates = [] } = flow;
      const e = m.elements.get(id)!.element;
      const unit = RATED_KINDS[e.kind];
      const rating = (num(e.params?.[unit.param]) ?? 0) * unit.toKVA;
      return {
        knownKW: s.kw * share,
        knownKVA: s.kva * share,
        known: s.known,
        total: s.total,
        ...(rating > 0 ? { ratingKVA: rating, loadingPct: ((s.kva * share) / rating) * 100 } : {}),
        ...(mates.length > 1 ? { parallelWith: mates.filter((x) => x !== id) } : {}),
      };
    },
    /** The parts that count of the loads behind a unit. */
    weights: (id: string, loads: ReadonlySet<string>) => weightsFrom(ix, [`${id}.${SERIES_PINS[m.elements.get(id)!.element.kind]![1]}`], loads),
  };
}
