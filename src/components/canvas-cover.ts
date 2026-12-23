/**
 * What lies over the canvas: the editor's own panels and bars, and whatever
 * the host page puts there (a top bar, a chat, help buttons). Found from the
 * page itself, so a host has nothing to declare.
 *
 * Only things painted above the canvas can matter, and those are siblings of
 * the canvas or of one of its ancestors. A wrapper that paints nothing itself
 * is looked into; a painted element is taken as a whole. Hit testing would
 * miss overlays with `pointer-events: none`, which hide the bar all the same.
 *
 * Reads styles and rectangles of a few dozen elements: for the moment a place
 * is chosen, not for every frame.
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

const isClear = (color: string) => color === '' || color === 'transparent' || /[,/]\s*0\)$/.test(color);

function paints(el: Element, s: CSSStyleDeclaration): boolean {
  if (!(el instanceof HTMLElement)) return true; // an icon
  if (!isClear(s.backgroundColor) || (s.backgroundImage || 'none') !== 'none') return true;
  if ((s.backdropFilter || 'none') !== 'none') return true;
  if (s.borderTopStyle !== 'none' && parseFloat(s.borderTopWidth) > 0) return true;
  if (/^(IMG|CANVAS|VIDEO|IFRAME|INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  return [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim() !== '');
}

/** Screen boxes over `canvas`, clipped to nothing. `except` and tooltips are
 *  left out. */
export function boxesOverCanvas(canvas: Element, except: Element | null): ScreenBox[] {
  const area = canvas.getBoundingClientRect();
  const out: ScreenBox[] = [];

  const visit = (el: Element, base: Element | null, depth: number) => {
    if (el === except || el.classList.contains('ole-portal')) return;
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.opacity === '0') return;
    if (base && !isAbove(el, s, base)) return;
    if (s.visibility !== 'hidden' && s.display !== 'contents' && paints(el, s)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (r.left >= area.right || r.right <= area.left) return;
      if (r.top >= area.bottom || r.bottom <= area.top) return;
      out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      return;
    }
    if (depth < MAX_DEPTH) for (const c of el.children) visit(c, null, depth + 1);
  };

  for (let base: Element = canvas; base.parentElement; base = base.parentElement) {
    if (base === document.body) break;
    for (const sibling of base.parentElement.children) {
      if (sibling !== base) visit(sibling, base, 0);
    }
  }
  return out;
}
