/**
 * Two more sides of the card on a single-line diagram: where the selected
 * thing gets its supply from, level by level, and what stops when it is
 * opened. While one of them is open the same is lit on the drawing. A press on
 * a line goes there and leaves the question as it is.
 *
 * What they show comes from `lib/supply.ts`, which costs too much to have at
 * every selection: it is asked for only here, with the tab open.
 */

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fitToWorldRect, visibleArea } from '../../canvas/fit-to-content';
import { boxOf } from '../../canvas/lit';
import { flash, showOnDrawing } from '../../canvas/reveal';
import { getViewportApi } from '../../canvas/viewport-bus';
import { LOAD_KINDS, ORIGIN_KINDS, RATED_KINDS, SERIES_PINS } from '../../health/roles';
import { useHostActions } from '../../hooks/use-host-actions';
import { usePanels } from '../../hooks/use-panels';
import { useLocale, useT, type LocaleKey } from '../../i18n';
import { useLibT } from '../../i18n/library';
import { decimalText, useNumberText } from '../../i18n/number';
import { shownName } from '../../lib/circuit-list';
import { saveFile } from '../../lib/file-saver';
import { sheetOf, supplyIndex } from '../../lib/supply-graph';
import { fixesFor, suppliedBy, supplyPath, type OtherSupply, type SupplyLevel, type SupplyRoute } from '../../lib/supply';
import { affectedCsv, affectedGroups, asked, byCircuit, calculated, figure, figuresOf, gapsOf, kwText, levelName, loading, ltr, percent, type AffectedGroup, type StopGroup } from '../../lib/supply-view';
import { sentences } from '../../lib/utils';
import { isCircuitDiagram, type DiagramFile } from '../../model';
import { sheetIndexAt, sheetRect } from '../../model/sheet';
import { useEditorStore } from '../../store';
import { useHighlight, type HighlightTag } from '../../store/highlight';
import { showOwn } from '../../store/own-card';
import { usePickUpstream } from '../../store/pick-upstream';
import { FixBar } from '../FixBar';
import { ampsRounded } from '../../lib/amps-text';
import { factorText, overText } from '../feeder/load-said';
import { chooseCardTab, PROPERTIES, registerCardTab, type CardContext, type CardTab } from './card-tabs';
import { circuitsToPick, keepView, linkUpstream, startPicking, stopPicking, type PickCircuit } from './upstream';

export const FROM_TAB = 'fed-from';
const FEEDS_TAB = 'feeds';
const OWNER = 'supply';
/** Candidates and names shown before the rest is asked for. */
const FIRST = 3;
/** Above and below a fit leaves some room of its own. */
const AIR_PX = 24;

type T = ReturnType<typeof useT>;

function goTo(id: string): void {
  showOnDrawing([id]);
  flash([id]);
}

/** Open its properties, to enter what is missing. */
function fillIn(id: string): void {
  showOwn(id);
  chooseCardTab(PROPERTIES, 'device');
  goTo(id);
}

/** On opening: when the sheets it goes over are not all in view, they are
 *  shown, and the view comes back with the tab closed. */
function useAllInView(ids: readonly string[]): void {
  const first = useRef(ids);
  useEffect(() => {
    const api = getViewportApi();
    const { internal, diagram } = useEditorStore.getState();
    const root = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
    const boxes = first.current.flatMap((id) => boxOf(internal, id) ?? []);
    if (!api || !root?.width || !boxes.length) return;
    const { tx, ty, scale } = api.getViewport();
    const free = visibleArea(root);
    const out = boxes.some(
      (b) => tx + b.minX * scale < free.x0 || ty + b.minY * scale < free.y0 - AIR_PX || tx + b.maxX * scale > free.x1 || ty + b.maxY * scale > free.y1 + AIR_PX,
    );
    if (!out) return;
    const on = (diagram.sheets ?? []).map(sheetRect).filter((r) => boxes.some((b) => b.minX < r.x + r.w && b.maxX > r.x && b.minY < r.y + r.h && b.maxY > r.y));
    const all = [...boxes, ...on.map((r) => ({ minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h }))];
    const [x, y] = [Math.min(...all.map((b) => b.minX)), Math.min(...all.map((b) => b.minY))];
    const rect = { x, y, w: Math.max(...all.map((b) => b.maxX)) - x, h: Math.max(...all.map((b) => b.maxY)) - y };
    const back = keepView(() => fitToWorldRect(rect, scale));
    return () => back?.();
  }, []);
}

