/** Every cable of a drawing, for the material list. What is one cable is said
 *  in `cable-runs.ts`; on a circuit diagram, where each core is a wire, the
 *  same text between the same two ends is. */

import type { InternalModel } from '../compiler/internal-model';
import { normalizeTag } from '../health/roles';
import type { DiagramFile, SymbolStandard, Wire } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { cablesAlong, cableText, coresOf, joinsOf, lengthGiven, lengthOfWire, ownerOf, plainCable, type CableRun } from './cable-runs';

/** Every cable of the drawing: wires that say what they are, or how long. */
export function cableRuns(d: DiagramFile, m: InternalModel): CableRun[] {
  const wires = (d.wires ?? []).filter((w) => m.wireRenders.has(w.id));
  const standard = d.meta?.symbolStandard;
  const list = isCircuitDiagram(d) ? coresTogether(m, wires, standard) : cablesAlong(wires, standard, joinsOf(d, m));
  return list;
}

/** The strip of a terminal: "-X1:3" and "-X1" are both of X1. */
function endOf(m: InternalModel, id: string): string {
  const e = m.elements.get(id)!.element;
  const strip = /^terminal/.test(e.kind) && normalizeTag(e.name).replace(/[:.]\d+[a-z]?$/, '');
  return strip ? `strip ${strip}` : id;
}

/** Wires side by side. What is complete goes first, and what leaves the size
 *  or the length open goes with it. */
function together(m: InternalModel, lines: readonly (readonly Wire[])[], standard: SymbolStandard | undefined): CableRun[] {
  const runs: (CableRun & { key: string; given?: number | string })[] = [];
  const parts = lines.flat().flatMap((w) => {
    const spec = cableText(w, standard);
    const [meters, given] = [lengthOfWire(w), lengthGiven(w)];
    return spec || given !== undefined ? [{ w, spec, key: plainCable(spec), meters, given }] : [];
  });
  const rank = (p: (typeof parts)[number]) => (p.key && p.given !== undefined ? 0 : p.key ? 1 : 2);
  for (const p of [...parts].sort((a, b) => rank(a) - rank(b))) {
    const same = runs.find((r) => (!r.key || !p.key || r.key === p.key) && (r.given === undefined || p.given === undefined || r.given === p.given));
    if (!same) {
      runs.push({ spec: p.spec, key: p.key, given: p.given, wires: [p.w], ...(p.meters !== undefined ? { meters: p.meters } : {}) });
      continue;
    }
    same.wires.push(p.w);
    if (!same.key) [same.spec, same.key] = [p.spec, p.key];
    if (p.meters !== undefined) same.meters = p.meters;
    same.given ??= p.given;
  }
  return runs.flatMap(({ key: _key, given: _given, ...run }) => {
    const own = lines.map((l) => l.filter((w) => run.wires.includes(w))).filter((l) => l.length);
    if (own.length < 2) return [run];
    const sized = own.flat().find((w) => coresOf(w) !== undefined);
    if (!sized) return [{ ...run, coresOpen: true as const }];
    // More wires than one cable has cores are several cables, as to a motor
    // started in star and delta. "3x2.5" may have a protective one drawn
    // besides; "3G2.5" has it.
    const cores = coresOf(sized)!;
    const earth = own.filter((l) => l.some((w) => w.ends.some((e) => m.terminals.get(e as never)?.role === 'pe'))).length;
    const besides = cores > 1 && !/\dg|\d\s+g|\+/i.test(run.spec) ? earth : 0;
    const n = Math.max(1, Math.ceil((own.length - besides) / cores));
    if (n === 1) return [run];
    // Those with a length first: a cable of which none has one lacks it.
    const list = [...own].sort((a, b) => Number(!hasLength(a)) - Number(!hasLength(b)));
    const each = Math.ceil(list.length / n);
    return Array.from({ length: n }, (_, i) => list.slice(i * each, (i + 1) * each)).filter((l) => l.length).map((l) => ({
      spec: run.spec,
      wires: l.flat(),
      ...(l.some(hasLength) ? { meters: run.meters } : {}),
    }));
  });
}
const hasLength = (line: readonly Wire[]) => line.some((w) => lengthOfWire(w) !== undefined);

/** On a circuit diagram: wires that bend at a joint, and then the cores that
 *  go from one device to the same other. */
function coresTogether(m: InternalModel, wires: readonly Wire[], standard: SymbolStandard | undefined): CableRun[] {
  const at = new Map<string, Wire[]>();
  for (const w of wires) for (const e of w.ends) if (m.junctions.has(e)) at.set(e, [...(at.get(e) ?? []), w]);
  const done = new Set<string>();
  const cores = new Map<string, Wire[][]>();
  wires.forEach((first) => {
    if (done.has(first.id)) return;
    done.add(first.id);
    const line = [first];
    const ends: string[] = [];
    for (const w of line) {
      for (const e of w.ends) {
        const meet = at.get(e) ?? [];
        const next = meet.length === 2 ? meet.find((x) => x !== w) : undefined;
        if (!next) ends.push(ownerOf(e));
        else if (!done.has(next.id)) {
          done.add(next.id);
          line.push(next);
        }
      }
    }
    const key = ends.every((id) => m.elements.has(id)) ? ends.map((id) => endOf(m, id)).sort().join('\u0000') : first.id;
    cores.set(key, [...(cores.get(key) ?? []), line]);
  });
  return [...cores.values()].flatMap((list) => together(m, list, standard));
}
