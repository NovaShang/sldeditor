/**
 * The checks panel: every health issue in one list, the load totals, and the
 * "this is intentional" escape hatch. Opened from the view toolbar (badge =
 * open problems) or by clicking a marker on the canvas.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Stethoscope, X } from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { UpwardPopover } from './ui/upward-popover';
import { useEditorStore } from '../store';
import { usePanels } from '../hooks/use-panels';
import { useHostActions } from '../hooks/use-host-actions';
import { useT, type LocaleKey } from '../i18n';
import { cn } from '../lib/utils';
import { useTimelyHealth } from '../health/pace';
import { openProblems, useHealth } from '../health/use-health';
import { centerPoint, formatLoad, issueText, targetName } from '../health/present';
import { centerSoon, flash } from '../canvas/reveal';
import type { HealthIssue, LoadSummary } from '../health';
import type { InternalModel } from '../compiler/internal-model';

export function HealthMenuBtn() {
  const open = usePanels((s) => s.healthOpen);
  const setOpen = usePanels((s) => s.setHealthOpen);
  const count = openProblems(useTimelyHealth()).length;
  const anchorRef = useRef<HTMLDivElement>(null);
  return (
    <div ref={anchorRef} className="relative">
      <HealthMenuPopover anchorRef={anchorRef} open={open} setOpen={setOpen} count={count} />
    </div>
  );
}

/** Width of the checks panel (w-80) plus the gap kept from the properties. */
const PANEL_W = 320;
const GAP = 8;
/** Less than this above the checks is too little for the properties. */
const MIN_PROPS_H = 200;

function HealthMenuPopover({
  anchorRef,
  open,
  setOpen,
  count,
}: {
  anchorRef: React.RefObject<HTMLDivElement | null>;
  open: boolean;
  setOpen: (v: boolean) => void;
  count: number;
}) {
  const t = useT();
  // The panel stays open while the user edits, at the foot of the end column:
  // the properties of what is selected stand above it and end where it begins
  // (`healthHeight`, read by `RightPanel`). Where the window is too low for
  // both it slides clear of them (to the left; to the right under `dir=rtl`),
  // and where there is no room for that either it stays put.
  const selection = useEditorStore((s) => s.selection);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  // A circuit diagram adds up no loads, so its hint must not promise to.
  const circuit = useEditorStore((s) => s.internal.diagramType === 'circuit');
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    if (!open) return;
    const el = anchorRef.current;
    const own = el?.querySelector<HTMLElement>('.ole-health-panel');
    const setHeight = usePanels.getState().setHealthHeight;
    const measure = () => {
      const anchor = el?.getBoundingClientRect();
      const props = document.querySelector('.ole-right-panel')?.getBoundingClientRect();
      const canvas = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
      if (!el || !own || !anchor || !props || props.width === 0) {
        setHeight(own && canvas ? canvas.bottom - own.getBoundingClientRect().top : 0);
        return setShift(0);
      }
      const box = own.getBoundingClientRect();
      if (canvas && box.top - GAP - props.top >= MIN_PROPS_H) {
        setHeight(canvas.bottom - box.top);
        return setShift(0);
      }
      setHeight(0);
      // Under `dir=rtl` the toolbar and the properties panel sit on the left
      // edge and the panel slides right, away from them.
      if (getComputedStyle(el).direction === 'rtl') {
        const need = props.right + GAP - anchor.left;
        const room = window.innerWidth - (props.right + GAP) - PANEL_W > GAP;
        return setShift(need > 0 && room ? need : 0);
      }
      const need = anchor.right - (props.left - GAP);
      setShift(need > 0 && props.left - GAP - PANEL_W > GAP ? need : 0);
    };
    measure();
    const sizes = typeof ResizeObserver === 'undefined' || !own ? null : new ResizeObserver(measure);
    if (own) sizes?.observe(own);
    window.addEventListener('resize', measure);
    return () => {
      sizes?.disconnect();
      window.removeEventListener('resize', measure);
      setHeight(0);
    };
  }, [open, anchorRef, selection, selectedAnnotations, selectedWire]);
  return (
    <UpwardPopover
      open={open}
      onOpenChange={(v) => setOpen(v)}
      // Stays open while the user fixes what it lists: clicking the canvas or
      // a property field used to close it (10-25 walkthrough).
      persistent
      className="ole-health-panel"
      style={shift ? { insetInlineEnd: shift } : undefined}
      trigger={
        <Tooltip
          // The panel opens where the tip would be, and says more.
          disabled={open}
          content={
            <div className="space-y-0.5">
              <div className="font-medium">{t('health.title')}</div>
              <div className="text-muted-foreground">
                {t(circuit ? 'health.hintCircuit' : 'health.hint')}
              </div>
            </div>
          }
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(!open)}
            aria-label={t('health.title')}
            aria-expanded={open}
            className="ole-health-btn relative"
          >
            <Stethoscope />
            {count > 0 && (
              <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-semibold leading-none text-amber-950">
                {count > 99 ? '99+' : count}
              </span>
            )}
          </Button>
        </Tooltip>
      }
    >
      <HealthControls onClose={() => setOpen(false)} />
    </UpwardPopover>
  );
}

