/**
 * A straight line (divider, leader). Shift keeps it to 45° steps. Arrowheads
 * are off by default and toggled in the property panel.
 *
 * Points are stored relative to `at` (the drag's start), so moving the line is
 * a plain `at` patch, same as every other annotation.
 */

import { draftLineEnd, MIN_LINE_LEN } from '../../lib/annotation-geom';
import { shapeTool } from './shape-tool';

export const LineTool = shapeTool('line', (draft) => {
  const end = draftLineEnd(draft);
  const dx = end[0] - draft.start[0];
  const dy = end[1] - draft.start[1];
  if (Math.hypot(dx, dy) < MIN_LINE_LEN) return null;
  return { type: 'line', at: draft.start, points: [[0, 0], [dx, dy]] };
});
