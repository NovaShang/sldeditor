/**
 * Chrome turns the end of a quick finger drag into a fling, even where the
 * page scrolls nothing, and for about a second takes the next tap for one
 * that stops it: no click. A flick across the drawing (or of a sheet) then a
 * tap on a button did nothing. A drag whose moves are ours alone is no fling.
 * The listener cannot be React's, which are passive.
 */
export function noFling(el: HTMLElement): () => void {
  let ours = false;
  const start = (e: TouchEvent) => {
    ours = isOurs(e.target as Element, el);
  };
  const move = (e: TouchEvent) => {
    if (ours && e.cancelable) e.preventDefault();
  };
  el.addEventListener('touchstart', start, { passive: true });
  el.addEventListener('touchmove', move, { passive: false });
  return () => {
    el.removeEventListener('touchstart', start);
    el.removeEventListener('touchmove', move);
  };
}

/** Text being edited keeps the browser's own selection and scrolling, and a
 *  host that lets the page scroll over the canvas (`touch-action`) keeps that. */
function isOurs(target: Element, el: HTMLElement): boolean {
  if (target.closest('input, textarea, [contenteditable="true"]')) return false;
  for (let at: Element | null = target; at; at = at === el ? null : at.parentElement) {
    if (getComputedStyle(at).getPropertyValue('touch-action') === 'none') return true;
  }
  return false;
}
