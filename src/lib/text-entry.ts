/**
 * "Is the user typing?" — the one question every global key handler and the
 * canvas focus guard must agree on. Single-key shortcuts (M mirrors, R
 * rotates, Backspace deletes) are destructive, so a name typed into any field
 * must never reach them, wherever that field lives (property panel, in-canvas
 * name editor, annotation editor, a host's own input).
 */

/** A focused node that takes typed text: input, textarea, select, contenteditable. */
export function isTextEntry(node: EventTarget | null | undefined): boolean {
  if (typeof HTMLElement === 'undefined' || !(node instanceof HTMLElement)) return false;
  const tag = node.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    node.isContentEditable
  );
}

/** In a dialog or a menu of the page around the editor. The editor's own are
 *  part of drawing: a library entry just clicked still has the focus. */
export const inHostPopup = (node: EventTarget | null | undefined): boolean =>
  typeof Element !== 'undefined' &&
  node instanceof Element &&
  !node.closest('.ole-root, .ole-portal') &&
  node.closest('dialog, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]') !== null;

/** The key by its Latin letter, also on a Cyrillic, Greek, Arabic or Hebrew
 *  keyboard: there the place of the key says which one is meant. */
export function latinKey(e: KeyboardEvent): string {
  if (e.altKey || !/^\p{L}$/u.test(e.key) || /^\p{Script=Latin}$/u.test(e.key)) return e.key;
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1];
  return letter ? (e.shiftKey ? letter : letter.toLowerCase()) : e.key;
}

/**
 * True when a key event belongs to text entry, or to a dialog or menu of the
 * host page, rather than to the editor.
 * Checks the event target AND the focused element (a key event can be
 * retargeted, e.g. when it starts on <body> while an editor still holds
 * focus), and treats IME composition as typing — the Enter that picks a
 * Chinese candidate is not a command.
 */
export function isTypingKeyEvent(e: KeyboardEvent): boolean {
  if (e.isComposing) return true;
  const own = (node: EventTarget | null) => isTextEntry(node) || inHostPopup(node);
  return own(e.target) || (typeof document !== 'undefined' && own(document.activeElement));
}

/**
 * True when a pointer event lands inside a text editor — an input, textarea
 * or contenteditable, or anything nested in one. The canvas tools and the
 * touch long-press menu must leave such presses alone: they preventDefault
 * their pointerdown, which is what lets a press place the caret, drag out a
 * selection, or double-click a word. Without this guard a click into an
 * open annotation editor was read as "grab the annotation", the caret never
 * moved, and the first keystroke replaced the whole text.
 */
export function isInTextEntry(target: EventTarget | null | undefined): boolean {
  if (isTextEntry(target)) return true;
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}
