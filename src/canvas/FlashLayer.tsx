/** What was just looked up lights up once (see `reveal`). */

import { useEffect, useSyncExternalStore } from 'react';
import { targetBox } from '../health/present';
import { useEditorStore } from '../store';
import { flash, getFlash, subscribeFlash } from './reveal';

const FLASH_MS = 1000;
const PAD = 5;

export function FlashLayer() {
  const lit = useSyncExternalStore(subscribeFlash, getFlash, getFlash);
  const internal = useEditorStore((s) => s.internal);
  useEffect(() => {
    if (!lit) return;
    const timer = window.setTimeout(() => flash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [lit]);
  if (!lit) return null;
  return (
    <g className="ole-flash-layer" pointerEvents="none">
      {lit.ids.map((id) => {
        const b = targetBox(internal, id);
        return (
          b && (
            <rect
              key={`${lit.key}|${id}`}
              className="ole-flash"
              data-follows={id}
              x={b.minX - PAD}
              y={b.minY - PAD}
              width={b.maxX - b.minX + 2 * PAD}
              height={b.maxY - b.minY + 2 * PAD}
              rx={4}
            />
          )
        );
      })}
    </g>
  );
}