/** The label by its device, and by a jump to another sheet where it goes on. */
function jumpTags(t: T, d: DiagramFile, sheet: (id: string) => number | undefined, links: SupplyRoute['links']): HighlightTag[] {
  if ((d.sheets?.length ?? 0) < 2) return [];
  return links.flatMap(({ from, to }) => {
    const [a, b] = [sheet(from), sheet(to)];
    if (a === undefined || b === undefined || a === b) return [];
    const tag = (at: string, other: string, text: string): HighlightTag => ({ at, text, near: true, label: text, onPress: () => goTo(other) });
    return [tag(from, to, `${t('trace.toSheet', { n: b + 1 })} ↓`), tag(to, from, `${t('trace.fromSheet', { n: a + 1 })} ↑`)];
  });
}

const useSheetName = (t: T) => {
  const several = useEditorStore((s) => (s.diagram.sheets?.length ?? 0) > 1);
  return (i: number | undefined) => (several && i !== undefined ? t('sheet.nameN', { n: i + 1 }) : undefined);
};

/** "A, B, C and 4 more". */
const listed = (t: T, names: readonly string[], comma = t('contacts.comma')): string =>
  names.length > FIRST + 1
    ? t('trace.andMore', { names: names.slice(0, FIRST).join(comma), n: names.length - FIRST })
    : names.join(comma);

const standard = (d: DiagramFile) => (d.meta?.symbolStandard === 'ansi' ? 'NEC' : 'IEC 60364');

// ── where it comes from ─────────────────────────────────────────────────

