import { useEditorStore, type ArrangeOp } from '../store';
import { GRID_SIZE, isSnapEnabled } from './grid';

/** Align or distribute what is selected; positions stay on the grid while it
 *  is on. */
export function arrangeSelection(op: ArrangeOp): void {
  useEditorStore.getState().arrangeSelection(op, isSnapEnabled() ? GRID_SIZE : 0);
}
