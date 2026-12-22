import { useEffect, type RefObject } from 'react';
import { buildPrintPages, mountPrintPages } from '../lib/print-drawing';
import { hasDiagramContent, useEditorStore } from '../store';

/** An editor smaller than this share of the window is one part of a longer
 *  page, and printing that page is what the reader asked for. */
const FILLS_WINDOW = 0.6;

/** Print the drawing instead of the page while the editor fills the window. */
export function usePrintDrawing(root: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let unmount: (() => void) | null = null;
    const clear = () => {
      unmount?.();
      unmount = null;
    };
    const onBefore = () => {
      clear();
      const r = root.current?.getBoundingClientRect();
      if (!r || r.width * r.height < FILLS_WINDOW * window.innerWidth * window.innerHeight) return;
      const { diagram, internal } = useEditorStore.getState();
      if (!hasDiagramContent(diagram)) return;
      unmount = mountPrintPages(buildPrintPages(diagram, internal));
    };
    window.addEventListener('beforeprint', onBefore);
    window.addEventListener('afterprint', clear);
    return () => {
      window.removeEventListener('beforeprint', onBefore);
      window.removeEventListener('afterprint', clear);
      clear();
    };
  }, [root, enabled]);
}
