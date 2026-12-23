import { useEditorStore } from '../store';
import { GRID_SIZE, isSnapEnabled } from './grid';
import { drawingPoint } from './pointer';

/** Paste at a point on screen, else at the pointer, else in the middle of the
 *  view: always where the user looks. */
export function pasteHere(client?: readonly [number, number]): void {
  const at = drawingPoint(client);
  useEditorStore.getState().pasteClipboard(at ? { at, grid: isSnapEnabled() ? GRID_SIZE : 0 } : undefined);
}
