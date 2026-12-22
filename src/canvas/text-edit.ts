/**
 * The one in-canvas text editor that is open (text note, table cell, element
 * name), and the rule all three share: what was typed is kept, however the
 * edit ends. A press anywhere else, a tool, Esc, a closing page or the editor
 * going away all save; only the ✕ button next to it discards. Undo brings the
 * old text back in one step.
 */

import { useEffect, useRef } from 'react';
import { useEditorStore } from '../store';

/** What Esc does to typed text. `false` would make it discard, everywhere. */
export const ESC_KEEPS_TEXT = true;

interface OpenTextEdit {
  node(): HTMLElement | null;
  finish(): void;
  cancel(): void;
}

let open: OpenTextEdit | null = null;

/** The open editor's focusable node, if one is open. */
export function openTextEditNode(): HTMLElement | null {
  return open?.node() ?? null;
}

/** Save and close the open editor. False when none is open. */
export function finishTextEdit(): boolean {
  if (!open) return false;
  open.finish();
  return true;
}

/** Close the open editor without saving. */
export function cancelTextEdit(): void {
  open?.cancel();
}

/**
 * Plumbing of one editor. `save` gets the typed text and writes it to the
 * document; `close` leaves the edit mode. `target` returns the object being
 * edited, so a late save never lands in a drawing that has replaced this one.
 */
export function useTextEdit(opts: {
  target: () => unknown;
  save: (text: string) => void;
  close: () => void;
}) {
  const node = useRef<HTMLElement | null>(null);
  // Mirrored on every input, not read from the DOM: React has already
  // detached the node when an unmount cleanup runs. Null until something is
  // typed, so opening and closing alone never rewrites a text.
  const typed = useRef<string | null>(null);
  const settled = useRef(false);
  const cancelled = useRef(false);
  const latest = useRef(opts);
  latest.current = opts;
  const editing = useRef<unknown>(undefined);
  editing.current = opts.target();

  const save = () => {
    if (settled.current) return;
    const text = typed.current;
    if (text === null) return;
    settled.current = true;
    const { past, future } = useEditorStore.getState();
    const replaced = past.length === 0 && future.length === 0;
    if (replaced && latest.current.target() !== editing.current) return;
    latest.current.save(text);
  };
  const finish = () => {
    save();
    settled.current = true;
    latest.current.close();
  };
  const cancel = () => {
    cancelled.current = true;
    settled.current = true;
    latest.current.close();
  };
  const api = useRef({ save, finish, cancel });
  api.current = { save, finish, cancel };

  useEffect(() => {
    const me: OpenTextEdit = {
      node: () => node.current,
      finish: () => api.current.finish(),
      cancel: () => api.current.cancel(),
    };
    open = me;
    // StrictMode mounts twice; the second mount is the same live edit.
    settled.current = false;
    return () => {
      if (open === me) open = null;
      api.current.save();
    };
  }, []);

  return {
    node,
    finish,
    cancel,
    /** The edit was discarded (the ✕ button). */
    cancelled: () => cancelled.current,
    onEscape: () => (ESC_KEEPS_TEXT ? finish() : cancel()),
    typed: (text: string) => {
      typed.current = text;
    },
  };
}

/** A key the IME is still using: the Enter that picks a candidate, the Esc
 *  that closes its window. Safari reports the first with `isComposing` already
 *  false, and only the old keyCode tells. */
export function isImeKey(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229;
}

// ---- Keys typed on after the edit has ended ---------------------------------

const TAIL_MS = 500;
let tailUntil = 0;

/** An edit was ended from the keyboard. */
export function markTypingEnded(): void {
  tailUntil = Date.now() + TAIL_MS;
}

/**
 * True for a key that still belongs to the typing: someone who pressed Enter
 * and typed on would otherwise mirror, delete or switch tools. Lasts until the
 * first pause of half a second.
 */
export function isTypingTail(): boolean {
  if (Date.now() >= tailUntil) return false;
  markTypingEnded();
  return true;
}

/**
 * The text of a contentEditable, one line per line on screen. Not `innerText`:
 * the empty `<div><br></div>` that Enter leaves for a blank line counts twice
 * there, so every blank line typed came out as two.
 */
export function editableText(root: Node): string {
  let out = '';
  let started = false;
  let lineBreak = false;
  const emit = (s: string) => {
    if (lineBreak) out += '\n';
    lineBreak = false;
    started = true;
    out += s;
  };
  const walk = (parent: Node) => {
    parent.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        if (n.nodeValue) emit(n.nodeValue);
      } else if (n.nodeName === 'BR') {
        // The last one in its block only holds the line open.
        emit(n.nextSibling ? '\n' : '');
      } else if (/^(DIV|P|LI|UL|OL|H[1-6]|PRE|TR|TABLE|BLOCKQUOTE)$/.test(n.nodeName)) {
        lineBreak = started;
        walk(n);
        lineBreak = started;
      } else {
        walk(n);
      }
    });
  };
  walk(root);
  return out.replace(/\u00a0/g, ' ');
}
