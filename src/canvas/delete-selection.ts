/** Delete or cut what is selected, and say so when a wire stayed open. */

import { t } from '../i18n';
import { useNotice } from '../hooks/use-notice';
import { useEditorStore } from '../store';

const NOTICE_MS = 6000;

function tell(leftOpen: boolean): void {
  if (leftOpen) useNotice.getState().show(t('menu.wireLeftOpen'), NOTICE_MS);
}

export const deleteSelected = (opts?: { closeWires?: boolean }): void =>
  tell(useEditorStore.getState().deleteSelection(opts));

export const cutSelected = (): void => tell(useEditorStore.getState().cutSelection());
