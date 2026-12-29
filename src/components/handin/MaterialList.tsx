/**
 * The material list in the window beside the drawing: counted from it, follows
 * it. A press on a line lights up all it counts. As a table for a spreadsheet,
 * or to be pasted.
 */

import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { showAll } from '../../canvas/reveal';
import { usePhoneShell } from '../../hooks/use-phone';
import { useNotice } from '../../hooks/use-notice';
import { libText } from '../../i18n/library';
import { withoutLetters } from '../../lib/part-name';
import { t as translate, useLocale, useT, type LocaleKey } from '../../i18n';
import { numberText } from '../../i18n/number';
import type { InternalModel } from '../../compiler/internal-model';
import { tableFormat, toCsv, toHtml, toTabs, type Cell } from '../../lib/csv';
import { saveFile } from '../../lib/file-saver';
import { MATERIAL_GROUPS, materialList, type MaterialRow } from '../../lib/material-list';
import { useEditorStore } from '../../store';
import { useHighlight } from '../../store/highlight';
import { useSideWindow } from '../../store/side-window';
import { Sm } from '../shell/icons';

const ID = 'materials';

type T = (key: LocaleKey, params?: Record<string, string | number>) => string;

/** Between names. */
const listSign = (t: T) => t('contacts.comma').replace('，', '、');

function rowsNow(): MaterialRow[] {
  const { diagram, internal } = useEditorStore.getState();
  return materialList(diagram, internal);
}

export function materialName(t: T, m: InternalModel, { kind }: MaterialRow): string {
  if (kind === 'relay') return t('handin.relay');
  if (kind === 'bus') return t('health.bus');
  if (kind === 'cable') return t('circ.cable');
  if (kind === 'enclosure') return t('handin.group.case');
  // The same word as in the editor.
  return withoutLetters(libText(`${kind}.name`, m.library.get(kind)?.name ?? kind));
}

/** A cable by its metres; one of which no length is known by its runs. */
const amountOf = (t: T, r: MaterialRow): { n: number; unit: string; note?: string } => {
  if (r.meters === undefined) return { n: r.count, unit: t('handin.unit.pcs') };
  if (r.noLength === r.count) return { n: r.count, unit: t('handin.unit.run'), note: t('handin.noneLength') };
  return { n: r.meters, unit: t('handin.unit.m'), ...(r.noLength ? { note: t('handin.someLength', { n: r.noLength }) } : {}) };
};

/** How it was counted, where that is not plain from the drawing. */
const remarks = (t: T, r: MaterialRow): string[] => [
  ...(r.places ? [t(r.count === 1 ? 'handin.places' : 'handin.placesAll', { n: r.places })] : []),
  ...(r.noSize ? [t('handin.noSection')] : []),
  ...(r.bothSides ? [t('handin.bothSides')] : []),
  ...(r.coresOpen ? [t('handin.coresOpen')] : []),
];

const COLORS = ['red', 'green', 'yellow', 'blue', 'white', 'amber', 'orange'] as const;
/** Its ratings, and the colour of a lamp in words. */
export function materialSpec(t: T, { spec, color }: MaterialRow): string {
  const known = COLORS.find((c) => c === color);
  return [spec, known ? t(`handin.color.${known}`) : color].filter(Boolean).join(' ');
}

/** With its headings, for a spreadsheet. */
export function materialTable(t: T, m: InternalModel, rows: readonly MaterialRow[]): Cell[][] {
  const head = (['group', 'item', 'spec', 'qty', 'unit', 'where', 'note'] as const).map((c) => t(`handin.col.${c}`));
  return [
    head,
    ...rows.map((r): Cell[] => {
      const { n, unit, note } = amountOf(t, r);
      return [t(`handin.group.${r.group}`), materialName(t, m, r), materialSpec(t, r), n, unit, r.names.join(listSign(t)), [note, ...remarks(t, r)].filter(Boolean).join(t('contacts.comma')) || undefined];
    }),
  ];
}

const useLine = create<{ key: string | null; text: string }>(() => ({ key: null, text: '' }));

interface Options {
  /** File name without its ending; the title of the list is put to it. */
  fileName?: string;
}
let options: Options = {};

export function openMaterialList(o: Options = {}): void {
  options = o;
  useSideWindow.getState().open({
    id: ID,
    title: translate('handin.list'),
    actions: <Actions />,
    content: <List />,
  });
}

/** Everything of a line, and all of it in view. */
function show(row: MaterialRow): void {
  useHighlight.getState().show({ owner: ID, lit: row.ids, dim: true });
  showAll(row.ids);
}

function clear(): void {
  useLine.setState({ key: null, text: '' });
  useHighlight.getState().clear(ID);
}

