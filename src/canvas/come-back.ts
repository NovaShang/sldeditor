/** Undoing what was put on another sheet: the view goes back to where it was
 *  asked for, or it would stay where that sheet has just gone. */

import type { DiagramFile } from '../model';
import { sheetIndexAt, sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { visibleArea } from './fit-to-content';
import type { Viewport } from './useViewport';
import { getViewportApi } from './viewport-bus';

type Rect = ReturnType<typeof sheetRect>;

let off: (() => void) | null = null;

/** `from`: the view on `before`, as it was asked for at `near`; `id`: what has
 *  been added since. */
export function comeBackOnUndo(before: DiagramFile, from: Viewport | undefined, near: string, id: string): void {
  off?.();
  off = null;
  const { diagram, internal } = useEditorStore.getState();
  const sheetOf = (x: string) => {
    const at = internal.layout.get(x)?.at ?? internal.buses.get(x)?.geometry.at;
    return at ? sheetIndexAt(diagram.sheets, at) : -1;
  };
  const [here, there] = [sheetOf(near), sheetOf(id)];
  if (!from || there < 0 || there === here) return;
  const [home, away] = [here < 0 ? null : sheetRect(diagram.sheets![here]), sheetRect(diagram.sheets![there])];
  off = useEditorStore.subscribe((s) => {
    if (s.diagram !== before) return;
    off?.();
    off = null;
    if (isThere(home, away)) getViewportApi()?.setViewport(from);
  });
}

/** Still at that sheet, and not gone back or on by hand. */
function isThere(home: Rect | null, away: Rect): boolean {
  const api = getViewportApi();
  const box = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  if (!api || !box) return false;
  const a = visibleArea(box);
  const [x0, y0] = api.screenToSvg(box.left + a.x0, box.top + a.y0);
  const [x1, y1] = api.screenToSvg(box.left + a.x1, box.top + a.y1);
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  if (home && x >= home.x && x <= home.x + home.w && y >= home.y && y <= home.y + home.h) return false;
  return x0 < away.x + away.w && x1 > away.x && y0 < away.y + away.h && y1 > away.y;
}
