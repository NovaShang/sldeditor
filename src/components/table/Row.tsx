/** One circuit. Drawn again only when something in it is different: there can be
 *  hundreds, and every key moves the cell one is in. */

import { memo, type RefObject } from 'react';
import { useT, type LocaleKey } from '../../i18n';
import { cn } from '../../lib/utils';
import { Sm } from '../shell/icons';
import { applyFix } from '../FixBar';
import { checkOf, columnName, type RowIssues } from './actions';
import { useRowFix } from './row-fixes';
import { CellInput, type CellOption, type Draft, type Editing } from './CellInput';
import type { Column, TableRow } from './cells';

export interface RowActions {
  /** False: this cell cannot be written over. */
  type: () => boolean;
  leave: () => void;
  pick: (text: string) => void;
  go: (row: TableRow) => void;
}

interface Props {
  row: TableRow;
  columns: readonly Column[];
  /** What the drawing check has to say (`RowIssues`), as text: the same one is
   *  no reason to draw the row again. */
  issues: string;
  /** Asked for from elsewhere. */
  goal: boolean;
  marked: boolean;
  fresh: boolean;
  /** The last of the new ones. */
  last: boolean;
  at: Column | null;
  /** Marked cells, by their places; -1 for none. */
  first: number;
  end: number;
  editing: Editing | null;
  wrong: string | null;
  options: readonly CellOption[];
  draft: RefObject<Draft>;
  readOnly: boolean;
  on: RowActions;
}

const NUMERIC: ReadonlySet<Column> = new Set<Column>(['power', 'demand', 'length']);
const FIGURE: ReadonlySet<Column> = new Set<Column>([...NUMERIC, 'current', 'ampacity', 'drop', 'limit']);

const signatures = new WeakMap<TableRow, string>();
/** Everything of a row that is to be seen. */
const signature = (r: TableRow): string => {
  let s = signatures.get(r);
  if (s === undefined) signatures.set(r, (s = JSON.stringify([r.id, r.cells, [...r.open], [...r.auto], r.lacks, r.standard, r.wrong, r.accepted, r.unchecked])));
  return s;
};

export const Row = memo(DrawnRow, (a, b) =>
  (Object.keys(b) as (keyof Props)[]).every((k) => a[k] === b[k] || (k === 'row' && signature(a.row) === signature(b.row))),
);

function DrawnRow({ row, columns, issues, goal, marked, fresh, last, at, first, end, editing, wrong, options, draft, readOnly, on }: Props) {
  const t = useT();
  const check = checkOf(t, row, JSON.parse(issues) as RowIssues | null);
  const fix = useRowFix(row, check.fixable && !readOnly);
  const titleOf = (c: Column): string | undefined => {
    const lack = row.lacks[c];
    if (c === 'check') return check.text || undefined;
    if (lack === 'noUse') return undefined;
    if (lack) return t(lack === 'noLoad' ? 'trace.noLoad' : (`tbl.lacks.${lack}` as LocaleKey));
    if (row.auto.has(c)) return t('feed.auto');
    if (c === 'current' || c === 'ampacity' || c === 'drop' || c === 'limit') return row.standard && t('feed.estimate', { standard: row.standard });
    return undefined;
  };
  return (
    <tr
      data-row={row.id}
      data-here={(at !== null && !readOnly) || undefined}
      data-on={goal || undefined}
      data-new={fresh || undefined}
      data-new-last={last || undefined}
      aria-selected={marked || undefined}
      tabIndex={readOnly ? 0 : undefined}
      onClick={readOnly ? () => on.go(row) : undefined}
      onKeyDown={readOnly ? (e) => e.key === 'Enter' && on.go(row) : undefined}
    >
      {columns.map((c, i) => {
        const here = at === c;
        const value = c === 'check' ? '' : row.cells[c];
        return (
          <td
            key={c}
            data-col={c}
            data-at={here ? '' : undefined}
            data-edit={(here && !!editing) || undefined}
            data-wrong={(here && !!wrong) || undefined}
            data-in={i >= first && i <= end ? '' : undefined}
            title={titleOf(c)}
            className={cn(FIGURE.has(c) && 'n', c === 'check' && (check.bad ? 'bad' : 'ok'), row.red.has(c) && (!row.accepted || c === 'demand') && 'bad')}
          >
            {c === 'check' ? (
              <span className="fault">
                <bdi>{check.short}</bdi>
                {fix && !readOnly && (
                  <button type="button" tabIndex={-1} title={fix.change} onClick={() => applyFix(fix)}>
                    {fix.label}
                  </button>
                )}
                {check.more > 0 && <small>{t('fault.more', { n: check.more })}</small>}
              </span>
            ) : FIGURE.has(c) || c === 'breaker' || c === 'cable' || c === 'rcd' ? <bdi dir="ltr">{value}</bdi> : <bdi>{value}</bdi>}
            {i === 0 && !readOnly && (
              <button type="button" className="go" tabIndex={-1} aria-label={`${row.cells.name} ${t('tbl.go')}`} title={t('tbl.go')} onClick={() => on.go(row)}>
                <Sm name="go" />
              </button>
            )}
            {here && !readOnly && (
              <CellInput
                key={c}
                value={c === 'check' ? '' : row.cells[c]}
                label={`${row.cells.name} ${columnName(c)}`}
                editing={editing}
                draft={draft}
                options={options}
                numeric={NUMERIC.has(c)}
                wrong={wrong}
                onType={on.type}
                onLeave={on.leave}
                onPick={on.pick}
              />
            )}
          </td>
        );
      })}
    </tr>
  );
}
