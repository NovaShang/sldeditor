/**
 * Where the caret goes when an in-canvas text editor opens.
 *
 * Notes and table cells: at the pointer. Names (`NameEditor`): the whole name
 * is selected, see `RENAME_SELECTS`.
 *
 * The gesture that opens an editor (click-again on a selected note, a
 * double-click on a label) knows where the pointer was; the editor that
 * mounts a render later does not. The tool arms the point here, the editor
 * reads it on mount and puts the caret under the pointer — the way any text
 * editor behaves. Opened any other way (a device body, the text tool, a
 * toolbar button) the caret goes to the end.
 *
 * Never select-all in a note: with the whole text selected the first keystroke
 * replaced it, which is how users lost notes they meant to touch up.
 */

/** Renaming a device or busbar starts with its name selected, as renaming a
 *  file does: a tag is short and mostly replaced whole. A further click puts
 *  the caret where it lands, Esc without typing changes nothing. `false`: the
 *  caret goes to the pointer, as in a note. */
export const RENAME_SELECTS = true;

export function selectForRename(el: HTMLElement, key: string): void {
  if (!RENAME_SELECTS) return placeEditCaret(el, key);
  el.focus({ preventScroll: true });
  const sel = el.ownerDocument.defaultView?.getSelection();
  if (!sel) return;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  sel.removeAllRanges();
  sel.addRange(range);
}

/** An armed point older than this belongs to some earlier gesture. */
const ARM_TTL_MS = 1000;

let armed: { key: string; x: number; y: number; t: number } | null = null;

/**
 * Remember where the pointer was (client coordinates) when the gesture that
 * opens the editor for `key` (an annotation or element id) landed on its text.
 */
export function armEditCaret(key: string, clientX: number, clientY: number): void {
  armed = { key, x: clientX, y: clientY, t: Date.now() };
}

/**
 * Focus `el` (the editor for `key`) and put a collapsed caret at the armed
 * point, else at the end. The point is read, not consumed — an effect that
 * runs twice (React StrictMode) must land the caret in the same place — and
 * the key keeps it from steering a different editor.
 */
export function placeEditCaret(el: HTMLElement, key: string): void {
  const pt =
    armed && armed.key === key && Date.now() - armed.t <= ARM_TTL_MS ? armed : null;
  el.focus({ preventScroll: true });
  const sel = el.ownerDocument.defaultView?.getSelection();
  if (!sel) return;
  const range = (pt && caretRangeAt(el, pt.x, pt.y)) ?? endRange(el);
  sel.removeAllRanges();
  sel.addRange(range);
}

function caretRangeAt(el: HTMLElement, cx: number, cy: number): Range | null {
  const doc = el.ownerDocument;
  // The editor box does not sit exactly over the drawn text (the name editor
  // has its own type size and line box), so a click on the label's glyphs
  // can land just outside it. Pull the point into the box: the caret then
  // follows the click's column instead of falling back to the end.
  const box = el.getBoundingClientRect();
  let x = cx;
  let y = cy;
  if (box.width > 2 && box.height > 2) {
    x = Math.min(Math.max(x, box.left + 1), box.right - 1);
    y = Math.min(Math.max(y, box.top + 1), box.bottom - 1);
  }
  let node: Node | null = null;
  let offset = 0;
  if (typeof doc.caretPositionFromPoint === 'function') {
    const p = doc.caretPositionFromPoint(x, y);
    if (p) {
      node = p.offsetNode;
      offset = p.offset;
    }
  } else if (typeof doc.caretRangeFromPoint === 'function') {
    const r = doc.caretRangeFromPoint(x, y);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || !el.contains(node)) return null;
  const range = doc.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  return range;
}

function endRange(el: HTMLElement): Range {
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  return range;
}
