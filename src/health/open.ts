/** The checks from outside: how many problems there are, and the way to them. */

import { usePanels } from '../hooks/use-panels';
import { useEditorStore } from '../store';
import { useOpenList } from './problems';
import { useUnsureOpen } from './unsure';

/** As many as the checks button says: the problems, and what could not be
 *  read, on all sheets. None in a drawing that is only looked at, which has no
 *  such button. */
export function useOpenProblems(): number {
  const n = useOpenList().length + useUnsureOpen();
  return useEditorStore((s) => s.readOnly) ? 0 : n;
}

export function openChecks(): void {
  usePanels.getState().setHealthOpen(true);
}

export function closeChecks(): void {
  if (usePanels.getState().healthOpen) usePanels.getState().setHealthOpen(false);
}
