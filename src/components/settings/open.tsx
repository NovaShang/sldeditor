import { t } from '../../i18n';
import { useEditorStore } from '../../store';
import { useCardOverride, type OwnCard } from '../../store/card-override';
import { SettingsCard } from './SettingsCard';

export const SETTINGS = 'settings';

/** The card, also for a sheet that is selected. */
export const settingsCard = (): OwnCard => ({
  id: SETTINGS,
  title: () => t('view.settings'),
  body: <SettingsCard />,
});

/** In the place of the card of what is selected, which it closes. */
export function openSettings(): void {
  const st = useEditorStore.getState();
  if (!st.selectedSheet) st.clearSelection();
  useCardOverride.getState().open(settingsCard());
}
