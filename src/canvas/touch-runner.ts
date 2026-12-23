/**
 * Who runs a finger's gesture while Select or Pan is in hand (see
 * `touch-grab`): Select moves what is selected and, being in hand, draws its
 * box from empty canvas; Pan does the rest.
 */

import { isEmptyCanvas, touchGrab } from './touch-grab';
import { PanTool } from './tools/PanTool';
import { SelectTool } from './tools/SelectTool';
import type { Tool, ToolContext } from './tools/types';

/** Null on a grip, which runs its own gesture. */
export function touchRunner(
  toolId: 'select' | 'pan',
  target: EventTarget | null,
  client: readonly [number, number],
  view: ToolContext['viewport'],
): Tool | null {
  if (
    target instanceof Element &&
    target.closest('[class*="-handle"]') &&
    !target.closest('.ole-junction-wire-handle')
  ) {
    return null;
  }
  if (touchGrab(target, client, view)) return SelectTool;
  return toolId === 'select' && isEmptyCanvas(target) ? SelectTool : PanTool;
}
