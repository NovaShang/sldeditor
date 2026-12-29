/** Shows and hides the grid, and its keys: G to see it, Shift+G to snap. */

import { useEffect } from 'react';
import { useGrid } from '../../canvas/grid';
import { isTypingKeyEvent, latinKey } from '../../lib/text-entry';

export function useGridState(): void {
  const shown = useGrid((s) => s.shown);
  useEffect(() => {
    document.querySelector('.ole-canvas-root')?.classList.toggle('hide-grid', !shown);
  }, [shown]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (latinKey(e).toLowerCase() !== 'g') return;
      if (isTypingKeyEvent(e)) return;
      e.preventDefault();
      useGrid.getState().toggle(e.shiftKey ? 'snap' : 'shown');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
