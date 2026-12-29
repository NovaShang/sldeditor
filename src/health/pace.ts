/**
 * When a hint is worth showing.
 *
 * A device that has just been put down has no wires yet, and half a feeder has
 * no load. That is not a mistake but a drawing in the making, so whatever only
 * says "not finished" waits until the user stops for a while. A hint that has
 * been shown stays for as long as it is true.
 *
 * Shown at once:
 *  - what looks right and is not (an end lying on a pin without being joined,
 *    a wire through a symbol, AC on DC): the user has just done it;
 *  - everything a document has when it is opened;
 *  - everything, once the user asks: opens the checks, or an export menu.
 */

import { useEffect, useMemo, useRef } from 'react';
import { create } from 'zustand';
import { isPressed } from '../canvas/gesture';
import { usePanels } from '../hooks/use-panels';
import { useEditorStore } from '../store';
import type { HealthCode, HealthIssue, HealthReport } from './check';
import { healthFor, useHealth } from './use-health';

/** Hands off the drawing for this long: the user has stopped. */
export const HEALTH_PAUSE_MS = 10_000;

const UNFINISHED: ReadonlySet<HealthCode> = new Set<HealthCode>([
  'unwired',
  'dangling-wire',
  'open-side',
  'feeder-end',
  'unsupplied',
  'supply-disconnected',
  'no-origin',
  'contact-without-operator',
  'operator-without-contacts',
]);

/** Only unfinished: nothing on the drawing pretends otherwise. A pin that lies
 *  on a busbar or on another pin without being joined to it looks connected. */
const canWait = (i: HealthIssue) => UNFINISHED.has(i.code) && !i.data?.touching;

/** Unfinished things that may be shown, by issue id. */
const useShown = create<{ ids: ReadonlySet<string> }>(() => ({ ids: new Set() }));

/** Show all there is now. */
export function showHealthNow(): void {
  const { diagram, internal } = useEditorStore.getState();
  const ids = healthFor(diagram, internal).issues.map((i) => i.id);
  const { ids: old } = useShown.getState();
  if (ids.length !== old.size || ids.some((id) => !old.has(id))) useShown.setState({ ids: new Set(ids) });
}

/** The report as the drawing and the badge should show it. */
export function useTimelyHealth(): HealthReport {
  const report = useHealth();
  const shown = useShown((s) => s.ids);
  const open = usePanels((s) => s.healthOpen && s.checksPage === 'problems');
  return useMemo(() => {
    if (open || report.issues.every((i) => !canWait(i) || shown.has(i.id))) return report;
    return { ...report, issues: report.issues.filter((i) => !canWait(i) || shown.has(i.id)) };
  }, [report, shown, open]);
}

/** Runs the clock; mounted once, with the canvas. */
export function useHealthPace(): void {
  const diagram = useEditorStore((s) => s.diagram);
  // Loading a document starts a new history.
  const opened = useEditorStore((s) => s.past.length === 0 && s.future.length === 0);
  const drawing = useEditorStore(
    (s) => (s.activeTool !== 'select' && s.activeTool !== 'pan' && !(s.activeTool === 'place' && !s.placeKind)) || !!s.editingElement || !!s.editingAnnotation,
  );
  const open = usePanels((s) => s.healthOpen && s.checksPage === 'problems');
  const known = useRef<object | null>(null);

  // Put right, it starts anew: the next device of that name is a new one.
  useEffect(() => {
    const { ids } = useShown.getState();
    if (!ids.size) return;
    const { internal } = useEditorStore.getState();
    const still = new Set(healthFor(diagram, internal).issues.map((i) => i.id));
    if ([...ids].some((id) => !still.has(id))) useShown.setState({ ids: new Set([...ids].filter((id) => still.has(id))) });
  }, [diagram]);

  useEffect(() => {
    if (open || (opened && known.current !== diagram)) {
      known.current = diagram;
      showHealthNow();
      return;
    }
    // A tool in the hand: still drawing, however long the pause.
    if (drawing) return;
    let timer = 0;
    const wait = () => {
      timer = window.setTimeout(() => (isPressed() ? wait() : showHealthNow()), HEALTH_PAUSE_MS);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [diagram, opened, drawing, open]);
}
