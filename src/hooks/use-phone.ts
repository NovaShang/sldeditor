import { atLeast, useEditorTier } from './editor-tier';
import { usePhoneLandscape } from './use-media-query';

/** The narrow form of the shell: smaller cells, one button for the views, the
 *  properties in place of the toolbar. Also for a phone on its side, which has
 *  the width but no height. */
export function usePhoneShell(): boolean {
  const tier = useEditorTier();
  return usePhoneLandscape() || atLeast(tier, 'compact');
}
