/** What can be done where there is no room, each in one press. */

import { useEffect, useRef } from 'react';
import type { RoomAct } from '../../store/table-view';

/** `lead`: the first is what goes on from here. */
export function RoomWays({ acts, lead = false }: { acts: readonly RoomAct[]; lead?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const some = acts.length > 0;
  // In a long list the answer may be below what one sees.
  useEffect(() => {
    if (!some) return;
    ref.current?.scrollIntoView?.({ block: 'nearest' });
    // The button that was pressed leads nowhere now.
    if (lead) ref.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [some, lead]);
  if (!some) return null;
  return (
    <span ref={ref} className="ole-room">
      {acts.map((a, i) => (
        <button key={a.label} type="button" className={lead && i === 0 ? 'ole-b p' : 'ole-b'} onClick={a.take}>
          {a.label}
        </button>
      ))}
    </span>
  );
}
