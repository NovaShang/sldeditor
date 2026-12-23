/**
 * Text tool: click empty canvas to drop a note at the cursor and type into it
 * at once. A click elsewhere ends that note and starts the next one there, so
 * whatever is typed is always text; Esc (or Ctrl/⌘+Enter) ends the typing and
 * the tool, with the note still selected. A note nothing was written in goes.
 *
 * A click on a note that is there puts the caret into it.
 */

import { isTextAnnotation } from '../../model';
import { useEditorStore } from '../../store';
import { hitAnnotation } from '../hit-test';
import { armEditCaret } from '../text-caret';
import type { Tool } from './types';

export const TextTool: Tool = {
  id: 'text',
  cursor: 'text',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const store = useEditorStore.getState();
    const existing = hitAnnotation(e.target);
    const note = existing && store.diagram.annotations?.find((a) => a.id === existing);
    if (note && isTextAnnotation(note)) {
      e.preventDefault();
      e.stopPropagation();
      armEditCaret(note.id, e.clientX, e.clientY);
      store.setEditingAnnotation(note.id);
      return;
    }
    // Any other kind is selected, under the pointer tool.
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
  },
};
