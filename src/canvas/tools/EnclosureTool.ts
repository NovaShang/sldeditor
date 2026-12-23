/** A frame around a panel, cabinet or junction box: drawn like a rectangle,
 *  dashed, and named in the property panel. */

import { shapeTool, sweptBox } from './shape-tool';

export const EnclosureTool = shapeTool('enclosure', (draft) => {
  const box = sweptBox(draft);
  return box && { type: 'enclosure', ...box };
});
