/**
 * Renders the in-progress marquee selection rect. Subscribes directly to
 * `marquee-bus` to avoid going through React state for every pointermove.
 *
 * Also draws the armed-marquee anchor: on touch, a long-press on empty canvas
 * arms a box select (PanTool), and a ring under the finger says so before the
 * drag starts.
 */

import { useEffect, useState } from 'react';
import {
  getMarquee,
  getMarqueeAnchor,
  subscribeMarquee,
  subscribeMarqueeAnchor,
  type MarqueeRect,
} from './marquee-bus';

export function MarqueeOverlay() {
  const [rect, setRect] = useState<MarqueeRect | null>(getMarquee());
  const [anchor, setAnchor] = useState<[number, number] | null>(getMarqueeAnchor());
  useEffect(() => subscribeMarquee(setRect), []);
  useEffect(() => subscribeMarqueeAnchor(setAnchor), []);

  const showRect = rect && !(rect.w === 0 && rect.h === 0);
  if (!showRect && !anchor) return null;
  return (
    <>
      {anchor && (
        <circle
          className="ole-marquee-anchor"
          cx={anchor[0]}
          cy={anchor[1]}
          r={18}
          pointerEvents="none"
        />
      )}
      {showRect && (
        <rect
          className="ole-marquee"
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          pointerEvents="none"
        />
      )}
    </>
  );
}
