/** Before a list becomes circuits: the columns and cells nobody understood, to
 *  be decided. What is left as it is here is left out, and that is said. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePhoneShell } from '../../hooks/use-phone';
import { useEditorStore } from '../../store';
import { useT } from '../../i18n';
import { decimalText } from '../../i18n/number';
import { plainText } from '../../lib/cell-text';
import { cn, sentences } from '../../lib/utils';
import { eachBy, isAside, otherTotal, spreadCounts, type ColumnDoubt, type Doubt, type Each, type PastedRow, type PasteColumn, type PasteField } from '../../lib/table-paste';
import { sameKw } from '../../lib/paste-parts';
import { RoomWays } from '../feeder/RoomWays';
import { useTableView, type Ask } from '../../store/table-view';
import { busbarNames, isOff, mustDecide, rowsOfAsk, takeAsk } from './actions';

/** In the order of the list to choose from. */
const FIELDS: readonly PasteField[] = [
  'load', 'power', 'powerW', 'powerMixed', 'powerKVA', 'powerVA', 'hp', 'powerAll', 'powerAllW', 'count', 'demand',
  'phase', 'phaseLine', 'phaseCount', 'poles', 'volts', 'breaker', 'curve', 'rcd', 'cable', 'cableType', 'cores', 'earth', 'length', 'feet', 'name', 'board',
];
const POWERS: ReadonlySet<PasteField> = new Set<PasteField>(['power', 'powerW', 'powerMixed', 'powerKVA', 'powerVA', 'hp', 'powerAll', 'powerAllW']);

export function fieldName(t: ReturnType<typeof useT>, f: PasteField): string {
  switch (f) {
    case 'name': return t('tbl.circuit');
    case 'load': return t('circ.load');
    case 'board': return t('tbl.as.board');
    case 'power': return `${t('circ.power')} kW`;
    case 'powerW': return `${t('circ.power')} W`;
    case 'hp': return `${t('circ.power')} hp`;
    case 'powerVA': return `${t('circ.power')} VA`;
    case 'powerKVA': return `${t('circ.power')} kVA`;
    case 'powerMixed': return `${t('circ.power')}${t('feed.sep')}${t('tbl.as.mixed')}`;
    case 'powerAllW': return `${t('tbl.as.powerAll')} W`;
    case 'phaseLine': return t('tbl.as.phaseLine');
    case 'phaseCount': return t('tbl.as.phaseCount');
    case 'poles': return t('tbl.as.poles');
    case 'powerAll': return `${t('tbl.as.powerAll')} kW`;
    case 'count': return t('tbl.as.count');
    case 'demand': return t('tbl.demand');
    case 'phase': return t('circ.phase');
    case 'volts': return t('tbl.as.volts');
    case 'breaker': return t('circ.breaker');
    case 'curve': return t('tbl.as.curve');
    case 'cores': return t('tbl.as.cores');
    case 'powerA': return `${t('circ.power')} L1`;
    case 'powerB': return `${t('circ.power')} L2`;
    case 'powerC': return `${t('circ.power')} L3`;
    case 'power3': return `${t('circ.power')} L1+L2+L3`;
    case 'onA': return `${t('circ.phase')} L1`;
    case 'onB': return `${t('circ.phase')} L2`;
    case 'onC': return `${t('circ.phase')} L3`;
    case 'earth': return t('tbl.as.earth');
    case 'rcd': return t('tbl.rcd');
    case 'cable': return t('circ.cable');
    case 'cableType': return t('feed.cableType');
    case 'length': return `${t('circ.length')} m`;
    case 'feet': return `${t('circ.length')} ft`;
    default: return t('tbl.as.none');
  }
}

const WHY_COLUMN = { header: 'tbl.why.header', unit: 'tbl.why.unit', calc: 'tbl.why.calc', phase: 'tbl.why.phase' } as const satisfies Record<ColumnDoubt, string>;
/** "1,500" on its own: thousands, or a decimal. */
const THREE = /(?<!\d)\d{1,3}[.,]\d{3}(?!\d)/;
const IS = { heading: 'tbl.is.heading', section: 'tbl.is.section', total: 'tbl.is.total', below: 'tbl.is.below', nameless: 'tbl.is.nameless', empty: 'tbl.is.empty' } as const;