function FedFrom({ at, row }: { at: CardContext; row: boolean }) {
  const t = useT();
  const libT = useLibT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const sheetName = useSheetName(t);
  const id = asked(at.circuit, at.ids).up!;
  const { routes, ownSupply } = useMemo(() => supplyPath(diagram, internal, id), [diagram, internal, id]);
  const [choice, setChoice] = useState({ id, n: 0 });
  const n = choice.id === id && routes[choice.n] ? choice.n : 0;
  const route: SupplyRoute | undefined = routes[n];
  const numberText = useNumberText();
  const { incomer: askedFor, picking } = usePickUpstream();
  const unknown = route?.end.kind === 'unknownUpstream' ? route.end.id : undefined;
  const incomer = askedFor && (askedFor === id || route?.levels.some((l) => l.id === askedFor)) ? askedFor : unknown;
  const pick = picking && !readOnly && incomer !== undefined;

  const nameOf = (x: string) => {
    const o = internal.elements.get(x)?.element ?? internal.buses.get(x)?.bus;
    return o ? shownName(o) : x;
  };
  /** A bare "T1" says more with what it is. */
  const named = (l: SupplyLevel) => {
    const name = levelName(l);
    if (!/^[\p{L}\-_.]{0,6}\d*$/u.test(name)) return name;
    const kind = internal.elements.get(l.id)?.element.kind ?? '';
    const what = l.kind === 'transformer' ? t('trace.transformer') : (l.kind === 'source' || l.kind === 'ups') && libT(`${kind}.name`, kind);
    return what ? `${name} ${what}` : name;
  };

  useAllInView(route?.ids ?? []);
  useEffect(() => {
    if (!route) return;
    const tags: HighlightTag[] = [];
    if (pick) {
      const circuits = circuitsToPick(incomer);
      tags.push({ at: incomer, name: nameOf(incomer), text: '?', tone: 'plain' });
      useHighlight.getState().show({ owner: OWNER, lit: [incomer, ...circuits.flatMap((c) => c.ids)], dim: true, tags });
      return () => useHighlight.getState().clear(OWNER);
    }
    for (const [i, l] of route.levels.entries()) {
      const over = l.over ? 'bad' : 'accent';
      const own = l.loadId ?? l.id;
      if (i === 0) tags.push({ at: own, name: levelName(l), text: (l.over ? figuresOf(l)?.text : l.amps !== undefined ? `${ampsRounded(l.amps).toFixed(1)} A` : '') ?? '', tone: over });
      else if ((l.kind === 'transformer' || l.kind === 'ups') && percent(l)) tags.push({ at: own, name: l.name, text: percent(l)!, tone: over });
      else if (l.over) tags.push({ at: own, name: l.name, text: figuresOf(l)!.text, tone: 'bad' });
    }
    if (!route.levels.some((l) => (l.loadId ?? l.id) === id || l.id === id)) tags.unshift({ at: id, name: nameOf(id), text: '' });
    for (const x of route.openAt) tags.push({ at: x, name: nameOf(x), text: t('trace.open'), tone: 'plain' });
    if (unknown && unknown !== id) tags.push({ at: unknown, text: t('trace.unknown'), tone: 'plain' });
    const ix = supplyIndex(diagram, internal);
    tags.push(...jumpTags(t, diagram, (x) => sheetOf(ix, x), route.links));
    useHighlight.getState().show({ owner: OWNER, lit: route.ids, dim: true, tags, links: route.links });
    return () => useHighlight.getState().clear(OWNER);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, pick, incomer, unknown, diagram, internal, id, t('trace.open')]);

  // Esc ends the pointing, not the selection.
  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopPropagation();
      stopPicking();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pick]);
  useEffect(() => () => stopPicking(), [id]);

  if (!route) return <p className="ole-feed-note">{t('trace.detached')}</p>;

  /** From the supply down to here. */
  const levels = [...route.levels].reverse();
  const last = levels.at(-1);
  const together = routes.filter((r) => r.active).length > 1;
  const status = (r: SupplyRoute) => {
    if (r.active) return t(together ? 'trace.together' : 'trace.now');
    return t('trace.standbyThrough', { name: r.openAt.map(nameOf).join(t('contacts.comma')) });
  };
  /** Of two ways from one supply, the device that tells them apart. */
  const through = (r: SupplyRoute) => {
    const same = routes.filter((o) => o !== r && o.end.id === r.end.id);
    return same.length ? r.levels.find((l) => l.kind === 'device' && !same.some((o) => o.ids.includes(l.id))) : undefined;
  };
  const choices = routes.length > 1 && (
    <div className="ole-feed-routes" role="radiogroup" aria-label={t('trace.from')}>
      {routes.map((r, i) => (
        <button key={i} type="button" role="radio" aria-checked={i === n} onClick={() => setChoice({ id, n: i })}>
          <b dir="auto">
            {r.end.kind === 'source' ? nameOf(r.end.id) : t('trace.unknown')}
            {through(r) && ` ${t('trace.through', { name: through(r)!.name })}`}
          </b>
          <span>{status(r)}</span>
        </button>
      ))}
    </div>
  );
  const ask = incomer !== undefined && (
    <Upstream key={incomer} incomer={incomer} from={incomer === unknown && route.end.kind === 'unknownUpstream' ? route.end.from : undefined} known={incomer !== unknown} picking={pick} row={row} readOnly={readOnly} nameOf={nameOf} />
  );
  const fixes = route.levels
    .filter((l) => l.over)
    .map((l) => {
      const { fixes: list, say } = fixesFor(diagram, l, t);
      const margin = l.withMargin === undefined ? undefined : overText(t, numberText, l, l.name);
      if (say) {
        return (
          <Fragment key={l.id}>
            {margin && <p className="ole-feed-bad">{margin}</p>}
            <p className="ole-feed-bad">{say}</p>
          </Fragment>
        );
      }
      const problem = margin ?? t('trace.overBy', { name: l.name, by: ltr(`${figure(l.amps! - l.rating!)} A`) });
      return list.map((fix) => <FixBar key={fix.id} fix={fix} problem={problem} />);
    });
  const eased = route.levels
    .filter((l) => l.byFactors)
    .map((l) => (
      <p key={l.id} className="ole-feed-note">
        {`${l.name}${t('handin.colon')}`}
        {sentences([factorText(t, numberText, l), t('trace.onlyByFactors', { rating: ltr(l.kind === 'device' ? `${figure(l.rating!)} A` : `${figure(l.ratingKVA!)} kVA`) })])}
      </p>
    ));

  if (row) {
    return (
      <Cells
        cells={levels.map((l) => ({
          id: l.id,
          name: l.name,
          text: percent(l) ?? figuresOf(l)?.text ?? '',
          tone: l.over ? 'bad' : l === last ? 'here' : undefined,
          onPress: () => goTo(l.loadId ?? l.id),
        }))}
      >
        {{ before: <>{ask}{choices}</>, after: <>{fixes}{eased}<Unfold /></> }}
      </Cells>
    );
  }
  return (
    <div className="ole-feed">
      {choices}
      {ask}
      <ol className="ole-levels" data-open-top={route.end.kind === 'source' ? undefined : ''}>
        {levels.map((l) => {
          const f = figuresOf(l);
          const part = loading(l);
          const sub = [(l.kind === 'transformer' || l.kind === 'ups') && l.ratingKVA ? ltr(`${figure(l.ratingKVA)} kVA`) : sheetName(l.sheetIndex), l.open && t('trace.open')];
          return (
            <li key={l.id} data-over={l.over ? '' : undefined} data-here={l === last ? '' : undefined}>
              <button type="button" onClick={() => goTo(l.loadId ?? l.id)}>
                <span dir="auto">{named(l)}</span>
                {f && <Amount f={f} t={t} />}
                <small>{sub.filter(Boolean).join(t('contacts.comma'))}</small>
                {part !== undefined && (
                  <i aria-hidden>
                    <i style={{ width: `${Math.min(100, part * 100)}%` }} />
                  </i>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {levels.length === 1 && last!.kind === 'source' && last!.id === id && route.end.kind === 'source' && <p className="ole-feed-note">{t('trace.isSource')}</p>}
      {fixes.length > 0 && <div className="ole-feed-part">{fixes}</div>}
      {eased.length > 0 && <div className="ole-feed-part">{eased}</div>}
      <Foot id={id} route={route} ownSupply={ownSupply} nameOf={nameOf} />
    </div>
  );
}

function Amount({ f, t }: { f: NonNullable<ReturnType<typeof figuresOf>>; t: T }) {
  const text = <bdi>{f.text}</bdi>;
  if (f.ratingOnly) return <em>{t('trace.rated', { v: ltr(f.text) })}</em>;
  return <strong>{f.atLeast ? t('trace.atLeast', { v: ltr(f.text) }) : text}</strong>;
}

/** What the figures rest on, and what is missing for them. */
function Foot({ id, route, ownSupply, nameOf }: { id: string; route: SupplyRoute; ownSupply: number; nameOf: (id: string) => string }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const gaps = useMemo(() => gapsOf(diagram, internal, route), [diagram, internal, route]);
  const { drop } = route;
  const kind = internal.elements.get(id)?.element.kind;
  // Lighting is allowed less by IEC; the NEC gives one figure for the whole way.
  const limit = kind === 'luminaire' && standard(diagram) !== 'NEC' ? 3 : 5;
  const p = drop && decimalText(drop.percent.toFixed(1));
  return (
    <div className="ole-feed-part ole-feed-foot">
      {gaps.loads.length > 0 && (
        <p>
          {t('trace.noPower', { names: listed(t, gaps.loads.map((x) => x.name)) })}{' '}
          {!readOnly && (
            <button type="button" onClick={() => fillIn(gaps.loads[0].id)}>
              {t('trace.fill')}
            </button>
          )}
        </p>
      )}
      {gaps.voltage && <p>{t('trace.noVoltage')}</p>}
      {gaps.typedVolts !== undefined && <p className="ole-feed-bad">{t('trace.typedVolts', { v: ltr(`${gaps.typedVolts} kV`), w: ltr(`${gaps.typedVolts / 1000} kV`) })}</p>}
      {ownSupply > 0 && <p>{t('trace.ownSupply', { n: ownSupply })}</p>}
      {gaps.shared && <p>{t(gaps.shared === 'byRating' ? 'trace.sharedByRating' : 'trace.shared')}</p>}
      {p !== undefined && drop!.percent > limit ? (
        <p className="ole-feed-bad">{t(drop!.open ? 'trace.dropAtLeast' : 'trace.drop', { name: nameOf(id), p, limit })}</p>
      ) : (
        p !== undefined && <p>{drop!.open ? t('feed.lengthOpen') : t('trace.drop', { name: nameOf(id), p, limit })}</p>
      )}
      {drop && (!drop.open || drop.percent > limit) && drop.missing.length > 0 && <p>{t('trace.dropMissing', { names: listed(t, drop.missing.map(nameOf)) })}</p>}
      {!drop && route.active && kind && LOAD_KINDS.has(kind) && <p>{t('trace.noDrop')}</p>}
      {calculated(route) && (
        <p>
          {t('trace.estimate', { std: standard(diagram) })} {gaps.phases && t('trace.asThree')}
        </p>
      )}
    </div>
  );
}

/** The board has no circuit yet, or another one is wanted: choose it here or
 *  point at it. */
function Upstream({
  incomer,
  from,
  known,
  picking,
  row,
  readOnly,
  nameOf,
}: {
  incomer: string;
  /** What a source symbol says it comes from. */
  from?: string;
  known: boolean;
  picking: boolean;
  row: boolean;
  readOnly: boolean;
  nameOf: (id: string) => string;
}) {
  const t = useT();
  const sheetName = useSheetName(t);
  const diagram = useEditorStore((s) => s.diagram);
  const [all, setAll] = useState(false);
  const list = useMemo(() => {
    void diagram;
    return readOnly ? [] : circuitsToPick(incomer);
  }, [diagram, incomer, readOnly]);
  const head = known ? t('trace.otherFor', { name: nameOf(incomer) }) : t('trace.unknown');
  /** With one circuit named the others are only for a change of mind. */
  const first = list[0]?.named ? 1 : FIRST;
  const cancel = () => (picking ? stopPicking() : usePickUpstream.getState().ask(null));
  const candidate = (c: PickCircuit) => {
    const why = c.because.map((b) => t(b === 'name' ? 'trace.sameName' : 'trace.sameRating'));
    const sub = [sheetName(c.sheetIndex), c.rating && ltr(`${figure(c.rating)} A`), ...why].filter(Boolean).join(t('contacts.comma'));
    return (
      <button key={c.upstreamId} type="button" className="cand" onClick={() => linkUpstream(incomer, c.upstreamId)}>
        <span dir="auto">{[c.name, c.feeds !== c.name && c.feeds].filter(Boolean).join(' ')}</span>
        <small>{sub}</small>
      </button>
    );
  };
  const point = list.length > 0 && !picking && (
    <button type="button" className="ole-b" onClick={() => startPicking(incomer)}>
      {t('trace.pick')}
    </button>
  );
  const stop = (picking || known) && (
    <button type="button" className="ole-b" onClick={cancel}>
      {t('ctx.cancel')}
    </button>
  );
  const why = readOnly ? null : picking ? t('trace.picking') : !list.length ? t('trace.noCandidates') : from !== undefined && t('trace.handOver', { name: from });
  if (row) {
    return (
      <div className="ole-feed-ask row">
        <p role="status">
          <b>{head}</b> {picking && why}
        </p>
        {!picking && list.slice(0, first).map(candidate)}
        {point}
        {stop}
      </div>
    );
  }
  return (
    <div className="ole-feed-ask">
      <p role="status">
        <b>{head}</b>
        {why && <span>{why}</span>}
      </p>
      {!picking && (all ? list : list.slice(0, first)).map(candidate)}
      <div className="do">
        {point}
        {!picking && !all && list.length > first && (
          <button type="button" className="ole-b" onClick={() => setAll(true)}>
            {t('trace.more', { n: list.length - first })}
          </button>
        )}
        {stop}
      </div>
    </div>
  );
}

// ── a row of small cells, on a phone ────────────────────────────────────

interface Cell {
  id: string;
  name: string;
  text: string;
  tone?: 'bad' | 'here' | 'maybe';
  onPress: () => void;
}

/** Cells, and before some of them what they have in common. */
function Cells({ cells, children }: { cells: readonly (Cell | string)[]; children: { before?: ReactNode; after?: ReactNode } }) {
  const ref = useRef<HTMLDivElement>(null);
  const key = cells.map((c) => (typeof c === 'string' ? '' : c.id)).join();
  // What matters is at the end, or in red: into sight with it.
  useEffect(() => {
    const el = ref.current;
    const box = el?.closest<HTMLElement>('.fs');
    const to = el?.querySelector<HTMLElement>('[data-tone="bad"]') ?? el?.querySelector<HTMLElement>('[data-tone="here"]');
    if (!box || !to || box.querySelector('.ole-feed-ask')) return;
    const [a, b] = [box.getBoundingClientRect(), to.getBoundingClientRect()];
    box.scrollLeft += (b.left + b.right - a.left - a.right) / 2;
  }, [key]);
  return (
    <>
      {children.before}
      <div className="ole-feed-cells" ref={ref}>
        {cells.map((c) =>
          typeof c === 'string' ? (
            <p key={c}>{c}</p>
          ) : (
            <button key={c.id} type="button" data-tone={c.tone} onClick={c.onPress}>
              <b dir="auto">{c.name}</b>
              <span>{c.text}</span>
            </button>
          ),
        )}
      </div>
      {children.after}
    </>
  );
}

/** The whole list, as a sheet. */
function Unfold() {
  const t = useT();
  return (
    <button type="button" className="ole-b" onClick={() => usePanels.getState().setInspectorOpen(true)}>
      {t('trace.details')}
    </button>
  );
}

// ── what it feeds ───────────────────────────────────────────────────────

/** `**` marks what is in bold. */
const plainText = (s: string) => s.replaceAll('**', '');

/** What the list is not. Always there, on the phone and in the file too. */
function ReadingOnly() {
  const t = useT();
  return (
    <p className="ole-feed-notice" role="note">
      {t('trace.notice')
        .split('**')
        .map((x, i) => (i % 2 ? <b key={i}>{x}</b> : x))}
    </p>
  );
}

/** What opening it affects, by the drawing. It names no switch to operate and
 *  says of nothing that it is dead or stays on: with several supplies that
 *  cannot be told from a drawing, and somebody could act on it. */
function Feeds({ at, row }: { at: CardContext; row: boolean }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const sheetName = useSheetName(t);
  const own = asked(at.circuit, at.ids).down!;
  const { id, s, groups } = useMemo(() => {
    const ix = supplyIndex(diagram, internal);
    // The panel drawn for a board on another sheet stands for that board.
    const id = (ix.standIns.has(own) && ix.circuitOf.get(own)?.device?.id) || own;
    const s = suppliedBy(diagram, internal, id);
    return { id, s, groups: affectedGroups(s).map((g) => ({ g, circuits: byCircuit(diagram, internal, id, g.items) })) };
  }, [diagram, internal, own]);
  const nameOf = (x: string) => {
    const o = internal.elements.get(x)?.element ?? internal.buses.get(x)?.bus;
    return o ? shownName(o) : x;
  };
  const shown = useMemo(() => [...s.ids, ...s.maybeIds], [s]);
  useAllInView(shown);
  useEffect(() => {
    const ix = supplyIndex(diagram, internal);
    const tags: HighlightTag[] = [{ at: id, name: nameOf(id), text: '' }, ...jumpTags(t, diagram, (x) => sheetOf(ix, x), s.links)];
    useHighlight.getState().show({ owner: OWNER, lit: s.ids.length ? s.ids : [id], maybe: s.maybeIds, dim: true, tags, links: s.links });
    return () => useHighlight.getState().clear(OWNER);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, id, diagram, internal, t('trace.open')]);

  const join = (names: readonly string[]) => names.join(t('contacts.comma'));
  const sourceName = (x: OtherSupply) => (x.line ? t('trace.line', { name: nameOf(x.id) }) : nameOf(x.id));
  const supplies = (list: readonly OtherSupply[]) => join(list.map((x) => (x.through ? t('trace.sourceThrough', { name: sourceName(x), through: nameOf(x.through) }) : sourceName(x))));
  const why = (g: Extract<AffectedGroup, { kind: 'mayStay' }>): string =>
    join([
      ...(g.auto ? [t('trace.autoRow', { name: nameOf(g.auto) })] : []),
      ...(g.still.length ? [t('trace.still', { names: supplies(g.still) })] : []),
      ...g.unset.map((x) => t('trace.positionUnset', { name: nameOf(x) })),
    ]);
  const heading = (g: AffectedGroup): string =>
    g.kind === 'mayStay' ? t('trace.mayStay') : g.kind === 'off' ? t('trace.off') : t('trace.offWithOther', { names: supplies(g.others) });

  const count = (kinds: readonly AffectedGroup['kind'][]) => groups.filter((x) => kinds.includes(x.g.kind)).reduce((n, x) => n + x.circuits.length, 0);
  const [off, maybe] = [count(['off', 'offWithOther']), count(['mayStay'])];
  const isLoad = LOAD_KINDS.has(internal.elements.get(id)?.element.kind ?? '');
  const offText = off > 0 && (s.known > 0 ? t(s.known < s.total ? 'trace.countKwMin' : 'trace.countKw', { n: off, kw: ltr(kwText(s.kw)) }) : t('trace.count', { n: off }));
  const maybeText = maybe > 0 && t('trace.countMaybe', { n: maybe });
  const total =
    s.now !== 'live'
      ? t(s.now === 'open' ? 'trace.standsOpen' : 'trace.dead')
      : offText || maybeText
        ? t('trace.ifOpened', { what: [offText, maybeText].filter(Boolean).join(t('trace.semicolon')) })
        : s.elsewhere > 0
          ? t('trace.elsewhere', { n: s.elsewhere })
          : t(isLoad ? 'trace.endOfLine' : 'trace.nothingDrawn');
  const [beforeMaybe, afterMaybe] = maybeText ? total.split(maybeText) : [total];
  const totalLine = (
    <>
      {beforeMaybe}
      {maybeText && <b className="ole-feed-maybe">{maybeText}</b>}
      {afterMaybe}
    </>
  );
  const red = s.auto ? t('trace.auto') : null;
  const either = [...new Map([...s.incoming, ...s.outgoing].map((x) => [x.id, x])).values()];
  const names = (list: readonly OtherSupply[]) => listed(t, list.map(sourceName));
  /** What may hurt somebody, in amber under the total. */
  const mind = [
    ...(s.noSource && s.now !== 'dead' ? [t('trace.noSource')] : []),
    ...(s.openEnds.length ? [t('trace.openEnds', { n: s.openEnds.length, names: listed(t, s.openEnds.map(nameOf), t('trace.and')) })] : []),
    ...(s.now !== 'live' && either.length ? [t('trace.maybeLive', { names: names(either) })] : []),
    ...(s.now === 'live' && s.outgoing.length ? [t('trace.outgoing', { names: names(s.outgoing) })] : []),
  ];
  const incoming = s.now === 'live' && s.incoming.length ? [t('trace.incomingLive', { names: names(s.incoming) })] : [];
  const basis = [
    ...(s.elsewhere > 0 && (offText || maybeText) ? [t('trace.elsewhere', { n: s.elsewhere })] : []),
    ...(s.unset > 0 ? [t('trace.unsetCount', { n: s.unset })] : []),
    ...(s.unlinked > 0 ? [t('trace.unlinkedBoards', { n: s.unlinked })] : []),
    ...(s.ownSupply > 0 ? [t('trace.ownSupply', { n: s.ownSupply })] : []),
  ];
  const missing = [...s.mayStay, ...s.off, ...s.offWithOther].filter((x) => x.kw === undefined && !x.noLoad);
  const amount = (g: StopGroup) =>
    g.items.every((x) => x.noLoad)
      ? t('trace.noLoad')
      : g.known === 0
        ? t('trace.noPowerShort')
        : g.known < g.items.length
          ? t('trace.atLeast', { v: ltr(kwText(g.kw)) })
          : ltr(kwText(g.kw));

  if (row) {
    const cells = groups.flatMap(({ g, circuits }, i) => [
      ...(i > 0 && heading(groups[i - 1].g) === heading(g) ? [] : [heading(g)]),
      ...circuits.map((c) => ({ id: c.id, name: c.name, text: amount(c), tone: g.kind === 'mayStay' ? ('maybe' as const) : undefined, onPress: () => goTo(c.id) })),
    ]);
    return (
      <div className="ole-feed-peek">
        <ReadingOnly />
        <div className="sum">
          <p>
            {totalLine}
            {red && <b className="ole-feed-bad"> {red}</b>}
          </p>
          <Unfold />
        </div>
        <p className="ole-feed-maybe">{(mind.length ? mind : incoming).join(' ')}</p>
        {cells.length > 0 && (
          <Scroller>
            <Cells cells={cells}>{{}}</Cells>
          </Scroller>
        )}
      </div>
    );
  }
  const line = (g: StopGroup, note?: string) => {
    const far = g.sheets.filter((i) => i !== sheetOf(supplyIndex(diagram, internal), g.id)).map(sheetName);
    const sub = [...(note ? [amount(g)] : []), ...far, g.items.length > 1 && t('trace.loads', { n: g.items.length })].filter(Boolean).join(t('contacts.comma'));
    return (
      <li key={g.id}>
        <button type="button" onClick={() => goTo(g.id)}>
          <span dir="auto">{g.name}</span>
          <em>{note ?? amount(g)}</em>
          {sub && <small>{sub}</small>}
        </button>
      </li>
    );
  };
  const save = () => {
    const { projectName } = useHostActions.getState();
    const when = new Date().toLocaleString(useLocale.getState().locale, { dateStyle: 'medium', timeStyle: 'short' });
    const csv = affectedCsv(
      groups.map((x) => x.g),
      {
        above: [
          plainText(t('trace.notice')),
          t('trace.listTitle'),
          t('trace.listFor', { name: nameOf(id) }),
          ...(projectName ? [projectName] : []),
          when,
          total,
          ...(red ? [red] : []),
          ...mind,
          ...incoming,
          ...basis,
        ],
        head: [t('tbl.circuit'), t('circ.load'), t('sheet.name'), 'kW', t('trace.after')],
        said: (g) => (g.kind === 'mayStay' ? `${heading(g)}${t('handin.colon')}${why(g)}` : heading(g)),
        noPower: t('trace.noPowerShort'),
        noLoad: t('trace.noLoad'),
      },
      nameOf,
    );
    const file = `${t('trace.listTitle')} ${nameOf(id)}`.replace(/[\\/:*?"<>|]/g, '-');
    void saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${file}.csv`, 'text/csv');
  };
  return (
    <div className="ole-feed">
      {/* In sight however long the list is. */}
      <div className="ole-feed-stick">
        <ReadingOnly />
      </div>
      <p className="ole-feed-head">{totalLine}</p>
      {red && <p className="ole-feed-bad ole-feed-red">{red}</p>}
      {mind.map((x) => (
        <p key={x} className="ole-feed-maybe ole-feed-mind">
          {x}
        </p>
      ))}
      {groups.map(({ g, circuits }, i) => (
        <section key={i}>
          {(i === 0 || heading(groups[i - 1].g) !== heading(g)) && <h3 data-maybe={g.kind === 'mayStay' ? '' : undefined}>{heading(g)}</h3>}
          <ul className="ole-stops">{circuits.map((c) => line(c, g.kind === 'mayStay' ? why(g) : undefined))}</ul>
        </section>
      ))}
      <div className="ole-feed-part ole-feed-foot">
        {[...incoming, ...basis].map((x) => (
          <p key={x}>{x}</p>
        ))}
        {missing.length > 0 && !readOnly && (
          <p>
            {t('trace.noPower', { names: listed(t, missing.map((x) => x.name)) })}{' '}
            <button type="button" onClick={() => fillIn(missing[0].id)}>
              {t('trace.fill')}
            </button>
          </p>
        )}
        {!readOnly && (
          <button type="button" className="ole-b" onClick={save}>
            {t('trace.export')}
          </button>
        )}
      </div>
    </div>
  );
}

/** A row that goes on past the edge fades there, on the side where there is
 *  more. */
function Scroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const look = () => {
    const el = ref.current;
    if (!el) return;
    const at = Math.abs(el.scrollLeft);
    el.dataset.more = [at > 2 && 'start', at + el.clientWidth < el.scrollWidth - 2 && 'end'].filter(Boolean).join(' ');
  };
  useEffect(look);
  return (
    <div className="scroll" ref={ref} onScroll={look}>
      {children}
    </div>
  );
}

// ── the link, among the properties of the incoming device ───────────────

export function FedFromRow({ id, fedFrom }: { id: string; fedFrom: string }) {
  const t = useT();
  const sheetName = useSheetName(t);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  useEffect(() => usePickUpstream.getState().ask(null), [id]);
  const up = internal.elements.get(fedFrom)?.element;
  if (!up) return null;
  const at = internal.layout.get(fedFrom)?.at;
  const i = at ? sheetIndexAt(diagram.sheets, at) : -1;
  return (
    <div className="ole-fed-row">
      <span>{t('trace.fedBy')}</span>
      <button type="button" className="to" onClick={() => goTo(fedFrom)}>
        <bdi>{shownName(up)}</bdi> <small>{i >= 0 && sheetName(i)}</small>
      </button>
      <button
        type="button"
        onClick={() => {
          usePickUpstream.getState().ask(id);
          chooseCardTab(FROM_TAB, 'device');
        }}
      >
        {t('trace.change')}
      </button>
      <button type="button" onClick={() => linkUpstream(id, undefined)}>
        {t('trace.unlink')}
      </button>
    </div>
  );
}

// ── registration ────────────────────────────────────────────────────────

const PASSES = new Set(['transfer-switch', 'transformer-3w', 'autotransformer', 'continuation-in', 'continuation-out', 'busbar']);

/** Things of the power circuit; no relays, meters or earths beside it. */
function hasSupply({ kind, ids }: CardContext): boolean {
  const { diagram, internal } = useEditorStore.getState();
  if (isCircuitDiagram(diagram)) return false;
  if (kind === 'circuit' || kind === 'bus') return true;
  if (kind !== 'device') return false;
  const re = internal.elements.get(ids[0]);
  const k = re?.element.kind ?? '';
  return !!re && (LOAD_KINDS.has(k) || ORIGIN_KINDS.has(k) || k in SERIES_PINS || k in RATED_KINDS || PASSES.has(k) || !!re.libraryDef?.series);
}

const tab = (id: string, label: LocaleKey, order: number, Component: CardTab['Component']) =>
  registerCardTab({ id, label, order, when: hasSupply, Component });

/** Both tabs, for as long as the editor is on the page. */
export function useSupplyTabs(): void {
  useEffect(() => {
    const off = [tab(FROM_TAB, 'trace.from', 10, FedFrom), tab(FEEDS_TAB, 'trace.feeds', 20, Feeds)];
    return () => off.forEach((f) => f());
  }, []);
}
