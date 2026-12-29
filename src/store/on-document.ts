/** When another document takes the place of the one that is open. */

import { isLoaded, useEditorStore } from './store';

/** Runs `then` after `setDiagram` or `loadDiagramFromFile`; not for edits, undo
 *  or a preview. For what is about the drawing that was open. */
export function onOtherDocument(then: () => void): () => void {
  return useEditorStore.subscribe((s, before) => {
    if (s.diagram !== before.diagram && !s.past.length && !s.future.length && isLoaded(s.diagram)) then();
  });
}
