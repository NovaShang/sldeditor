/** The circuit the selection is about: all of it is selected, or one part. */

import { useMemo } from 'react';
import { libraryById } from '../../element-library';
import { useHealth } from '../../health/use-health';
import { useLocale } from '../../i18n';
import { libText } from '../../i18n/library';
import { circuitOf, listCircuits, type Circuit } from '../../lib/circuits';
import type { InternalModel } from '../../compiler/internal-model';
import { isCircuitDiagram, type DiagramFile } from '../../model';
import { useEditorStore } from '../../store';
import { soleOf, useOwnCard } from '../../store/own-card';

export interface CircuitInHand {
  circuit: Circuit;
  /** "F4 Oven" */
  title: string;
  /** The element or wire that is selected; none: every device is. */
  part?: string;
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const isTransformer = (m: InternalModel, id: string) => /^(auto)?transformer/.test(m.elements.get(id)?.element.kind ?? '');

/** The circuit that is shown for one of its parts. Not for a joint, and not for
 *  a transformer with its switches. (A tie between two sections is no circuit.) */
export function circuitOfPart(d: DiagramFile, m: InternalModel, id: string): Circuit | null {
  if (isCircuitDiagram(d) || m.buses.has(id) || m.junctions.has(id) || isTransformer(m, id)) return null;
  const c = circuitOf(d, m, id);
  if (!c || c.ids.length + c.wireIds.length < 2) return null;
  if (!c.loadIds.length && c.ids.some((x) => isTransformer(m, x))) return null;
  return c;
}

/** The circuit whose every device is selected, and nothing else. */
function wholeCircuit(d: DiagramFile, m: InternalModel, selection: readonly string[]): Circuit | null {
  if (selection.length < 2 || isCircuitDiagram(d)) return null;
  return listCircuits(d, m).find((c) => same(c.ids, selection)) ?? null;
}

/** "F4 Oven" */
export function circuitTitle(m: InternalModel, c: Circuit): string {
  const load = c.loadIds.length === 1 ? m.elements.get(c.loadIds[0])?.element : undefined;
  const kind = load && libText(`${load.kind}.name`, libraryById[load.kind]?.name ?? load.kind);
  return [c.device?.name, c.load ?? kind].filter(Boolean).join(' ') || c.id;
}

/** What `useCircuitInHand` gives, outside a component. */
export function circuitInHand(): { circuit: Circuit; part?: string } | null {
  const s = useEditorStore.getState();
  const part = soleOf(s);
  if (part) {
    const circuit = useOwnCard.getState().id === part ? null : circuitOfPart(s.diagram, s.internal, part);
    return circuit && { circuit, part };
  }
  const circuit = s.selectedAnnotations.length ? null : wholeCircuit(s.diagram, s.internal, s.selection);
  return circuit && { circuit };
}

/** The circuit the card is about. Null when nothing of one is selected, and
 *  for a part that is shown by itself. */
export function useCircuitInHand(): CircuitInHand | null {
  const locale = useLocale((s) => s.locale);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const selection = useEditorStore((s) => s.selection);
  const wire = useEditorStore((s) => s.selectedWire);
  const notes = useEditorStore((s) => s.selectedAnnotations);
  const own = useOwnCard((s) => s.id);
  const issues = useHealth().issues;
  return useMemo(() => {
    const found = circuitInHand();
    if (!found) return null;
    // Once more, with what the drawing check says of it.
    const circuit = listCircuits(diagram, internal, issues).find((c) => c.id === found.circuit.id) ?? found.circuit;
    return { ...found, circuit, title: circuitTitle(internal, circuit) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagram, internal, selection, wire, notes, own, issues, locale]);
}

/** The circuit whose every device is selected. */
export function useSelectedCircuit(): CircuitInHand | null {
  const found = useCircuitInHand();
  return found?.part ? null : found;
}
