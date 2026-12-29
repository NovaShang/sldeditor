/** The card of what is marked in the table: one circuit as on the drawing,
 *  several with the fields they share, where one entry is for all of them. */

import { useMemo } from 'react';
import { useT } from '../../i18n';
import { decimalText } from '../../i18n/number';
import { cableSections, ratingsFor } from '../../lib/sizing';
import { useEditorStore } from '../../store';
import { useTableView } from '../../store/table-view';
import { CircuitCard } from '../shell/CircuitCard';
import { phaseChoices } from '../shell/circuit-facts';
import { Choice, Short } from '../shell/ShortFields';
import { columnName, COLUMN_UNIT, refusals, rowsNow, say, writeCells } from './actions';
import type { Column, TableRow } from './cells';
import { phaseCell, residualOptions } from './options';

export function RowsCard({ ids }: { ids: readonly string[] }) {
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const { rows, circuits } = rowsNow(diagram, internal);
  const mine = rows.filter((r) => ids.includes(r.id));
  if (mine.length === 1) return <CircuitCard key={mine[0].id} circuit={circuits.find((c) => c.id === mine[0].id)!} />;
  return mine.length ? <Several rows={mine} /> : null;
}

function Several({ rows }: { rows: readonly TableRow[] }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const standard = diagram.meta?.symbolStandard;
  const mixed = t('props.mixed');
  const phases = useMemo(() => {
    const first = rows.find((r) => r.open.has('phase'));
    return (first && phaseChoices(diagram, internal, first.circuit).choices) ?? [];
  }, [diagram, internal, rows]);

  const write = (col: Column, text: string) => {
    const refused = writeCells(rows.filter((r) => r.open.has(col)).map((r) => ({ id: r.id, col, text })));
    say(refusals(refused));
    return refused.length ? false : undefined;
  };
  const has = (col: Column) => rows.some((r) => r.open.has(col));
  /** What they all have; null when they differ. */
  const common = (col: Exclude<Column, 'check'>) => {
    const values = rows.filter((r) => r.open.has(col)).map((r) => r.cells[col]);
    return values.every((v) => v === values[0]) ? (values[0] ?? '') : null;
  };
  const label = (col: Column) => [columnName(col), COLUMN_UNIT[col]].filter(Boolean).join(' ');
  const typed = (col: 'power' | 'demand' | 'length') => {
    if (!has(col)) return null;
    const v = common(col);
    return <Short key={`${col}${rows.length}`} label={label(col)} value={v ?? ''} placeholder={v === null ? mixed : ''} numeric onCommit={(x) => write(col, x)} />;
  };
  const picked = (col: 'phase' | 'breaker' | 'rcd' | 'cable', options: readonly { value: string; label: string }[], auto: boolean) => {
    if (!has(col)) return null;
    const open = rows.filter((r) => r.open.has(col));
    const allAuto = auto && open.every((r) => r.auto.has(col));
    const v = common(col);
    const manual = v !== null && open.every((r) => !r.auto.has(col));
    return (
      <Choice
        label={label(col)}
        value={allAuto ? null : manual || !auto ? (v ?? mixed) : mixed}
        auto={auto ? t('feed.auto') : undefined}
        options={options}
        other={col === 'phase' ? undefined : manual ? v! : ''}
        disabled={readOnly}
        onAuto={() => write(col, '')}
        onPick={(x) => write(col, x)}
      />
    );
  };
  const known = rows.filter((r) => r.kw !== undefined);
  const kw = decimalText(String(Number(known.reduce((n, r) => n + r.kw!, 0).toFixed(2))));
  // The table's own words for what is there: "C16".
  const ratings = ratingsFor(standard).map((n) => ({ value: String(n), label: String(n) }));
  return (
    <div className="ole-rows">
      {typed('power')}
      {typed('demand')}
      {picked('phase', phases.map((x) => ({ value: phaseCell(t, x.key), label: phaseCell(t, x.key) })), false)}
      {picked('rcd', [{ value: t('circ.rcdNone'), label: t('circ.rcdNone') }, ...residualOptions(standard).map((x) => ({ value: x, label: `\u2066${x}\u2069` }))], false)}
      {picked('breaker', ratings, true)}
      {picked('cable', cableSections(standard).map((s) => ({ value: s, label: s })), true)}
      {typed('length')}
      <div className="row c first">
        <span>{t('tbl.all')}</span>
        <bdi dir="ltr">{known.length ? `${kw} kW` : ''}</bdi>
      </div>
      {known.length < rows.length && <p className="how">{t('tbl.without', { k: rows.length - known.length })}</p>}
    </div>
  );
}

/** Closed: nothing is marked any more, and one stays in the cell one is in. */
export const unmark = (): void => useTableView.setState((s) => ({ rows: [], from: s.at }));
