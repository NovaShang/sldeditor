/**
 * Text tool: click empty canvas to drop a note at the cursor and type into it
 * at once. A click elsewhere ends that note and starts the next one there, so
 * whatever is typed is always text; Esc (or Ctrl/⌘+Enter) ends the typing and
 * the tool, with the note still selected. A note nothing was written in goes.
 * With a finger the tap that ends a note does only that.
 *
 * A click on a note that is there puts the caret into it.
 */

import { isTextAnnotation } from '../../model';
import { useEditorStore } from '../../store';
import { hitAnnotation } from '../hit-test';
import { armEditCaret } from '../text-caret';
import { endedAnEdit } from '../text-edit';
import { releasedOffCanvas } from '../touch';
import type { Tool, ToolContext } from './types';

// A finger acts on release, so that a pinch neither drops a note nor ends the
// tool. The press it began with tells what it was on.
let press: PointerEvent | null = null;

const forget = () => {
  press = null;
};

function act(down: PointerEvent, at: PointerEvent, ctx: ToolContext): void {
  const store = useEditorStore.getState();
  const existing = hitAnnotation(down.target);
  const note = existing && store.diagram.annotations?.find((a) => a.id === existing);
  if (note && isTextAnnotation(note)) {
    armEditCaret(note.id, at.clientX, at.clientY);
    store.setEditingAnnotation(note.id);
    return;
  }
  // Any other kind is selected, under the pointer tool.
  if (existing) {
    store.setActiveTool('select');
    store.setSelectedAnnotation(existing);
    return;
  }
  const pt = ctx.viewport.screenToSvg(at.clientX, at.clientY);
  store.setEditingAnnotation(store.addAnnotation([pt[0], pt[1]], ''));
}

export const TextTool: Tool = {
  id: 'text',
  cursor: 'text',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    e.preventDefault();
    const onNote = hitAnnotation(e.target);
    if (onNote) e.stopPropagation();
    if (e.pointerType !== 'touch') return act(e, e, ctx);
    // A tap beside a note only ends the typing, or the on-screen keyboard
    // could never go away. The next one starts another note.
    press = endedAnEdit(e) && !onNote ? null : e;
  },

  onPointerUp(e, ctx) {
    const down = press;
    press = null;
    if (down && down.pointerId === e.pointerId && !releasedOffCanvas(e, ctx)) act(down, e, ctx);
  },
  onPointerCancel: forget,
  onDeactivate: forget,
};
