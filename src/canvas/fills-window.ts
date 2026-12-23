/** An editor smaller than this share of the window is one part of a longer
 *  page: printing and the browser's zoom belong to that page. */
const FILLS_WINDOW = 0.6;

export function fillsWindow(
  el: Element | null | undefined = typeof document === 'undefined' ? null : document.querySelector('.ole-canvas-root'),
): boolean {
  const r = el?.getBoundingClientRect();
  return !!r && r.width * r.height >= FILLS_WINDOW * window.innerWidth * window.innerHeight;
}