/** "380 kW · 422 kVA · 609 A": current only where the voltage is known. */
function loadFigures(internal: InternalModel, l: LoadSummary): string {
  const parts = [`${formatLoad(l.knownKW)} kW`, `${formatLoad(l.knownKVA)} kVA`];
  const un = busVoltage(internal, l.targetId);
  if (un) parts.push(`${formatLoad(l.knownKVA / (Math.sqrt(3) * un))} A`);
  return parts.join(' · ');
}

/** Line voltage (kV) at a bus or busbar element, when it says. */
function busVoltage(internal: InternalModel, id: string): number | undefined {
  const params = internal.buses.get(id)?.bus.params ?? internal.elements.get(id)?.element.params;
  const un = params?.Un;
  return typeof un === 'number' && un > 0 ? un : undefined;
}

/** `sheet`: on a page of the phone's sheet, which has the title, the close
 *  button and the scrolling. */
export function HealthControls({ onClose, sheet = false }: { onClose?: () => void; sheet?: boolean } = {}) {
  const t = useT();
  const report = useHealth();
  const internal = useEditorStore((s) => s.internal);
  // Load totals are a single-line notion (kW per bus / transformer); a
  // circuit diagram's coils and lamps are not "loads" in that sense.
  const showLoads = internal.diagramType !== 'circuit';
  const markers = usePanels((s) => s.healthMarkers);
  const setMarkers = usePanels((s) => s.setHealthMarkers);
  const figures = usePanels((s) => s.healthFigures);
  const setFigures = usePanels((s) => s.setHealthFigures);
  const focus = usePanels((s) => s.healthFocus);
  const listRef = useRef<HTMLDivElement>(null);

  const problems = openProblems(report);
  const notes = report.issues.filter((i) => i.severity === 'info' && !i.dismissed);
  const dismissed = report.issues.filter((i) => i.dismissed);
  // Paths drawn by hand are not in here: replacing one is a choice per wire.
  const crossing = report.issues.filter((i) => i.reroute === 'route' && !i.dismissed);
  const crossingWires = new Set(crossing.map((i) => i.wire!.id)).size;

  useEffect(() => {
    if (!focus) return;
    listRef.current
      ?.querySelector(`[data-issue="${CSS.escape(focus)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [focus]);

  const go = (issue: HealthIssue) => {
    const target = issue.targets[0];
    if (!target) return;
    const st = useEditorStore.getState();
    if (issue.wire) st.setSelectedWire(issue.wire.id);
    else if (st.internal.elements.has(target) || st.internal.buses.has(target) || st.internal.junctions.has(target)) {
      st.setSelection([target]);
    }
    if (sheet) {
      // On a phone the list lies over the drawing and makes way.
      usePanels.getState().setHealthOpen(false);
      flash([target]);
    } else {
      usePanels.getState().setHealthOpen(true, issue.id);
    }
    const at = issue.wire?.at ?? centerPoint(st.internal, target);
    if (at) centerSoon(at);
    useHostActions.getState().onHealthEvent?.({ type: 'open', issueId: issue.id, code: issue.code });
  };
  const locate = (id: string) => {
    const st = useEditorStore.getState();
    if (st.internal.elements.has(id) || st.internal.buses.has(id)) st.setSelection([id]);
    if (sheet) usePanels.getState().setHealthOpen(false);
    const at = centerPoint(st.internal, id);
    if (at) centerSoon(at);
  };
  /** Join a wire to the point it visibly sits on: one undo step. */
  const connect = (issue: HealthIssue, target: string) => {
    const st = useEditorStore.getState();
    const from = issue.data?.from as string | undefined;
    if (issue.wire && from && !from.includes('.')) st.putJunctionOnWire(from, issue.wire.id, issue.wire.at);
    else if (issue.wire) st.addJunction(issue.wire.at, issue.wire.id);
    else if (from?.includes('.')) st.addWire(from, target);
    else st.mergeJunctionInto(issue.targets[0], target);
    useHostActions.getState().onHealthEvent?.({ type: 'fix', issueId: issue.id, code: issue.code });
  };
  /** Draw wires round what they cross: one undo step for all of them. */
  const reroute = (issues: HealthIssue[]) => {
    useEditorStore.getState().rerouteWires([...new Set(issues.map((i) => i.wire!.id))]);
    for (const i of issues) useHostActions.getState().onHealthEvent?.({ type: 'fix', issueId: i.id, code: i.code });
  };
  const setDismissed = (issue: HealthIssue, d: boolean) => {
    useEditorStore.getState().setHealthDismissed(issue.id, d);
    useHostActions.getState().onHealthEvent?.({ type: d ? 'dismiss' : 'restore', issueId: issue.id, code: issue.code });
  };

  const row = (issue: HealthIssue, action: 'dismiss' | 'restore' | null) => (
    <div
      key={issue.id}
      data-issue={issue.id}
      className={cn(
        'group flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-accent',
        focus === issue.id && 'bg-accent',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'mt-1 size-2 shrink-0 rounded-full',
          issue.severity === 'error' ? 'bg-red-600' : issue.severity === 'warning' ? 'bg-amber-600' : 'bg-muted-foreground',
        )}
      />
      <button
        type="button"
        onClick={() => go(issue)}
        className="min-w-0 flex-1 text-start text-[11px] leading-snug text-foreground"
      >
        {issueText(t, internal, issue)}
      </button>
      {action === 'dismiss' && issue.code === 'looks-joined' && typeof issue.data?.joins === 'string' && (
        <button
          type="button"
          onClick={() => connect(issue, issue.data!.joins as string)}
          className="shrink-0 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground hover:opacity-90"
        >
          {t('health.connect')}
        </button>
      )}
      {action === 'dismiss' && issue.reroute && (
        <button
          type="button"
          onClick={() => reroute([issue])}
          title={issue.reroute === 'path' ? t('health.reroutePathHint') : undefined}
          className="max-w-24 shrink-0 rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground hover:opacity-90"
        >
          {t(issue.reroute === 'path' ? 'health.reroutePath' : 'health.reroute')}
        </button>
      )}
      {action && (
        <button
          type="button"
          onClick={() => setDismissed(issue, action === 'dismiss')}
          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-background hover:text-foreground"
        >
          {action === 'dismiss' ? t('health.dismiss') : t('health.restore')}
        </button>
      )}
    </div>
  );

  /**
   * One row per issue, but issues of the same kind fold under one header
   * ("Not connected ×20") once there are two or more: a drawing whose wires
   * all stop short of their terminals would otherwise bury everything else.
   * The group holding the focused issue (a marker click) opens itself.
   */
  const grouped = (list: HealthIssue[], action: 'dismiss' | 'restore') => {
    const byCode = new Map<string, HealthIssue[]>();
    for (const i of list) byCode.set(i.code, [...(byCode.get(i.code) ?? []), i]);
    return [...byCode].map(([code, items]) =>
      items.length === 1 ? (
        row(items[0], action)
      ) : (
        <details key={code} open={items.some((i) => i.id === focus) || undefined}>
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent">
            <span
              aria-hidden
              className={cn(
                'size-2 shrink-0 rounded-full',
                items[0].severity === 'error' ? 'bg-red-600' : items[0].severity === 'warning' ? 'bg-amber-600' : 'bg-muted-foreground',
              )}
            />
            <span className="min-w-0 flex-1 text-[11px] font-medium text-foreground">
              {t(`health.label.${code}` as LocaleKey)}
            </span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">×{items.length}</span>
          </summary>
          <div className="ms-3 border-s border-border/60 ps-1">{items.map((i) => row(i, action))}</div>
        </details>
      ),
    );
  };

  return (
    <div
      {...(sheet ? {} : { 'data-ole-occludes': '' })}
      className={cn('flex flex-col gap-1 text-xs', sheet ? 'w-full' : 'w-80 max-w-[calc(100vw-2rem)]')}
    >
      <div className="flex items-center justify-between gap-2 ps-2 pb-1">
        {!sheet && <span className="text-[12px] font-medium">{t('health.title')}</span>}
        <span className="flex items-center gap-1">
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={markers} onChange={(e) => setMarkers(e.target.checked)} />
            {t('health.markers')}
          </label>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </span>
      </div>
      <div ref={listRef} className={cn('flex flex-col gap-1', !sheet && 'max-h-[40vh] overflow-y-auto')}>
        {problems.length === 0 ? (
          <div className="flex flex-col gap-1 px-2 py-1.5 text-[11px] leading-snug text-muted-foreground">
            {/* Not above a list of wires that read wrongly. */}
            {crossingWires === 0 && <span className="text-foreground">{t('health.none')}</span>}
            <span>{t(showLoads ? 'health.checked' : 'health.checkedCircuit')}</span>
            {report.ratings.total > 0 && (
              <span>{t('health.checkedRatings', { k: report.ratings.compared, t: report.ratings.total })}</span>
            )}
            <span>{t('health.notChecked')}</span>
          </div>
        ) : (
          <>
            <div className="px-2 pt-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('health.sectionProblems')} · {problems.length}
            </div>
            {grouped(problems, 'dismiss')}
          </>
        )}
        {crossingWires > 0 && (
          <div className="mx-2 my-1 flex items-center gap-2 rounded-md border border-border/60 p-2">
            <span className="min-w-0 flex-1 text-[11px] leading-snug text-muted-foreground">
              {t('health.rerouteHint', { n: crossingWires })}
            </span>
            <button
              type="button"
              onClick={() => reroute(crossing)}
              className="shrink-0 rounded-md bg-primary px-2 py-1 text-[11px] text-primary-foreground hover:opacity-90"
            >
              {t('health.rerouteAll')}
            </button>
          </div>
        )}
        {showLoads && report.loads.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-2 px-2 pt-2 text-[10px] font-medium text-muted-foreground">
              <span className="uppercase tracking-wide">{t('health.sectionLoads')}</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-normal" title={t('health.figureHint')}>
                <input type="checkbox" checked={figures} onChange={(e) => setFigures(e.target.checked)} />
                {t('health.markers')}
              </label>
            </div>
            {report.loads.map((l) => (
              <button
                type="button"
                key={l.targetId}
                onClick={() => locate(l.targetId)}
                className="flex flex-col gap-0.5 rounded-md px-2 py-1 text-start text-[11px] hover:bg-accent"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span dir="auto" className="min-w-0 truncate font-medium">{targetName(internal, l.targetId, t)}</span>
                  {l.known > 0 && l.loadingPct !== undefined && (
                    <span className={cn('shrink-0 tabular-nums', l.loadingPct > 100 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground')}>
                      {t('health.loading', { pct: Math.round(l.loadingPct), rating: Math.round(l.ratingKVA ?? 0) })}
                    </span>
                  )}
                </span>
                <span className="tabular-nums text-muted-foreground">
                  {l.known === 0
                    ? t('health.loadNone', { t: l.total })
                    : `${loadFigures(internal, l)} · ${
                        l.known === l.total
                          ? t('health.loadAll', { t: l.total })
                          : t('health.loadKnown', { k: l.known, t: l.total })
                      }`}
                </span>
                {l.parallelWith && l.parallelWith.length > 0 && (
                  <span className="text-muted-foreground">
                    {t('health.parallel', { names: l.parallelWith.map((id) => targetName(internal, id, t)).join(', ') })}
                  </span>
                )}
              </button>
            ))}
          </>
        )}
        {notes.length > 0 && (
          <details className="px-0">
            <summary className="cursor-pointer px-2 pt-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('health.sectionNotes')} · {notes.length}
            </summary>
            {grouped(notes, 'dismiss')}
          </details>
        )}
        {dismissed.length > 0 && (
          <details>
            <summary className="cursor-pointer px-2 pt-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {t('health.sectionDismissed')} · {dismissed.length}
            </summary>
            {grouped(dismissed, 'restore')}
          </details>
        )}
      </div>
      <div className="border-t border-border/60 px-2 pt-1.5 text-[10px] leading-snug text-muted-foreground">
        {t('health.disclaimer')}
      </div>
    </div>
  );
}
