/**
 * Text typed on the canvas stays in sight, and it is the view that moves.
 *
 * To show a caret the browser scrolls whatever clips it, also a box that is not
 * meant to scroll: the whole editor slid sideways under a long text, bars and
 * all, and stayed there. Such a scroll is taken back before it is painted and
 * the drawing moves by as much instead. Texts inside the drawing the browser
 * does not follow at all, nor out from under every on-screen keyboard: there
 * the view follows the caret from here.
 */

import { useEffect, type RefObject } from 'react';
import { visibleArea } from './fit-to-content';
import { openTextEditNode } from './text-edit';
import { getViewportApi } from './viewport-bus';

/** Kept between the caret and the edge of what is visible. */
const AIR_PX = 12;

function moveView(dx: number, dy: number): void {
  const api = getViewportApi();
  if (!api || (!dx && !dy)) return;
  const { tx, ty } = api.getViewport();
  api.setViewport({ tx: tx + dx, ty: ty + dy });
}

interface Line {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Where the caret stands on screen; a browser does not say for a field. */
function caretBox(node: HTMLElement): Line {
  const box = node.getBoundingClientRect();
  if (node instanceof HTMLInputElement) {
    const style = getComputedStyle(node);
    const brush = document.createElement('canvas').getContext?.('2d');
    if (!brush || style.direction === 'rtl' || !node.offsetWidth) return box;
    brush.font = style.font;
    const text = node.value.slice(0, node.selectionEnd ?? undefined);
    const along = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft) + brush.measureText(text).width - node.scrollLeft;
    const x = Math.min(box.right, box.left + (along * box.width) / node.offsetWidth);
    return { left: x, right: x, top: box.top, bottom: box.bottom };
  }
  const sel = node.ownerDocument.getSelection();
  if (!sel?.rangeCount || !node.contains(sel.focusNode)) return box;
  const caret = sel.getRangeAt(0).cloneRange();
  caret.collapse(false);
  // None on an empty line.
  const at = caret.getClientRects?.()[0];
  return at && at.height > 0 ? at : box;
}

/** How far `lo…hi` moves to stand between `min` and `max`. What is longer
 *  shows its beginning. */
export function intoBand(lo: number, hi: number, min: number, max: number): number {
  if (hi > max - AIR_PX) return Math.max(max - AIR_PX - hi, min + AIR_PX - lo);
  return lo < min + AIR_PX ? min + AIR_PX - lo : 0;
}

function follow(shell: HTMLElement): void {
  const node = openTextEditNode();
  const canvas = shell.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  if (!canvas || !node || node !== document.activeElement) return;
  const free = visibleArea(canvas);
  let [top, bottom] = [canvas.top + free.y0, canvas.top + free.y1];
  const vv = window.visualViewport;
  if (vv && vv.scale <= 1.01) {
    // What the on-screen keyboard leaves. Safari also moves it down the page.
    bottom = Math.min(bottom, vv.offsetTop + vv.height);
    if (vv.height < window.innerHeight - 40) top = Math.min(Math.max(canvas.top, vv.offsetTop), bottom);
  }
  const at = caretBox(node);
  moveView(
    intoBand(at.left, at.right, canvas.left + free.x0, canvas.left + free.x1),
    intoBand(at.top, at.bottom, top, bottom),
  );
}

/** `ref`: the box around the whole editor, the canvas included. */
export function useCaretInView(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const shell = ref.current;
    if (!shell) return;
    // Scroll events do not bubble; the capture phase hears them all.
    const onScroll = (e: Event) => {
      const box = e.target;
      if (!(box instanceof HTMLElement)) return;
      if (box !== shell && !box.classList.contains('ole-canvas-root')) return;
      const [x, y] = [box.scrollLeft, box.scrollTop];
      if (!x && !y) return;
      box.scrollLeft = 0;
      box.scrollTop = 0;
      if (openTextEditNode()) moveView(-x, -y);
    };
    let raf = 0;
    // Once the browser has moved what it wants to, and before it is painted.
    const soon = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => follow(shell));
    };
    // Typed, or moved with the keys. A press puts the caret where one sees it.
    const onKey = (e: Event) => {
      if (e.target === openTextEditNode()) soon();
    };
    const vv = window.visualViewport;
    shell.addEventListener('scroll', onScroll, true);
    shell.addEventListener('input', onKey, true);
    shell.addEventListener('keydown', onKey, true);
    vv?.addEventListener('resize', soon);
    return () => {
      cancelAnimationFrame(raf);
      shell.removeEventListener('scroll', onScroll, true);
      shell.removeEventListener('input', onKey, true);
      shell.removeEventListener('keydown', onKey, true);
      vv?.removeEventListener('resize', soon);
    };
  }, [ref]);
}
