/**
 * Global editor shortcuts. Runs once via the OneLineEditor root component
 * and reads/writes the store via `getState`. Shortcuts are inert when
 * focus is in an editable input/textarea so the property panel doesn't
 * eat the user's typing.
 */

import { useEffect } from 'react';
import { arrangeable, useEditorStore, type ArrangeOp, type ToolId } from '../store';
import { DELETE_CLOSES_WIRE } from '../store/series';
import { inHostPopup, isTypingKeyEvent, latinKey } from '../lib/text-entry';
import { requestSheetDelete } from '../components/sheet-delete';
import { openQuickInsertAtPointer } from '../components/quick-insert-state';
import { isDragging } from './gesture';
import { finishTextEdit, takeTypingTail } from './text-edit';
import { selectAll } from './select-all';
import { cutSelected, deleteSelected } from './delete-selection';
import { duplicateHere } from './duplicate';
import { pasteHere } from './paste';
import { GRID_SIZE } from './grid';
import { flashJoins } from './join-feedback';
import { arrangeSelection } from './arrange-selection';
import { shareClipboard } from './shared-clipboard';
import { fillsWindow } from './fills-window';
import { zoomCommand } from './zoom';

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

/** One press moves the selection by a step of the grid, with Shift by five. */
const ARROWS: Readonly<Partial<Record<string, [number, number]>>> = {
  ArrowLeft: [-GRID_SIZE, 0],
  ArrowRight: [GRID_SIZE, 0],
  ArrowUp: [0, -GRID_SIZE],
  ArrowDown: [0, GRID_SIZE],
};
const FAST = 5;

/** Alt + letter, the keys Figma uses; the letters lie as the directions do.
 *  Shift + Alt spaces evenly. */
export const ARRANGE_KEYS: Readonly<Record<ArrangeOp, string>> = {
  left: 'A',
  centerX: 'H',
  right: 'D',
  top: 'W',
  centerY: 'V',
  bottom: 'S',
  distributeX: 'H',
  distributeY: 'V',
};

function arrangeOpOf(e: KeyboardEvent): ArrangeOp | undefined {
  // On a Mac Option + letter types another character; the key itself tells.
  const key = /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : e.code.replace(/^Key/, '');
  return (Object.keys(ARRANGE_KEYS) as ArrangeOp[]).find(
    (op) => ARRANGE_KEYS[op] === key && op.startsWith('distribute') === e.shiftKey,
  );
}

/** Something that has a use of its own for the arrow keys has the focus. */
const takesArrows = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('[role=menu], [role=listbox], [role=radiogroup], [role=slider], [role=tablist], [role=dialog]') !== null;

/** While a menu of the editor is open the arrow keys go through it, and not to
 *  the drawing behind it. */
function moveInMenu(e: KeyboardEvent): boolean {
  const menu = [...document.querySelectorAll<HTMLElement>('.ole-root [role=menu]')].at(-1);
  if (!menu || menu.classList.contains('ole-health-panel')) return false;
  // The colours stand in rows.
  const columns = Number(menu.dataset.columns ?? 0);
  const ahead = getComputedStyle(menu).direction === 'rtl' ? -1 : 1;
  const steps: Record<string, number> = {
    ArrowDown: columns || 1,
    ArrowUp: -(columns || 1),
    ...(columns ? { ArrowRight: ahead, ArrowLeft: -ahead } : {}),
  };
  const step = steps[e.key] ?? 0;
  // A slider or a choice inside has its own use for them.
  if (!step || (e.target instanceof Element && menu.contains(e.target) && e.target.closest('input, select, [role=radiogroup]'))) return true;
  const items = [...menu.querySelectorAll<HTMLElement>('button:not(:disabled), [role^=menuitem]:not(:disabled)')];
  const now = items.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  items[now < 0 ? (step > 0 ? 0 : items.length - 1) : (now + step + items.length) % items.length]?.focus();
  return true;
}

export function useKeyboardShortcuts(): void {
  useEffect(() => shareClipboard(), []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // The browser would zoom the page, toolbars and all. Ctrl + plus is no
      // text either, so it works while a field has the focus.
      const zoom = e.defaultPrevented ? null : zoomCommand(e);
      const elsewhere = e.shiftKey && !e.metaKey && !e.ctrlKey ? isTypingKeyEvent(e) : inHostPopup(document.activeElement);
      if (zoom && !elsewhere && fillsWindow()) {
        e.preventDefault();
        zoom();
        return;
      }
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
      const key = latinKey(e);
      const mod = e.metaKey || e.ctrlKey;
      const store = useEditorStore.getState();

      // An in-canvas editor is open but focus slipped out of it (it lost a
      // race with a click, a host stole focus…). The user still believes
      // they are typing into it, so only Esc — which closes it — may act.
      if ((store.editingElement || store.editingAnnotation) && key !== 'Escape') return;

      // Cmd+Z / Cmd+Shift+Z — undo / redo. Save shortcut handled in TopBar.
      if (mod && key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
        return;
      }
      // Cmd+Y — redo (Windows convention)
      if (mod && !e.shiftKey && key.toLowerCase() === 'y') {
        e.preventDefault();
        store.redo();
        return;
      }
      // Cmd+A — select everything drawn
      if (mod && key.toLowerCase() === 'a') {
        e.preventDefault();
        selectAll();
        return;
      }
      // Cmd+C / Cmd+X / Cmd+V — copy / cut / paste. Covers both selection
      // channels: elements/buses/junctions and annotations.
      if (mod && !e.shiftKey && !e.altKey) {
        const k = key.toLowerCase();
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
          cutSelected();
          return;
        }
        if (k === 'v') {
          if (!store.clipboard) return;
          e.preventDefault();
          pasteHere();
          return;
        }
        // Without a selection the browser may have its bookmark.
        if (k === 'd' && hasCopyable) {
          e.preventDefault();
          duplicateHere();
          return;
        }
      }
      if (mod) return; // ignore other modified keys

      const arrow = ARROWS[key];
      if (arrow) {
        if (e.defaultPrevented || moveInMenu(e)) return;
        if (e.altKey || takesArrows(e.target)) return;
        if (store.selection.length + store.selectedAnnotations.length === 0 && !store.selectedSheet) return;
        e.preventDefault();
        const n = e.shiftKey ? FAST : 1;
        flashJoins(store.nudgeSelection(arrow[0] * n, arrow[1] * n));
        return;
      }
      if (e.altKey) {
        const op = arrangeOpOf(e);
        const { align, distribute } = arrangeable(store.diagram, store.internal, store.selection, store.selectedAnnotations);
        if (!op || !(e.shiftKey ? distribute : align)) return;
        e.preventDefault();
        arrangeSelection(op);
        return;
      }

      // Single-letter tools. Each one that acts also cancels the browser's
      // default: Firefox's "search for text when you start typing" (and its
      // quick-find bar) otherwise opens on the same keystroke and takes the
      // focus, so the next letter types into the find bar instead.
      // Alt+letter is for lining things up, else the browser's (menu access keys).
      const tool =
        key.length !== 1 || !Object.hasOwn(TOOL_KEYS, key.toLowerCase())
          ? undefined
          : TOOL_KEYS[key.toLowerCase()];
      if (tool) {
        e.preventDefault();
        store.setActiveTool(tool);
        return;
      }

      switch (key) {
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
            deleteSelected({ closeWires: e.shiftKey ? !DELETE_CLOSES_WIRE : DELETE_CLOSES_WIRE });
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
