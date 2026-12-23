/** Rectangle: drag; Shift makes a square. Solid, as drawn by hand: a dashed
 *  frame is the enclosure's (`EnclosureTool`). Existing rectangles carry their
 *  own line style and keep it. */

import { shapeTool, sweptBox } from './shape-tool';

export const RectTool = shapeTool('rect', (draft) => {
  const box = sweptBox(draft);
  return box && { type: 'rect', ...box, stroke: 'solid' };
});