export function PasteCheck({ ask, buses }: { ask: Ask; buses: readonly { id: string; name: string }[] }) {
  const t = useT();
  const phone = usePhoneShell();
  const { table, off } = ask;
  const on = ask.on ?? [];
  // The busbar it was meant for may be gone by now.
  const busId = ask.busId && buses.some((b) => b.id === ask.busId) ? ask.busId : undefined;
  const { said, room } = useTableView();
  const set = (more: Partial<Ask>) => useTableView.setState({ ask: { ...ask, ...more }, said: null, room: [] });
  const close = () => useTableView.setState({ ask: null, said: null, room: [] });
  // The drawing may change meanwhile: another voltage, a busbar less.
  const diagram = useEditorStore((s) => s.diagram);
  // Another drawing, and another answer to whether it fits.
  const refusedOn = useRef(diagram);
  useEffect(() => {
    if (refusedOn.current === diagram) return;
    refusedOn.current = diagram;
    useTableView.setState({ said: null, room: [] });
  }, [diagram]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { rows, to, boards } = useMemo(() => rowsOfAsk({ table, busId: busId ?? buses[0]?.id, boards: ask.boards }), [diagram, table, busId, buses, ask.boards]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const everywhere = useMemo(() => (boards.length ? busbarNames() : []), [diagram, boards]);
  const isOut = (r: PastedRow) => isOff(ask, r) || to[r.at] === null;
  const kept = rows.filter((r) => !isOut(r));
  // Rows of a board nobody knows yet, and rows that name none.
  const homeless = kept.some((r) => r.board && !to[r.at]);
  const loose = !boards.length || kept.some((r) => !r.board);
  /** Undefined: it is to be said what several of one thing are. */
  const each = ask.each ?? eachBy(table, kept);
  const adds = spreadCounts(kept, each ?? 'each');
  const n = adds.length;
  const several = kept.some((r) => r.count > 1);
  // Where the power is that of all of them, a share of it is all there is.
  const shares = kept.some((r) => r.count > 1 && r.circuit.kw !== undefined && r.allKw === undefined);
  const must = mustDecide(kept);
  const blocked = !n || homeless || must || !each || (loose && !busId && (buses.length !== 1 || !!ask.busId));
  const asked = kept.some((r) => r.doubts.some((d) => !d.used && !d.must));
  const lost = table.columns.some((c) => !c.sure);
  // On a phone it takes the whole screen, over the chat.
  const ref = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const here = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !el.open) {
      if (el.showModal) el.showModal();
      else el.setAttribute('open', '');
    }
    // The first thing that is asked may be a few columns away.
    const [box, first] = [grid.current, grid.current?.querySelector('[data-lost]')];
    if (!box || !first) return;
    const [a, b] = [box.getBoundingClientRect(), first.getBoundingClientRect()];
    if (b.left < a.left || b.right > a.right) box.scrollLeft += b.left + b.width / 2 - (a.left + a.width / 2);
  }, [phone]);
  // Enter takes a list there is nothing to ask about; else one starts with what
  // is asked.
  useEffect(() => {
    const box = here.current ?? ref.current;
    const go = box?.querySelector<HTMLButtonElement>('.do .p');
    const asks = go?.disabled ? (box?.querySelector<HTMLElement>('td [data-open], [data-open], [data-ask]') ?? box) : go;
    if (here.current) here.current.scrollIntoView?.({ block: 'nearest' });
    if (go?.disabled) asks?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    // A field in hand would bring up the keyboard over all of it.
    (phone && go?.disabled ? box : asks)?.focus({ preventScroll: true });
  }, [phone]);
  /** Cells one has been in keep their field: it does not go while one types. */
  const [mended, setMended] = useState<ReadonlySet<string>>(new Set());

  const column = (i: number, more: Partial<PasteColumn>) =>
    set({
      table: {
        ...table,
        // One column for each: the other one that was it is nothing any more.
        columns: table.columns.map((c, k) =>
          k === i ? { ...c, ...more } : more.field && more.field !== 'other' && c.field === more.field ? { title: c.title, field: 'unknown', sure: false, why: 'header' } : c,
        ),
      },
    });
  const okWithout = (key: string) => table.ok?.filter((x) => x !== key);
  const write = (at: number, i: number, text: string) =>
    set({ table: { ...table, ok: okWithout(`${at}.${i}`), rows: table.rows.map((r, k) => (k === at ? r.map((c, j) => (j === i ? text : c)) : r)) } });
  /** They look wrong and are right. */
  const fine = (keys: readonly string[]) => set({ table: { ...table, ok: [...(table.ok ?? []), ...keys] } });
  const use = (at: number, yes: boolean) => {
    const [offs, ons] = [off.filter((x) => x !== at), on.filter((x) => x !== at)];
    set({ off: yes ? offs : [...offs, at], on: yes && isAside(rows[at]) ? [...ons, at] : ons });
  };
  const isolate = (s: string) => `\u2068${s}\u2069`;
  /** What is still open: columns, then cells, then boards. */
  const open = [
    ...table.columns.flatMap((c, i) => (c.sure ? [] : [{ key: `c${i}`, where: t('tbl.ask.inCol', { name: isolate(c.title || String(i + 1)) }) }])),
    ...kept.flatMap((r) => r.doubts.flatMap((d) => (d.used && !d.must ? [] : [{ key: `${r.at}.${d.col}`, where: t('tbl.ask.inRow', { n: r.at + 1 }) }]))),
    ...(each ? [] : [{ key: 'each', where: t('tbl.ask.inCol', { name: isolate(table.columns.find((c) => c.field === 'count')?.title ?? '') }) }]),
    ...boards.flatMap((b, i) => (b.to === undefined && kept.some((r) => r.board === b.name) ? [{ key: `b${i}`, where: isolate(b.name) }] : [])),
  ];
  /** What stays empty: a board has to be decided. */
  const leaves = table.columns.filter((c) => !c.sure).length + kept.reduce((sum, r) => sum + r.doubts.filter((d) => !d.used && !d.must).length, 0);
  /** Those that only wait for a yes. */
  const waiting = kept.flatMap((r) => r.doubts.flatMap((d) => (d.must && d.why !== 'mixed' && d.why !== 'parts' ? [`${r.at}.${d.col}`] : [])));
  const asOpen = useRef<string | null>(null);
  /** To the next of them, on from the one it was at. */
  const goOn = () => {
    const next = open[(open.findIndex((o) => o.key === asOpen.current) + 1) % open.length];
    if (!next) return;
    asOpen.current = next.key;
    const el = (here.current ?? ref.current)?.querySelector<HTMLElement>(`[data-open="${next.key}"]`);
    el?.scrollIntoView?.({ block: 'center', inline: 'center' });
    el?.focus({ preventScroll: true });
  };
  const plainKw = (kw: number) => decimalText(String(Number(kw.toPrecision(5))));
  /** What is about to come, to be held against the list. */
  const threes = adds.filter((r) => r.asThree && !r.circuit.phases).length;
  const powers = adds.flatMap((r) => (r.circuit.kw === undefined ? [] : [{ kw: r.circuit.kw, name: r.circuit.name ?? r.tag ?? String(r.at + 1) }]));
  const largest = powers.reduce<(typeof powers)[number] | undefined>((a, b) => (a && a.kw >= b.kw ? a : b), undefined);
  const total = powers.reduce((a, b) => a + b.kw, 0);
  const says = [
    n === 1 ? t('tbl.adds.one') : t('tbl.adds.n', { n }),
    powers.length > 0 && t('tbl.adds.kw', { kw: isolate(plainKw(total)) }),
    n > 1 && largest && t('tbl.adds.max', { name: isolate(largest.name), kw: isolate(plainKw(largest.kw)) }),
    threes > 0 && t('tbl.adds.three', { n: threes }),
    n > powers.length && t('tbl.adds.none', { k: n - powers.length }),
  ].filter(Boolean).join(t('feed.sep'));
  const theirs = otherTotal(rows, adds);
  /** What a line is that is no circuit. */
  const isWhat = (r: PastedRow): string => {
    if (r.is === 'circuit') return '';
    if (r.is !== 'section' || r.parts === undefined || r.circuit.kw === undefined) return t(IS[r.is]);
    return sameKw(r.circuit.kw * r.count, r.parts) ? t('tbl.is.sum') : t('tbl.is.sumNot', { kw: isolate(plainKw(r.parts)) });
  };
  const holdsData = (i: number) => table.rows.some((r, k) => /[^\s\-–—_/\\.·]/.test(r[i] ?? '') && !isOut(rows[k]) && plainText(r[i]) !== String(k + 1));
  const kwOf = (r: PastedRow) => String(Number((r.circuit.kw ?? 0).toPrecision(4)));
  const why = (d: Doubt, r: PastedRow): string => {
    switch (d.why) {
      case 'two': return t('tbl.why.two', { a: isolate(d.either![0]), b: isolate(d.either![1]) });
      case 'size': return t('tbl.why.size', { kw: isolate(String(d.kw)) });
      case 'unit': return t('tbl.why.cellUnit', { kw: isolate(kwOf(r)) });
      case 'against': return t('tbl.why.against');
      case 'poles': return t('tbl.why.poles');
      case 'lines': return t('tbl.why.lines');
      case 'odd': return t('tbl.why.odd');
      case 'mixed': return t('tbl.why.mixed');
      case 'single': return t('tbl.why.single', { kw: isolate(plainKw(d.kw!)) });
      case 'far': return t('tbl.why.far');
      case 'parts': return d.kw === undefined ? t('tbl.why.under') : t('tbl.why.parts', { kw: isolate(plainKw(d.kw)) });
      case 'cores': return d.kw === 3 ? t('tbl.why.cores3') : t('tbl.why.cores', { n: d.kw! });
      case 'three': return t('tbl.why.three');
      case 'one': return t('tbl.why.one');
      case 'rcbo': return t('tbl.why.rcbo', { a: isolate(d.either![0]) });
      case 'part': return t('tbl.why.part', { a: isolate(d.either![0]), b: isolate(d.either![1]) });
      case 'round': return t('tbl.why.round', { d: isolate(d.either![0]), a: isolate(d.either![1]) });
      default: return t('tbl.why.unread');
    }
  };
  /** What a column of powers gives, where it is not plainly in kilowatts. */
  const shows = table.columns.map((c, i) => POWERS.has(c.field) && c.sure && (c.field !== 'power' || !!c.picked || !!c.three || rows.some((r) => r.doubts.some((d) => d.col === i && d.why !== 'unread'))));
  /** Kilowatts nobody wrote. */
  const bare = (c: PasteColumn, i: number) => c.field === 'power' && !c.unit && !c.picked && !table.own && table.rows.some((r) => /^[\d.,\s]+$/.test(plainText(r[i] ?? '')) && /\d/.test(r[i]));
  const twos = table.columns.map((c, i) => {
    const either = rows.flatMap((r) => r.doubts).find((d) => d.col === i && d.why === 'two')?.either;
    const sample = c.three || either ? table.rows.map((r) => THREE.exec(plainText(r[i] ?? ''))?.[0]).find(Boolean) : undefined;
    return sample ? { sample, group: sample.replace(/[.,]/, ''), decimal: String(Number(sample.replace(',', '.'))) } : null;
  });

  const body = (
    <>
      <h3>{t(open.length ? 'tbl.ask' : 'tbl.ask.look')}</h3>
      {open.length > 0 && <p>{sentences([lost && t('tbl.ask.columns'), asked && t('tbl.ask.cells'), must && t('tbl.ask.must')])}</p>}
      <div className="tb" ref={grid}>
        <table>
          <thead>
            <tr>
              <th aria-label={t('tbl.ask.use')} />
              {table.columns.map((c, i) => (
                <th key={i} data-lost={c.sure ? undefined : ''}>
                  <span dir="auto">{c.title || '\u00a0'}</span>
                  <select
                    className="ole-fi"
                    aria-label={c.title || String(i + 1)}
                    aria-invalid={c.sure ? undefined : true}
                    data-open={c.sure ? undefined : `c${i}`}
                    value={c.field}
                    onChange={(e) => column(i, { field: e.target.value as PasteField, sure: true, picked: true })}
                  >
                    {c.field === 'unknown' && <option value="unknown">{t('tbl.as.what')}</option>}
                    {FIELDS.map((f) => (
                      <option key={f} value={f}>
                        {fieldName(t, f)}
                      </option>
                    ))}
                    {c.field !== 'unknown' && c.field !== 'other' && !FIELDS.includes(c.field) && <option value={c.field}>{fieldName(t, c.field)}</option>}
                    <option value="other">{fieldName(t, 'other')}</option>
                  </select>
                  {!c.sure ? (
                    <small>{t(WHY_COLUMN[c.why ?? 'header'])}</small>
                  ) : bare(c, i) && !rows.some((r) => r.doubts.some((d) => d.col === i && d.why === 'mixed')) ? (
                    <small>{t('tbl.why.noUnit')}</small>
                  ) : c.field === 'other' ? (
                    !c.picked && !table.own && holdsData(i) && <small data-idle="">{t('tbl.why.unused')}</small>
                  ) : (
                    c.loose && !c.picked && <small>{t('tbl.why.guess')}</small>
                  )}
                  {twos[i] && (
                    <label className="three">
                      {t('tbl.ask.three', { text: isolate(twos[i].sample) })}
                      <select className="ole-fi" aria-invalid={c.three ? undefined : true} value={c.three ?? ''} onChange={(e) => column(i, { three: e.target.value as 'group' | 'decimal' })}>
                        {!c.three && <option value="">?</option>}
                        <option value="group">{twos[i].group}</option>
                        <option value="decimal">{twos[i].decimal}</option>
                      </select>
                    </label>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const out = isOut(r);
              return (
                <tr key={r.at} data-off={out ? '' : undefined}>
                  <td>
                    <label>
                      <input
                        type="checkbox"
                        checked={!out}
                        disabled={to[r.at] === null}
                        aria-label={`${t('tbl.ask.use')} ${r.at + 1}`}
                        onChange={() => use(r.at, out)}
                      />
                      <span aria-hidden>{r.at + 1}</span>
                      {r.is !== 'circuit' && <small>{isWhat(r)}</small>}
                    </label>
                  </td>
                  {table.rows[r.at].map((c, i) => {
                    const doubt = out ? undefined : r.doubts.find((d) => d.col === i);
                    const key = `${r.at}.${i}`;
                    return (
                      <td key={i} data-lost={doubt && !doubt.used && !doubt.must ? '' : undefined} data-must={doubt?.must ? '' : undefined} data-idle={['other', 'unknown'].includes(table.columns[i].field) ? '' : undefined}>
                        {doubt || (mended.has(key) && !out) ? (
                          <input
                            className="ole-fi"
                            dir="auto"
                            value={c}
                            size={Math.max(4, Math.min(24, c.length + 1))}
                            aria-label={`${r.circuit.name ?? r.at + 1} ${table.columns[i].title}`}
                            aria-invalid={doubt && (!doubt.used || doubt.must) ? true : undefined}
                            data-open={doubt && (!doubt.used || doubt.must) ? key : undefined}
                            aria-describedby={doubt ? `why-${key}` : undefined}
                            onFocus={() => setMended((s) => new Set([...s, key]))}
                            onChange={(e) => write(r.at, i, e.target.value)}
                          />
                        ) : (
                          <bdi>{c}</bdi>
                        )}
                        {doubt ? (
                          <>
                            <small id={`why-${key}`}>{why(doubt, r)}</small>
                            {doubt.must && (
                              <span className="yes">
                                {doubt.why === 'mixed' ? (
                                  doubt.either!.map((x) => (
                                    <button key={x} type="button" className="ole-b" onClick={() => write(r.at, i, x)}>
                                      <bdi dir="ltr">{x}</bdi>
                                    </button>
                                  ))
                                ) : (
                                  <button type="button" className="ole-b" onClick={() => fine([key])}>
                                    {t('tbl.ask.yes')}
                                  </button>
                                )}
                                {doubt.why === 'parts' ? (
                                  <button type="button" className="ole-b" onClick={() => use(r.at, false)}>
                                    {t('tbl.ask.no')}
                                  </button>
                                ) : (
                                  <button type="button" className="ole-b" onClick={() => write(r.at, i, '')}>
                                    {t('tbl.ask.empty')}
                                  </button>
                                )}
                              </span>
                            )}
                          </>
                        ) : (
                          shows[i] && !out && c && r.circuit.kw !== undefined && (
                            <small>
                              <bdi dir="ltr">{`${kwOf(r)} kW`}</bdi>
                            </small>
                          )
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {boards.length > 0 && (
        <fieldset className="on">
          <legend>{t('tbl.ask.boards')}</legend>
          {boards.map((b, i) => (
            <label key={b.name} data-lost={b.to === undefined ? '' : undefined}>
              <bdi>{b.name}</bdi>
              <select
                className="ole-fi"
                aria-invalid={b.to === undefined ? true : undefined}
                data-open={b.to === undefined ? `b${i}` : undefined}
                value={b.to === null ? '-' : (b.to ?? '')}
                onChange={(e) => set({ boards: { ...ask.boards, [b.name]: e.target.value === '-' ? null : e.target.value } })}
              >
                {b.to === undefined && <option value="">{t('tbl.ask.where')}</option>}
                {everywhere.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.text}
                  </option>
                ))}
                <option value="-">{t('tbl.ask.leave')}</option>
              </select>
            </label>
          ))}
        </fieldset>
      )}
      {open.length > 0 && (
        <p className="left" role="status">
          <span>{t(open.length === 1 ? 'tbl.ask.openOne' : 'tbl.ask.open', { n: open.length, where: open[0].where })}</span>
          <button type="button" onClick={goOn}>
            {t(open.length === 1 ? 'tbl.ask.show' : 'tbl.ask.next')}
          </button>
          {waiting.length > 2 && (
            <button type="button" onClick={() => fine(waiting)}>
              {t('tbl.ask.allYes', { n: waiting.length })}
            </button>
          )}
        </p>
      )}
      {n > 0 && (
        <p className="adds" aria-live="polite">
          <span>{says}</span>
          {theirs && <strong>{t('tbl.adds.total', { sum: isolate(`${plainKw(theirs.value)} ${theirs.va ? 'kVA' : 'kW'}`) })}</strong>}
        </p>
      )}
      {said && (
        <p className="said" role="alert">
          {said}
          <RoomWays acts={room} lead />
        </p>
      )}
      <div className="do">
        {several && (
          <label>
            {t('tbl.ask.count')}
            <select className="ole-fi" value={each ?? ''} aria-invalid={each ? undefined : true} data-open={each ? undefined : 'each'} onChange={(e) => set({ each: e.target.value as Each })}>
              {!each && <option value="">{t('tbl.ask.whatEach')}</option>}
              <option value="each">{t('tbl.ask.each')}</option>
              {shares && <option value="split">{t('tbl.ask.split')}</option>}
              <option value="one">{t('tbl.ask.one')}</option>
              {shares && <option value="all">{t('tbl.ask.all')}</option>}
            </select>
          </label>
        )}
        {loose && (buses.length > 1 || !!ask.busId !== !!busId) && (
          <label>
            {t('feed.on')}
            <select className="ole-fi" data-ask={busId ? undefined : ''} value={busId ?? ''} onChange={(e) => set({ busId: e.target.value })}>
              {!busId && <option value="">{t('tbl.as.what')}</option>}
              {buses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className={room.length ? 'ole-b' : 'ole-b p'} disabled={blocked || !!said} onClick={() => takeAsk({ ...ask, busId: busId ?? buses[0]?.id })}>
          {n === 1 ? t('tbl.ask.goOne') : t('tbl.ask.go', { n })}
          {leaves > 0 && t('feed.sep') + t('tbl.ask.leaves', { k: leaves })}
        </button>
        <button type="button" className="ole-b" onClick={close}>
          {t('ctx.cancel')}
        </button>
      </div>
    </>
  );
  return phone ? (
    <dialog ref={ref} tabIndex={-1} className={cn('ole-paste', 'full')} aria-label={t('tbl.ask')} onCancel={close}>
      {body}
    </dialog>
  ) : (
    <section ref={here} className="ole-paste" tabIndex={-1} aria-label={t('tbl.ask')} onKeyDown={(e) => e.key === 'Escape' && close()}>
      {body}
    </section>
  );
}