function List() {
  const t = useT();
  const phone = usePhoneShell();
  const locale = useLocale((s) => s.locale);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const rows = useMemo(() => materialList(diagram, internal), [diagram, internal]);
  const at = useLine((s) => s.key);
  // The window goes, and with it what it lit; on a phone it makes way for that.
  useEffect(() => () => {
    if (!useSideWindow.getState().view && !leaving) clear();
    leaving = false;
  }, []);
  // What was lit follows the drawing.
  useEffect(() => {
    const { key } = useLine.getState();
    if (!key) return;
    const row = rows.find((r) => r.key === key);
    if (!row) return clear();
    const now = useHighlight.getState().highlight;
    if (now?.owner === ID && now.lit.join() !== row.ids.join()) useHighlight.getState().show({ ...now, lit: row.ids });
  }, [rows]);
  const press = (row: MaterialRow) => {
    if (at === row.key && !phone) return clear();
    useLine.setState({ key: row.key, text: [materialName(t, internal, row), materialSpec(t, row)].filter(Boolean).join(' ') });
    if (phone) {
      leaving = true;
      useSideWindow.getState().close(ID);
      requestAnimationFrame(() => show(row));
    } else show(row);
  };
  if (!rows.length) return <p className="ole-mat-none">{t('handin.listEmpty')}</p>;
  return (
    <div className="ole-mat">
      <table>
        <thead className="sr-only">
          <tr>
            {(['item', 'qty', 'where'] as const).map((c) => (
              <th key={c} scope="col">{t(`handin.col.${c}`)}</th>
            ))}
          </tr>
        </thead>
        {MATERIAL_GROUPS.map((group) => {
          const list = rows.filter((r) => r.group === group);
          if (!list.length) return null;
          return (
            <tbody key={group}>
              <tr className="g">
                <th scope="colgroup" colSpan={3}>{t(`handin.group.${group}`)}</th>
              </tr>
              {list.map((r) => {
                const { n, unit, note } = amountOf(t, r);
                return (
                  <tr key={r.key} data-on={at === r.key ? '' : undefined} onClick={() => press(r)}>
                    <td>
                      <button
                        type="button"
                        aria-pressed={at === r.key}
                        onClick={(e) => {
                          e.stopPropagation();
                          press(r);
                        }}
                      >
                        {materialName(t, internal, r)} <bdi>{materialSpec(t, r)}</bdi>
                      </button>
                      {remarks(t, r).map((x) => <small key={x}>{x}</small>)}
                    </td>
                    <td className="n">
                      <bdi>{numberText(n, locale)}</bdi> {unit}
                      {note && <small>{note}</small>}
                    </td>
                    <td className="w" dir="auto" title={r.names.join(', ')}>
                      {r.names.join(listSign(t))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}
/** Closed by a press on a line: what that lit stays. */
let leaving = false;

function Actions() {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [locale]);
  const table = () => materialTable(t, useEditorStore.getState().internal, rowsNow());
  const save = () => {
    const name = [options.fileName, t('handin.list')].filter(Boolean).join(' ');
    void saveFile(new Blob([toCsv(table(), tableFormat())], { type: 'text/csv' }), `${name}.csv`, 'text/csv');
  };
  const copy = async () => {
    const [rows, format] = [table(), tableFormat()];
    const [text, html] = [toTabs(rows, format), toHtml(rows, format)];
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      } else await navigator.clipboard.writeText(text);
      setCopied(true);
      useNotice.getState().show(t('handin.copied'), 4000);
    } catch {
      useNotice.getState().show(t('handin.copyFailed'), 6000);
    }
  };
  return (
    <span className="ole-mat-acts">
      <button type="button" className="ole-b" data-done={copied ? '' : undefined} onClick={() => void copy()}>
        {t('handin.copy')}
      </button>
      <button type="button" className="ole-b" onClick={save}>
        {t('handin.csv')}
      </button>
    </span>
  );
}

/** On a phone the list made way for what a line lit: back to it, or done. */
export function MaterialReturn() {
  const t = useT();
  const phone = usePhoneShell();
  const { key, text } = useLine();
  const open = useSideWindow((s) => s.view !== null);
  const mine = useHighlight((s) => s.highlight?.owner === ID);
  if (!phone || open || !key || !mine) return null;
  return (
    <div className="ole-shell ole-f ole-mat-back" data-ole-occludes="">
      <button type="button" onClick={() => openMaterialList(options)}>
        <Sm name="left" />
        {t('handin.list')}
      </button>
      <span dir="auto">{text}</span>
      <button type="button" aria-label={t('common.close')} onClick={clear}>
        <Sm name="close" />
      </button>
    </div>
  );
}
