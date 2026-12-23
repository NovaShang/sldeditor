/**
 * Text tool: click empty canvas to drop a note at the cursor and type into it
 * at once. A click elsewhere ends the typing, the next one starts another
 * note; Esc (or Ctrl/⌘+Enter) ends the typing and the tool, with the note
 * still selected.
 *
 * Clicking an existing note selects it instead of dropping a new one.
 */

import { useEditorStore } from '../../store';
import { hitAnnotation } from '../hit-test';
import { endedAnEdit } from '../text-edit';
import { exitToPanOnPhone } from '../touch';
import type { Tool } from './types';

export const TextTool: Tool = {
  id: 'text',
  cursor: 'text',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const store = useEditorStore.getState();
    // Clicking away from a text is how one is finished, not how one begins.
    if (endedAnEdit(e)) {
      e.preventDefault();
      return;
    }

    // Clicking an existing annotation in text mode just selects it under
    // the regular select tool — editing is reserved for double-click so
    // single clicks don't accidentally trash content while repositioning.
    const existing = hitAnnotation(e.target);
    if (existing) {
      e.preventDefault();
      e.stopPropagation();
      store.setActiveTool('select');
      store.setSelectedAnnotation(existing);
      return;
    }

    e.preventDefault();
    const pt = ctx.viewport.screenToSvg(e.clientX, e.clientY);
    const id = store.addAnnotation([pt[0], pt[1]], '');
    store.setEditingAnnotation(id);
    exitToPanOnPhone();
  },
};
