/**
 * A fix shown on the drawing before it is made. The changed document lives in a
 * store of its own, which the canvas draws instead of the open one: nothing of
 * it reaches the document, its history or what is saved. It goes away as soon
 * as the drawing underneath is another, or something else is picked.
 */

import { create } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { Fix } from '../lib/fix';
import type { ElementId } from '../model';
import { createEditorStore, useEditorStore, type EditorState } from './store';

export interface FixPreview {
  /** Who shows it. Only the owner takes it away again. */
  owner: string;
  targets: readonly ElementId[];
  store: StoreApi<EditorState>;
  /** `ghost`: faint, what would be there; `pull`: in colour, what is being
   *  pulled out. By default its targets are lit. */
  look?: 'ghost' | 'pull';
}

interface FixPreviewState {
  preview: FixPreview | null;
  /** False when the fix would change nothing. */
  show: (owner: string, fix: Pick<Fix, 'targets' | 'apply'>, look?: FixPreview['look']) => boolean;
  clear: (owner?: string) => void;
}

let off: (() => void) | null = null;

export const useFixPreview = create<FixPreviewState>((set, get) => ({
  preview: null,
  show: (owner, fix, look) => {
    const { diagram, internal } = useEditorStore.getState();
    const store = createEditorStore();
    store.setState({ diagram, internal, readOnly: true });
    // The same way an edit goes, so that this is what confirming it draws.
    store.getState().dispatch(fix.apply);
    if (store.getState().diagram === diagram) return false;
    get().clear();
    set({ preview: { owner, targets: fix.targets, store, ...(look ? { look } : {}) } });
    off = useEditorStore.subscribe((s, before) => {
      const picked =
        s.selection !== before.selection ||
        s.selectedWire !== before.selectedWire ||
        s.selectedNode !== before.selectedNode ||
        s.selectedAnnotations !== before.selectedAnnotations ||
        s.selectedSheet !== before.selectedSheet;
      if (!picked && s.diagram === before.diagram && s.activeTool === before.activeTool) return;
      get().clear();
      // Picked on the drawing, but there only in the preview.
      const has = (id: string) => s.internal.elements.has(id) || s.internal.buses.has(id) || s.internal.junctions.has(id);
      if (s.selection.some((id) => !has(id)) || (s.selectedWire && !s.internal.wireRenders.has(s.selectedWire))) {
        s.clearSelection();
      }
    });
    return true;
  },
  clear: (owner) => {
    const { preview } = get();
    if (!preview || (owner !== undefined && preview.owner !== owner)) return;
    off?.();
    off = null;
    set({ preview: null });
  },
}));
