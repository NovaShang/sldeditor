/**
 * Health-check markers and load figures on the canvas.
 *
 * A small dot at the top-right of every device, bus or junction a warning is
 * about (red for an error, amber for a warning). Notes get a quiet hollow dot
 * only while the checks panel is open, so the drawing is not peppered with
 * dots for things that are probably fine; the issue picked in the panel gets
 * a ring.
 * Transformers, UPSs and buses with load behind them get a short figure
 * ("Load 320 kW · 64%") for those who switch it on in the checks panel. It
 * stands on a tag, so that it reads as a remark on the drawing and not as part
 * of it. Canvas only: none of this reaches an export.
 */

import { useRef } from 'react';
import { useEditorStore } from '../store';
import { usePanels } from '../hooks/use-panels';
import { useHostActions } from '../hooks/use-host-actions';
import { useLocale, useT } from '../i18n';
import { numberText } from '../i18n/number';
import { problemText } from '../components/handin/items';
import { useOpenList } from '../health/problems';
import { useHealthPace, useTimelyHealth } from '../health/pace';
import { formatLoad, issueText, markerPoint, targetBox } from '../health/present';
import { placeBusNames } from '../lib/circuit-marks';
import { resolveLabelFontSize } from '../lib/element-labels';
import type { HealthIssue } from '../health';

/** Bound the marker count on pathological drawings (hundreds of broken
 *  joints): the panel still lists everything. */
const MAX_MARKERS = 300;
/** Rough advance of one character of the 9px figure, and the width of a
 *  device's name/params block beside it, in canvas units: enough to tell
 *  whether a figure would land on a neighbour. */
const FIGURE_CHAR_W = 5.2;
const LABEL_W = 45;
const FIGURE_PAD = 5;
/** Rough width of a figure; CJK characters are about twice as wide. */
const textWidth = (text: string): number =>
  [...text].reduce((w, c) => w + (c >= '\u2e80' ? 9 : FIGURE_CHAR_W), 0);

