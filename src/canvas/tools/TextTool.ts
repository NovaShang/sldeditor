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
import { releasedOffCanvas } from '../touch';
import type { Tool, ToolContext } from './types';

// A finger acts on release, so that a pinch neither drops a note nor ends the
// tool. The press it began with tells what it was on.
let press: PointerEvent | null = null;

function act(down: PointerEvent, at: PointerEvent, ctx: ToolContext): void {
  const store = useEditorStore.getState();
  // Clicking an existing annotation in text mode just selects it under
  // the regular select tool — editing is reserved for double-click so
  // single clicks don't accidentally trash content while repositioning.
  const existing = hitAnnotation(down.target);
  if (existing) {
    store.setActiveTool('select');
    store.setSelectedAnnotation(existing);
    return;
  }
  const pt = ctx.viewport.screenToSvg(at.clientX, at.clientY);
  store.setEditingAnnotation(store.addAnnotation([pt[0], pt[1]], ''));
}

const forget = () => {
  press = null;
};

export const TextTool: Tool = {
  id: 'text',
  cursor: 'text',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    e.preventDefault();
    // Clicking away from a text is how one is finished, not how one begins.
    if (endedAnEdit(e)) return;
    if (hitAnnotation(e.target)) e.stopPropagation();
    if (e.pointerType === 'touch') press = e;
    else act(e, e, ctx);
  },

  onPointerUp(e, ctx) {
    const down = press;
    press = null;
    if (down && down.pointerId === e.pointerId && !releasedOffCanvas(e, ctx)) act(down, e, ctx);
  },
  onPointerCancel: forget,
  onDeactivate: forget,
};
