/** Delete or cut what is selected, and say so when a wire stayed open. */

import { t } from '../i18n';
import { useNotice } from '../hooks/use-notice';
import { useEditorStore } from '../store';

const NOTICE_MS = 6000;

function remove(by: () => boolean): void {
  const { diagram, selection } = useEditorStore.getState();
  const leftOpen = by();
  // Only a joint of different cables stays when it is deleted.
  const kept = selection.length > 0 && useEditorStore.getState().diagram === diagram;
  if (leftOpen || kept) useNotice.getState().show(t(kept ? 'menu.jointKept' : 'menu.wireLeftOpen'), NOTICE_MS);
}

export const deleteSelected = (opts?: { closeWires?: boolean }): void =>
  remove(() => useEditorStore.getState().deleteSelection(opts));

export const cutSelected = (): void => remove(() => useEditorStore.getState().cutSelection());
