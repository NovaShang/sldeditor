/** What the selection is called: heads the card and says what the AI is asked
 *  about. */

import { useLocale, useT } from '../../i18n';
import { saysKind, shortKind } from '../../lib/part-name';
import { useEditorStore } from '../../store';
import { useInspectorSubject, type InspectorSubject } from '../inspector-subject';
import { useCircuitInHand, useSelectedCircuit, type CircuitInHand } from './circuit-in-hand';

export function selectionTitle(
  t: ReturnType<typeof useT>,
  subject: InspectorSubject,
  circuit: CircuitInHand | null,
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
  const circuit = useCircuitInHand();
  // Of a circuit all of it is meant, whichever part of it was pressed.
  return subject && (circuit ? t('circ.this', { name: circuit.title }) : selectionTitle(t, subject, null));
}

/** "Circuit breaker" within a sentence. Short forms like ATS stay, and German
 *  nouns. */
const within = (kind: string, locale: string) =>
  locale !== 'de' && /^\p{Lu}\p{Ll}/u.test(kind) ? kind[0].toLowerCase() + kind.slice(1) : kind;

/** The selection as the object of a command: "circuit breaker F4",
 *  "3 components". Of a circuit only when all of it is selected, whatever the
 *  card shows: the bar acts on what the solid frame is round. */
export function useActedOn(): string {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const subject = useInspectorSubject();
  const circuit = useSelectedCircuit();
  const node = useEditorStore((s) => s.selectedNode);
  if (circuit) return t('ctx.circuitNamed', { name: circuit.title });
  if (!subject) return '';
  if (subject.count != null) return t('ctx.things', { n: subject.count });
  if (node) return within(t('ctx.ariaNode'), locale);
  if (!subject.name || subject.name === subject.kind) return within(subject.kind.split(' / ')[0], locale);
  if (saysKind(subject.kind, subject.name)) return subject.name;
  return t('ctx.kindNamed', { kind: within(shortKind(subject.kind), locale), name: subject.name });
}
