/** What the selection is called: heads the card and says what the AI is asked
 *  about. */

import { useT } from '../../i18n';
import { useInspectorSubject, type InspectorSubject } from '../inspector-subject';
import { useSelectedCircuit } from './CircuitCard';

export function selectionTitle(
  t: ReturnType<typeof useT>,
  subject: InspectorSubject,
  circuit: ReturnType<typeof useSelectedCircuit>,
): string {
  if (circuit) return circuit.title;
  if (subject.count != null && subject.title === t('props.title')) return t('card.mixed', { n: subject.count });
  if (subject.count != null) return t('card.many', { n: subject.count, name: subject.title });
  const kind = subject.name === subject.title ? null : subject.kind;
  return [subject.name, kind].filter(Boolean).join(' ') || subject.title;
}

export function useSelectionTitle(): string | null {
  const t = useT();
  const subject = useInspectorSubject();
  const circuit = useSelectedCircuit();
  return subject && selectionTitle(t, subject, circuit);
}
