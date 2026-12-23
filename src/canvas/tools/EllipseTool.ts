/** Ellipse inside the swept box; Shift makes a circle. */

import { shapeTool, sweptBox } from './shape-tool';

export const EllipseTool = shapeTool('ellipse', (draft) => {
  const box = sweptBox(draft);
  return box && { type: 'ellipse', ...box };
});
