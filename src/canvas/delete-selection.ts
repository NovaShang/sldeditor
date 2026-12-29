/** Delete or cut what is selected, and say so when a wire stayed open. A part of
 *  a circuit is named, with the way to delete all of it instead. */

import { t } from '../i18n';
import { libText } from '../i18n/library';
import { useNotice, type NoticeAct } from '../hooks/use-notice';
import { circuitOfPart, circuitTitle } from '../components/shell/circuit-in-hand';
import type { Circuit } from '../lib/circuits';
import { shownName } from '../lib/circuit-list';
import { kindAndName } from '../lib/part-name';
import { sentences } from '../lib/utils';
import { useEditorStore } from '../store';
import { soleOf } from '../store/own-card';

const NOTICE_MS = 6000;
/** With something to press in it. */
const ASKS_MS = 10_000;

/** "Circuit breaker F4" */
export function partName(id: string): string {
  const { internal } = useEditorStore.getState();
  const e = internal.elements.get(id)?.element;
  return e ? kindAndName(libText(`${e.kind}.name`, internal.library.get(e.kind)?.name ?? e.kind), e.name?.trim() && shownName(e)) : t('props.wire');
}

function remove(by: () => boolean | void, named = true): void {
  const before = useEditorStore.getState();
  const { diagram, selection } = before;
  const part = named ? soleOf(before) : null;
  const circuit = part && circuitOfPart(diagram, before.internal, part);
  const text = circuit && t('circ.deleted', { name: partName(part) });
  const leftOpen = by();
  // Only a joint of different cables stays when it is deleted.
  const kept = selection.length > 0 && useEditorStore.getState().diagram === diagram;
  const more = kept ? t('menu.jointKept') : leftOpen ? t('menu.wireLeftOpen') : '';
  if (circuit && !kept) say(more ? sentences([text + t('tbl.stop'), more]) : text!, [{ label: t('circ.deleteWhole'), run: () => instead(circuit) }]);
  else if (more) useNotice.getState().show(more, NOTICE_MS);
}

/** What was deleted, with the way back, for as long as nothing else was done. */
function say(text: string, acts: readonly NoticeAct[] = []): void {
  const { diagram } = useEditorStore.getState();
  useNotice.getState().show(text, ASKS_MS, [{ label: t('tool.undo'), run: () => useEditorStore.getState().undo() }, ...acts]);
  const off = useEditorStore.subscribe((s) => {
    if (s.diagram === diagram) return;
    off();
    useNotice.getState().done(text);
  });
}

/** All of the circuit and not only the part that just went: one step to undo. */
function instead(circuit: Circuit): void {
  useEditorStore.getState().undo();
  deleteCircuit(circuit);
}

export function deleteCircuit(circuit: Circuit): void {
  const s = useEditorStore.getState();
  const text = t('circ.deleted', { name: t('circ.this', { name: circuitTitle(s.internal, circuit) }) });
  s.setSelection(circuit.ids);
  s.deleteSelection();
  if (useEditorStore.getState().diagram !== s.diagram) say(text);
}

export const deleteSelected = (opts?: { closeWires?: boolean }): void =>
  remove(() => useEditorStore.getState().deleteSelection(opts));

export const deleteSelectedWire = (): void => remove(() => useEditorStore.getState().deleteSelectedWire());

export const cutSelected = (): void => remove(() => useEditorStore.getState().cutSelection(), false);
