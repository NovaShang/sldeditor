/**
 * Global editor shortcuts. Runs once via the OneLineEditor root component
 * and reads/writes the store via `getState`. Shortcuts are inert when
 * focus is in an editable input/textarea so the property panel doesn't
 * eat the user's typing.
 */

import { useEffect } from 'react';
import { useEditorStore, type ToolId } from '../store';
import { isTypingKeyEvent } from '../lib/text-entry';
import { requestSheetDelete } from '../components/sheet-delete';
import { openQuickInsertAtPointer } from '../components/quick-insert-state';
import { isDragging } from './gesture';
import { finishTextEdit, takeTypingTail } from './text-edit';
import { selectAll } from './select-all';

/**
 * Step out of drawing state. Wire/busbar tools always return to select, and
 * so does the hand tool — Esc is the universal "back to the pointer".
 * Place tool clears its placeKind first; if no kind is selected, returns to
 * select. For non-drawing tools, falls back to clearing selection. Shared
 * between Esc and the canvas right-click handler (which only calls it for
 * drawing tools, so a right-click while panning is unaffected).
 */
export function exitDrawingState(): void {
  const store = useEditorStore.getState();
  const tool = store.activeTool;
  if (store.editingAnnotation || store.editingElement) {
    // Inline edit in progress whose focus slipped away: close it, keep the text.
    if (finishTextEdit()) return;
    store.setEditingAnnotation(null);
    store.setEditingElement(null);
    return;
  }
  if (
    tool === 'wire' ||
    tool === 'busbar' ||
    tool === 'junction' ||
    tool === 'text' ||
    tool === 'rect' ||
    tool === 'ellipse' ||
    tool === 'enclosure' ||
    tool === 'line' ||
    tool === 'table' ||
    tool === 'pan'
  ) {
    store.setActiveTool('select');
    return;
  }
  if (tool === 'place') {
    if (store.placeFromTerminal) store.setPlaceFromTerminal(null);
    else if (store.placeKind) store.setPlaceKind(null);
    else store.setActiveTool('select');
    return;
  }
  if (
    store.selectedNode ||
    store.selectedWire ||
    store.selectedSheet ||
    store.selection.length > 0 ||
    store.selectedAnnotations.length > 0
  ) {
    store.clearSelection();
  }
}


/**
 * Tool hotkeys (lower-case key → tool). B is the Busbar tool, which a circuit
 * diagram calls the Rail tool. F (frame) draws a rectangle — R is taken by
 * rotate, G by the grid toggle.
 */
const TOOL_KEYS: Readonly<Partial<Record<string, ToolId>>> = {
  v: 'select',
  h: 'pan',
  w: 'wire',
  b: 'busbar',
  j: 'junction',
  p: 'place',
  t: 'text',
  f: 'rect',
  o: 'ellipse',
  e: 'enclosure',
  l: 'line',
  d: 'table',
};

export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingKeyEvent(e)) return;
      // View-only: no editing shortcuts (delete/undo/redo/copy/paste/tools/
      // rotate/mirror). Space-to-pan lives in useViewport and is unaffected.
      if (useEditorStore.getState().readOnly) return;

      // Mid-drag the pointer has the drawing: undoing or deleting what is being
      // dragged would pull it out from under the gesture. Esc cancels the drag
      // and never gets here (see `gesture.ts`).
      if (isDragging()) return;

      // Perhaps still typing, after Enter closed a name.
      if (takeTypingTail(e, () => run(e))) {
        e.preventDefault();
        return;
      }
      run(e);
    };

    const run = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const store = useEditorStore.getState();

      // An in-canvas editor is open but focus slipped out of it (it lost a
      // race with a click, a host stole focus…). The user still believes
      // they are typing into it, so only Esc — which closes it — may act.
      if ((store.editingElement || store.editingAnnotation) && e.key !== 'Escape') return;

      // Cmd+Z / Cmd+Shift+Z — undo / redo. Save shortcut handled in TopBar.
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      // Cmd+Y — redo (Windows convention)
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      // Cmd+A — select everything drawn
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }
      // Cmd+C / Cmd+X / Cmd+V — copy / cut / paste. Covers both selection
      // channels: elements/buses/junctions and annotations.
      if (mod && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        const hasCopyable =
          store.selection.length > 0 || store.selectedAnnotations.length > 0;
        if (k === 'c') {
          if (!hasCopyable) return;
          e.preventDefault();
          store.copySelection();
          return;
        }
        if (k === 'x') {
          if (!hasCopyable) return;
          e.preventDefault();
          store.cutSelection();
          return;
        }
        if (k === 'v') {
          if (!store.clipboard) return;
          e.preventDefault();
          store.pasteClipboard();
          return;
        }
      }
      if (mod) return; // ignore other modified keys

      // Single-letter tools. Each one that acts also cancels the browser's
      // default: Firefox's "search for text when you start typing" (and its
      // quick-find bar) otherwise opens on the same keystroke and takes the
      // focus, so the next letter types into the find bar instead.
      // Alt+letter is left to the browser (menu access keys).
      const tool =
        e.altKey || e.key.length !== 1 || !Object.hasOwn(TOOL_KEYS, e.key.toLowerCase())
          ? undefined
          : TOOL_KEYS[e.key.toLowerCase()];
      if (tool) {
        e.preventDefault();
        store.setActiveTool(tool);
        return;
      }

      switch (e.key) {
        case 'r':
        case 'R':
          if (store.selection.length > 0) {
            e.preventDefault();
            store.rotateSelection(90);
          }
          return;
        case 'm':
        case 'M':
          if (store.selection.length > 0) {
            e.preventDefault();
            store.mirrorSelection();
          }
          return;
        case 'Delete':
        case 'Backspace':
          // One call covers the mixed set (elements/buses/junctions +
          // annotations) in a single undo entry.
          if (store.selection.length > 0 || store.selectedAnnotations.length > 0) {
            e.preventDefault();
            store.deleteSelection();
          } else if (store.selectedWire) {
            e.preventDefault();
            store.deleteSelectedWire();
          } else if (store.selectedNode) {
            e.preventDefault();
            store.deleteSelectedNode();
          } else if (store.selectedSheet) {
            e.preventDefault();
            requestSheetDelete(store.selectedSheet);
          }
          return;
        case 'Escape':
          exitDrawingState();
          return;
        case '/':
          // Quick insert: search the library, drop the pick at the mouse.
          e.preventDefault();
          openQuickInsertAtPointer();
          return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
