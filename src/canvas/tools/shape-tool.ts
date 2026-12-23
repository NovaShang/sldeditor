/**
 * The gesture all shape tools share: press, drag, release. The drag in progress
 * is published as `annotationDraft` (`AnnotationDraftPreview` draws the ghost);
 * the release hands it to `commit`, which returns the new annotation, or null
 * for a drag too small to have been meant. The shape is selected afterwards, so
 * its panel is at hand; its grips wait for the pointer tool (see
 * `AnnotationHandles`), so the next shape can start on this one's corner.
 */

import { useEditorStore } from '../../store';
import type { NewAnnotation } from '../../store/store';
import { draftRect, MIN_RECT_SIZE, type AnnotationDraft } from '../../lib/annotation-geom';
import { snapPoint } from '../grid';
import { doneDrawing } from './after-drawing';
import type { Tool } from './types';

export function shapeTool(
  kind: AnnotationDraft['kind'],
  commit: (draft: AnnotationDraft) => NewAnnotation | null,
): Tool {
  const drop = () => useEditorStore.getState().setAnnotationDraft(null);
  return {
    id: kind,
    cursor: 'crosshair',

    onPointerDown(e, ctx) {
      if (e.button !== 0) return;
      e.preventDefault();
      const start = snapPoint(ctx.viewport.screenToSvg(e.clientX, e.clientY));
      useEditorStore.getState().setAnnotationDraft({ kind, start, current: start, constrain: e.shiftKey });
    },

    onPointerMove(e, ctx) {
      const store = useEditorStore.getState();
      const draft = store.annotationDraft;
      if (!draft) return;
      store.setAnnotationDraft({
        ...draft,
        current: snapPoint(ctx.viewport.screenToSvg(e.clientX, e.clientY)),
        constrain: e.shiftKey,
      });
    },

    onPointerUp(e, ctx) {
      const store = useEditorStore.getState();
      const draft = store.annotationDraft;
      store.setAnnotationDraft(null);
      if (!draft) return;
      // Commit from the release point itself — the last pointermove can lag
      // (or be absent entirely for synthetic/very fast drags).
      const current = snapPoint(ctx.viewport.screenToSvg(e.clientX, e.clientY));
      const made = commit({ ...draft, current, constrain: e.shiftKey });
      if (!made) return;
      store.setSelectedAnnotation(store.insertAnnotation(made));
      doneDrawing();
    },

    onPointerLeave: drop,
    onPointerCancel: drop,
    onDeactivate: drop,
  };
}

/** The box a drag swept, or null when it was only a click. */
export function sweptBox(draft: AnnotationDraft): { at: [number, number]; size: [number, number] } | null {
  const { at, size } = draftRect(draft);
  return size[0] < MIN_RECT_SIZE || size[1] < MIN_RECT_SIZE ? null : { at, size };
}
