/** One line of what is to be looked at, on the card before an export and in the
 *  checks: what it is, what puts it right, and what there is of it. */

import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { isCircuitDiagram, withSizeUnit, type DiagramFile, type LibraryParamField } from '../../model';
import { useEditorStore } from '../../store';
import { FixBar } from '../FixBar';
import { busTarget, elementTarget, setParams, wireTarget, type ParamTarget } from '../param-edit';
import { Short } from '../shell/ShortFields';
import { saveTitleValue } from '../TitleCellEditor';
import type { Found, HandinItem, HandinOne } from './items';

/** Lines of one item before the rest is asked for. */
const FIRST = 6;

/** Marks it as intentional, or takes that back; `one`: only this of it. */
export function setItemDismissed(item: HandinItem, off: boolean, one?: string): void {
  const ones = one === undefined ? item.ones : item.ones.filter((o) => o.key === one);
  useEditorStore.getState().dispatch((d) => withDismissed(d, ones, off));
}

function withDismissed(d: DiagramFile, ones: readonly HandinOne[], off: boolean): DiagramFile {
  const list = new Set(d.meta?.healthDismissed ?? []);
  for (const { key, also = [] } of ones) {
    if (off) list.add(key);
    else for (const k of [key, ...also]) list.delete(k);
  }
  const { healthDismissed: _old, ...rest } = d.meta ?? {};
  const meta = list.size ? { ...rest, healthDismissed: [...list].sort() } : rest;
  return { ...d, meta: Object.keys(meta).length ? meta : undefined };
}

export function Item({
  n,
  item,
  open,
  current,
  readOnly,
  always = false,
  onPress,
  onDismiss,
}: {
  /** Its number on the drawing. */
  n?: number;
  item: HandinItem;
  open: boolean;
  /** The line of it that was pressed. */
  current?: string;
  readOnly: boolean;
  /** It can be dismissed without being pressed first. */
  always?: boolean;
  onPress: (one?: HandinOne) => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const fields = !readOnly && item.ones.some((o) => o.field || o.cell);
  const several = item.ones.length > 1;
  const lines = open && (several || fields);
  const shown = all ? item.ones : item.ones.slice(0, FIRST);
  return (
    <div className="it" data-item={item.id} data-on={open ? '' : undefined} data-boxed={item.part === 'fix' || item.find ? '' : undefined}>
      <button type="button" className="hd" aria-expanded={several || fields ? open : undefined} onClick={() => onPress()}>
        {n !== undefined && <b>{n}</b>}
        <span>{item.title}</span>
      </button>
      {item.detail && <p className="sub">{item.detail}</p>}
      {item.find && <Way find={item.find} />}
      {lines && (
        <div className="ones">
          {shown.map((one) =>
            fields && (one.field || one.cell) ? (
              <Field key={one.key} one={one} onGo={() => onPress(one)} />
            ) : (
              <div key={one.key}>
                <button type="button" className="one" data-on={current === one.key ? '' : undefined} onClick={() => onPress(one)}>
                  <span dir="auto">{one.name}</span>
                </button>
                {current === one.key && (
                  <>
                    {one.detail && <p className="sub">{one.detail}</p>}
                    {one.find && <Way find={one.find} />}
                  </>
                )}
              </div>
            ),
          )}
          {item.ones.length > shown.length && (
            <button type="button" className="mute" onClick={() => setAll(true)}>
              {t('handin.more', { n: item.ones.length - shown.length })}
            </button>
          )}
        </div>
      )}
      {(open || always) && !readOnly && (
        <button type="button" className="mute" onClick={onDismiss}>
          {t('health.dismiss')}
        </button>
      )}
    </div>
  );
}

/** What puts it right, or why nothing here does. Worked out after the card is
 *  there: trying a change takes a moment on a large drawing. */
function Way({ find }: { find: () => Found }) {
  const [found, setFound] = useState<Found | null>(null);
  useEffect(() => {
    const id = setTimeout(() => setFound(find()));
    return () => clearTimeout(id);
  }, [find]);
  if (!found) return null;
  return found.fix ? <FixBar fix={found.fix} /> : found.why ? <p className="sub">{found.why}</p> : null;
}

/** What is missing, to be typed right there: one undo step. */
function Field({ one, onGo }: { one: HandinOne; onGo: () => void }) {
  const { field, cell } = one;
  const target = useTarget(one);
  if (cell) {
    return (
      <Short
        label={one.name}
        value=""
        onCommit={(v) => {
          if (!v.trim()) return;
          if (cell.sheets.length === 1) return saveTitleValue(cell.sheets[0], cell.field, v);
          const of = new Set(cell.sheets);
          useEditorStore.getState().dispatch((d) => ({ ...d, sheets: d.sheets?.map((s) => (of.has(s.id) ? { ...s, [cell.field]: v.trim() } : s)) }));
        }}
      />
    );
  }
  if (!field) return null;
  const own = target?.fields.find((f) => f.name === field.name);
  const f: LibraryParamField | undefined = own && { ...own, ...(field.unit ? { unit: field.unit } : {}) };
  const numeric = f?.type === 'number';
  return (
    <div className="fill">
      <button type="button" className="one" onClick={onGo}>
        <span dir="auto">{one.name}</span>
      </button>
      <Short
        label={f?.unit ?? ''}
        name={one.name}
        value=""
        numeric={numeric}
        onCommit={(v) => {
          const text = v.trim();
          if (!text) return;
          if (field.name === 'name') {
            return useEditorStore.getState().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === one.ids[0] ? { ...e, name: text } : e)) }));
          }
          const n = Number(text.replace(',', '.'));
          if (numeric && !(n > 0)) return false;
          if (target && f) setParams([target], [f], { [f.name]: numeric ? n : f.name === 'size' ? withSizeUnit(text, useEditorStore.getState().diagram.meta?.symbolStandard) : text });
        }}
      />
    </div>
  );
}

function useTarget({ ids: [id], field }: HandinOne): ParamTarget | undefined {
  const diagram = useEditorStore((s) => s.diagram);
  const library = useEditorStore((s) => s.internal.library);
  if (!id || !field || field.name === 'name') return undefined;
  const e = diagram.elements.find((x) => x.id === id);
  if (e) return elementTarget(e, library);
  const b = diagram.buses?.find((x) => x.id === id);
  if (b) return busTarget(b, library, isCircuitDiagram(diagram));
  const w = diagram.wires?.find((x) => x.id === id);
  return w && wireTarget(w, diagram.meta?.symbolStandard);
}