export function HealthLayer() {
  // Safari's click does not say what made it.
  const finger = useRef(false);
  const marking = usePanels((s) => s.healthMarkers);
  const withFigures = usePanels((s) => s.healthFigures);
  const readOnly = useEditorStore((s) => s.readOnly);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  useHealthPace();
  const report = useTimelyHealth();
  const problems = useOpenList();
  const panelOpen = usePanels((s) => s.healthOpen);
  const focus = usePanels((s) => s.healthFocus);
  const labelMode = useEditorStore((s) => s.diagram.meta?.labelMode ?? 'all');
  const labelFs = useEditorStore((s) => resolveLabelFontSize(s.diagram.meta?.labelFontSize));
  const t = useT();
  const locale = useLocale((s) => s.locale);
  if (!(marking || withFigures) || readOnly || !report.hasModel) return null;

  /** `issue`: of the drawing check. */
  const markers: { key: string; id: string; target: string; at: [number, number]; severity: string; issue?: HealthIssue; title: string }[] = [];
  const numbers = (n: number, digits?: number) => numberText(n, locale, digits);
  for (const p of marking ? problems : []) {
    if (p.sort === 'issue') continue;
    const title = problemText(p, diagram, internal, t, numbers);
    for (const target of p.ids.slice(0, 24)) {
      const at = markers.length < MAX_MARKERS && markerPoint(internal, target);
      if (at) markers.push({ key: `${p.id}|${target}`, id: p.id, target, at, severity: 'warning', title });
    }
  }
  const there = new Set(problems.map((p) => p.id));
  for (const issue of marking ? report.issues : []) {
    // The same fault by another rule has its mark.
    if (issue.severity !== 'info' && !there.has(issue.id)) continue;
    if (issue.dismissed || (issue.severity === 'info' && !panelOpen)) continue;
    const title = issueText(t, internal, issue);
    for (const target of issue.targets.slice(0, 24)) {
      if (markers.length >= MAX_MARKERS) break;
      const at = issue.wire?.at ?? markerPoint(internal, target);
      if (at) markers.push({ key: `${issue.id}|${target}`, id: issue.id, target, at, severity: issue.severity, issue, title });
    }
  }

  // Load totals are single-line only (see HealthControls).
  const loads = !withFigures || internal.diagramType === 'circuit' ? [] : report.loads;
  // Bars whose own name stands above their start: the figure goes on top.
  const named = new Set(
    loads.length === 0 || labelMode === 'off'
      ? []
      : placeBusNames(internal, labelFs, labelMode)
          .filter((n) => n.anchor === 'start' && n.y < (internal.buses.get(n.busId)?.geometry.at[1] ?? 0))
          .map((n) => n.busId),
  );
  const figures = loads.flatMap((l) => {
    // Nothing rated yet: a "0 kW" on the drawing would read as a result.
    // The panel still says how many loads are missing a rating.
    if (l.known === 0) return [];
    const box = targetBox(internal, l.targetId);
    if (!box) return [];
    const kw = formatLoad(l.knownKW);
    const pct = l.loadingPct === undefined ? '' : ` · ${Math.round(l.loadingPct)}%`;
    const partial = l.known < l.total ? ` · ${t('health.figureMissing', { n: l.total - l.known })}` : '';
    const isBus = internal.buses.has(l.targetId) || internal.elements.get(l.targetId)?.element.kind === 'busbar';
    const text = `${t(partial ? 'health.figureKnown' : 'health.figure', { kw })}${pct}${partial}`;
    const over = (l.loadingPct ?? 0) > 100;
    // Buses: above the left end.
    if (isBus) return [{ key: l.targetId, at: [box.minX + FIGURE_PAD, box.minY - 8 - (named.has(l.targetId) ? labelFs + 3 : 0)] as [number, number], anchor: 'start' as const, text, over }];
    // Devices: left of the symbol, clear of the name/params block, which sits
    // on the right — unless a neighbour is there (two transformers side by
    // side: the figure landed on the first one's labels). Then below it.
    const midY = (box.minY + box.maxY) / 2;
    const w = textWidth(text);
    const left = { minX: box.minX - 4 - w - 2 * FIGURE_PAD, maxX: box.minX - 4, minY: midY - 8, maxY: midY + 3 };
    const blocked = [...internal.elements.keys()].some((id) => {
      if (id === l.targetId) return false;
      const b = targetBox(internal, id);
      // Count the neighbour's own label block, to its right.
      return !!b && b.minX < left.maxX && b.maxX + LABEL_W > left.minX && b.minY < left.maxY && b.maxY > left.minY;
    });
    const at: [number, number] = blocked ? [box.maxX + 2 + FIGURE_PAD, box.maxY + 9] : [box.minX - 4 - FIGURE_PAD, midY];
    return [{ key: l.targetId, at, anchor: (blocked ? 'start' : 'end') as 'start' | 'end', text, over }];
  });

  const focused = !focus ? undefined : (report.issues.find((i) => i.id === focus)?.targets ?? problems.find((p) => p.id === focus)?.ids);
  const rings = (focused ?? []).slice(0, 24).flatMap((id) => {
    const b = targetBox(internal, id);
    if (!b) return [];
    const pad = 6;
    return [{ key: id, x: b.minX - pad, y: b.minY - pad, w: b.maxX - b.minX + pad * 2, h: b.maxY - b.minY + pad * 2 }];
  });

  const open = ({ id: issueId, target, issue }: (typeof markers)[number]) => {
    const wire = issue?.wire;
    const st = useEditorStore.getState();
    if (wire) st.setSelectedWire(wire.id);
    else if (st.internal.elements.has(target) || st.internal.buses.has(target) || st.internal.junctions.has(target)) {
      st.setSelection([target]);
    }
    usePanels.getState().setHealthOpen(true, issueId);
    if (issue) useHostActions.getState().onHealthEvent?.({ type: 'open', issueId, code: issue.code });
  };

  return (
    <g className="ole-health-layer" pointerEvents="none">
      {rings.map((r) => (
        <rect key={`${focus}|${r.key}`} data-follows={r.key} className="ole-health-focus" x={r.x} y={r.y} width={r.w} height={r.h} rx={4} />
      ))}
      {figures.map((f) => (
        <g
          key={f.key}
          data-follows={f.key}
          className="ole-health-figure"
          data-over={f.over ? 'true' : undefined}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            usePanels.getState().setHealthOpen(true);
          }}
        >
          <title>{t('health.figureHint')}</title>
          <rect
            x={f.at[0] - (f.anchor === 'end' ? textWidth(f.text) : 0) - FIGURE_PAD}
            y={f.at[1] - 9.5}
            width={textWidth(f.text) + 2 * FIGURE_PAD}
            height={13}
            rx={6.5}
          />
          <text x={f.at[0] - (f.anchor === 'end' ? textWidth(f.text) : 0) / 2 + (f.anchor === 'end' ? 0 : textWidth(f.text) / 2)} y={f.at[1]} textAnchor="middle">
            {f.text}
          </text>
        </g>
      ))}
      {markers.map((m) => (
        <g
          key={m.key}
          className={m.severity === 'info' ? 'ole-health-marker ole-health-note' : 'ole-health-marker'}
          data-severity={m.severity}
          {...(m.issue?.wire ? { 'data-on-wire': '' } : { 'data-follows': m.target })}
          transform={`translate(${m.at[0]} ${m.at[1]})`}
          onPointerDown={(e) => {
            // A finger may only be starting to move the view here.
            finger.current = e.pointerType === 'touch';
            if (e.button !== 0 || finger.current) return;
            e.stopPropagation();
            open(m);
          }}
          onClick={() => {
            if (finger.current) open(m);
          }}
        >
          <title>{m.title}</title>
          <g className="ole-health-marker-body">
            <circle r={m.severity === 'info' ? 3.5 : 5} />
            {m.severity !== 'info' && <text y={2.6} textAnchor="middle">!</text>}
          </g>
        </g>
      ))}
    </g>
  );
}
