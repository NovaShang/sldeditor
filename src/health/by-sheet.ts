/** On which sheet the open problems are. */

import { useMemo } from 'react';
import { sheetIndexAt } from '../model/sheet';
import { useEditorStore } from '../store';
import { centerPoint } from './present';
import { useOpenList } from './problems';
import { useUnsureBySheet } from './unsure';

/** How many of them each sheet has, by its index, with what could not be read.
 *  Those of what lies on no sheet are in none, and only in the number of the
 *  checks button. */
export function useProblemsBySheet(): ReadonlyMap<number, number> {
  const problems = useOpenList();
  const internal = useEditorStore((s) => s.internal);
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const unsure = useUnsureBySheet();
  return useMemo(() => {
    const on = new Map<number, number>();
    if (!sheets?.length) return on;
    unsure.forEach((n, i) => n > 0 && on.set(i, n));
    for (const p of problems) {
      const at = (p.sort === 'issue' && p.issue.wire?.at) || (p.ids[0] ? centerPoint(internal, p.ids[0]) : null);
      const i = at ? sheetIndexAt(sheets, at) : -1;
      if (i >= 0) on.set(i, (on.get(i) ?? 0) + 1);
    }
    return on;
  }, [problems, internal, sheets, unsure]);
}
