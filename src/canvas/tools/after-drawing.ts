/**
 * What happens to a drawing tool once it has drawn something.
 *
 * All tools behave alike: they stay, so a row of feeders or of frames is drawn
 * in one go, and one Esc (or a right-click) gives the pointer back. What was
 * drawn last is selected, so its panel is there. With a finger the strip above
 * the bar says what is in hand and has the Done button (`TouchToolStrip`).
 */

import { useEditorStore } from '../../store';
import { isPhoneUx } from '../touch';

/** `false` makes shapes and tables return to the pointer after one use. */
export const DRAW_TOOLS_STAY = true;

export function doneDrawing(): void {
  if (!DRAW_TOOLS_STAY) useEditorStore.getState().setActiveTool(isPhoneUx() ? 'pan' : 'select');
}
