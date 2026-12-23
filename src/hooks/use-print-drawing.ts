import { useEffect, type RefObject } from 'react';
import { fillsWindow } from '../canvas/fills-window';
import { buildPrintPages, mountPrintPages } from '../lib/print-drawing';
import { hasDiagramContent, useEditorStore } from '../store';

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
      // Part of a longer page: that page is what the reader wants on paper.
      if (!fillsWindow(root.current)) return;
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
