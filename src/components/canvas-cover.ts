/**
 * What lies over the canvas: the editor's own panels and bars, and whatever
 * the host page puts there (a top bar, a chat, help buttons). Found from the
 * page itself, so a host has nothing to declare.
 *
 * Only things painted above the canvas can matter, and those are siblings of
 * the canvas or of one of its ancestors. A wrapper that paints nothing itself
 * is looked into; a painted element is taken as a whole, plus the popups that
 * stick out of it. Hit testing would miss overlays with `pointer-events:
 * none`, which hide the bar all the same.
 *
 * Reads styles and rectangles of some dozens of elements: for the moment a
 * place is chosen or the page changes, not for every frame.
 */

import type { ScreenBox } from './contextual-toolbar-place';

const MAX_DEPTH = 8;

const zOf = (s: CSSStyleDeclaration) => (s.position === 'static' ? 0 : Number(s.zIndex) || 0);

/** Whether `el` is painted above `base`, its sibling. */
function isAbove(el: Element, style: CSSStyleDeclaration, base: Element): boolean {
  const b = getComputedStyle(base);
  const [z, zBase] = [zOf(style), zOf(b)];
  if (z !== zBase) return z > zBase;
  if ((style.position === 'static') !== (b.position === 'static')) return b.position === 'static';
  return (base.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

const isClear = (color: string) =>
  color === '' || color === 'transparent' || /[,/]\s*0\)$/.test(color);

function paints(el: Element, s: CSSStyleDeclaration): boolean {
  if (!(el instanceof HTMLElement)) return true; // an icon
  if (!isClear(s.backgroundColor) || (s.backgroundImage || 'none') !== 'none') return true;
  if ((s.backdropFilter || 'none') !== 'none') return true;
  if (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) > 0) return true;
  if (/^(IMG|CANVAS|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  return [...el.childNodes].some(
    (n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim() !== '',
  );
}

/** A painted element over the canvas. */
export interface Cover extends ScreenBox {
  el: Element;
}

export interface CoverScan {
  covers: Cover[];
  /** Something that takes clicks lies over the whole canvas: the backdrop of
   *  a dialog, or a sheet that fills the screen. It is not in `covers`. */
  modal: boolean;
}

/** `except` and tooltips are left out, and the marks that belong to the
 *  drawing and go with it. */
export function scanCanvasCover(canvas: Element, except: Element | null): CoverScan {
  const area = canvas.getBoundingClientRect();
  const covers: Cover[] = [];
  let modal = false;

  /** `within` is the box of the nearest painted ancestor. */
  const visit = (el: Element, base: Element | null, within: DOMRect | null, depth: number) => {
    if (el === except || el.classList.contains('ole-portal') || el.matches('.ole-spot, .ole-spot-line')) return;
    const s = getComputedStyle(el);
    if (s.display === 'none') return;
    if (base && !isAbove(el, s, base)) {
      // Behind the canvas itself; what it holds is ordered on its own.
      const layer = (s.zIndex || 'auto') !== 'auto' && s.position !== 'static';
      if (layer || depth >= MAX_DEPTH || paints(el, s)) return;
      for (const c of el.children) visit(c, base, null, depth + 1);
      return;
    }
    let box = within;
    const pops = !within || s.position === 'absolute' || s.position === 'fixed';
    if (pops && s.visibility !== 'hidden' && s.display !== 'contents' && paints(el, s)) {
      const r = el.getBoundingClientRect();
      const fills =
        r.left <= area.left + 1 &&
        r.right >= area.right - 1 &&
        r.top <= area.top + 1 &&
        r.bottom >= area.bottom - 1;
      if (fills && s.pointerEvents !== 'none') {
        // Also while it fades in from nothing.
        modal = true;
        return;
      }
      const onCanvas =
        r.width > 0 &&
        r.height > 0 &&
        r.left < area.right &&
        r.right > area.left &&
        r.top < area.bottom &&
        r.bottom > area.top;
      const inside =
        within !== null &&
        r.left >= within.left &&
        r.right <= within.right &&
        r.top >= within.top &&
        r.bottom <= within.bottom;
      if (!fills && !inside && s.opacity !== '0') {
        if (onCanvas) {
          covers.push({ el, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
        }
        box = r;
      }
    }
    if (s.opacity === '0' || !(el instanceof HTMLElement) || depth >= MAX_DEPTH) return;
    // Out of a painted panel only a popup can stick out, and not out of one
    // that clips: the long lists are not walked.
    if (box && /hidden|clip|auto|scroll/.test(s.overflow)) return;
    for (const c of el.children) visit(c, null, box, depth + 1);
  };

  for (let base: Element = canvas; base.parentElement; base = base.parentElement) {
    if (base === document.body) break;
    for (const sibling of base.parentElement.children) {
      if (sibling !== base) visit(sibling, base, null, 0);
    }
  }
  return { covers, modal };
}

/** A dialog's parts leave one after the other, within this. */
const DIALOG_LEAVES_MS = 400;

/**
 * The cover as the toolbar should see it. A modal dialog does not count: its
 * backdrop is over everything, and once it is gone all is as before. While one
 * is open the cover stays what it was, up to the last frame of its fade-out.
 */
export function createCoverReader(): (
  canvas: Element,
  except: Element | null,
  now: number,
) => { covers: Cover[]; leaving: boolean } {
  let covers: Cover[] = [];
  /** What came with the dialog. */
  let guests = new Set<Element>();
  let closedAt = 0;
  return (canvas, except, now) => {
    const scan = scanCanvasCover(canvas, except);
    if (scan.modal) {
      closedAt = 0;
      const known = new Set(covers.map((c) => c.el));
      for (const c of scan.covers) if (!known.has(c.el)) guests.add(c.el);
      return { covers, leaving: false };
    }
    if (scan.covers.some((c) => guests.has(c.el))) {
      closedAt ||= now;
      if (now - closedAt < DIALOG_LEAVES_MS) return { covers, leaving: true };
    }
    guests = new Set();
    closedAt = 0;
    covers = scan.covers;
    return { covers, leaving: false };
  };
}

/** Transitions that move or resize something. */
const MOVES =
  /^(transform|translate|scale|width|height|top|right|bottom|left|inset|margin|max-|min-|flex)/;

export interface CoverWatch {
  /** Follow the size of these, the elements found last. */
  track(covers: readonly Cover[]): void;
  stop(): void;
}

/**
 * Calls `onChange` when the page around the canvas changes, before that change
 * is painted. `moving` is true when an animation begins that can carry a panel
 * further. Neither the canvas nor `except` is observed, so a pan, a zoom or a
 * drag costs nothing here.
 */
export function watchCanvasCover(
  canvas: Element,
  except: Element,
  onChange: (moving: boolean) => void,
): CoverWatch {
  const ours = (n: Node | null) =>
    n !== null &&
    (canvas.contains(n) || except.contains(n) || (n as Element).classList?.contains('ole-portal'));

  const parents = new Set<Node>();
  const observe = () => {
    parents.clear();
    for (let base: Element = canvas; base.parentElement; base = base.parentElement) {
      const parent = base.parentElement;
      parents.add(parent);
      mutations.observe(parent, { childList: true, attributes: true });
      if (base === document.body) break;
      for (const sibling of parent.children) {
        if (sibling === base || ours(sibling) || /^(SCRIPT|STYLE)$/.test(sibling.tagName)) continue;
        mutations.observe(sibling, { childList: true, attributes: true, subtree: true });
      }
    }
  };
  const mutations = new MutationObserver((records) => {
    let changed = false;
    let siblings = false;
    for (const m of records) {
      if (ours(m.target)) continue;
      if (m.type === 'childList') {
        const nodes = [...m.addedNodes, ...m.removedNodes];
        if (nodes.every(ours)) continue;
        if (parents.has(m.target)) siblings = true;
      }
      changed = true;
    }
    if (siblings) {
      mutations.disconnect();
      observe();
    }
    if (changed) onChange(false);
  });
  observe();

  let tracked = new Set<Element>();
  const sizes =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => onChange(false));

  const starts = (e: Event) => {
    if (ours(e.target as Node)) return;
    if (e.type === 'transitionrun' && !MOVES.test((e as TransitionEvent).propertyName)) return;
    onChange(true);
  };
  const ends = (e: Event) => {
    if (!ours(e.target as Node)) onChange(false);
  };
  const START = ['transitionrun', 'animationstart'];
  const END = ['transitionend', 'transitioncancel', 'animationend', 'animationcancel'];
  for (const n of START) document.addEventListener(n, starts, true);
  for (const n of END) document.addEventListener(n, ends, true);

  return {
    track(covers) {
      const next = new Set(covers.map((c) => c.el));
      for (const el of tracked) if (!next.has(el)) sizes?.unobserve(el);
      for (const el of next) if (!tracked.has(el)) sizes?.observe(el);
      tracked = next;
    },
    stop() {
      mutations.disconnect();
      sizes?.disconnect();
      for (const n of START) document.removeEventListener(n, starts, true);
      for (const n of END) document.removeEventListener(n, ends, true);
    },
  };
}
