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

let endedBy: Event | null = null;

/** `finishTextEdit` for a press elsewhere: the tool that gets the same press
 *  can tell (`endedAnEdit`) that it was spent on ending the text. */
export function finishTextEditBy(press: Event): void {
  if (finishTextEdit()) endedBy = press;
}

export const endedAnEdit = (press: Event): boolean => press === endedBy;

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

// ---- Fields outside the canvas -------------------------------------------------

const leaving = new Set<() => void>();

/** Register a text field's "save what is typed so far"; returns the undo. */
export function onLeavingPage(save: () => void): () => void {
  leaving.add(save);
  return () => {
    leaving.delete(save);
  };
}

/** The page is closing or going to the background: text still in a panel field
 *  goes into the drawing. The field keeps its focus and its text. */
export function saveFieldsBeforeLeaving(): void {
  for (const save of leaving) save();
}

// ---- Keys typed on after Enter has ended a name ---------------------------------

/** How long after Enter a key may still belong to the name. */
const TAIL_MS = 500;
/** Keys closer together than this are typing, not commands. */
const RUN_GAP_MS = 200;
/** However fast somebody types, shortcuts are back after this. */
const RUN_MAX_MS = 1500;

let tail: { since: number; run: number | null; held: { act: () => void; timer: number } | null } | null =
  null;

/** Enter has ended a name. Esc and Ctrl/Cmd+Enter are deliberate endings:
 *  nobody types on after those, so they do not come here. */
export function markTypingEnded(): void {
  if (tail?.held) clearTimeout(tail.held.timer);
  tail = { since: Date.now(), run: null, held: null };
}

/**
 * Somebody may press Enter and type on; those letters must not mirror, delete
 * or switch tools. One letter alone is a command though, so the first is held
 * for a moment: when another follows at once both were typing and are dropped,
 * otherwise it acts. True when the key has been dealt with here.
 */
export function takeTypingTail(e: KeyboardEvent, act: () => void): boolean {
  if (!tail) return false;
  const now = Date.now();
  const erases = e.key === 'Backspace' || e.key === 'Delete';
  if (e.ctrlKey || e.metaKey || e.altKey || (e.key.length !== 1 && !erases)) {
    releaseHeldKey();
    return false;
  }
  if (tail.held || tail.run !== null) {
    if (tail.held) clearTimeout(tail.held.timer);
    const typing = tail.held || (now - tail.run! < RUN_GAP_MS && now - tail.since < RUN_MAX_MS);
    if (typing) {
      tail = { since: tail.since, run: now, held: null };
      return true;
    }
    tail = null;
    return false;
  }
  if (now - tail.since >= TAIL_MS) {
    tail = null;
    return false;
  }
  if (!erases) tail.held = { act, timer: window.setTimeout(releaseHeldKey, RUN_GAP_MS) };
  return true;
}

/** Let a held key act now: the pointer is about to use the tool it picks. */
export function releaseHeldKey(): void {
  const held = tail?.held;
  tail = null;
  if (!held) return;
  clearTimeout(held.timer);
  held.act();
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
