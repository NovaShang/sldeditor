/** The last line under the circuits of a busbar: type one in a line, or paste a
 *  list. What was understood is said while one types. */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { useLibT } from '../../i18n/library';
import { libraryById } from '../../element-library';
import { rowOfText } from '../../lib/add-circuits';
import { readLoadText } from '../../lib/load-text';
import { useEditorStore } from '../../store';
import { latinKey } from '../../lib/text-entry';
import { typedRow } from '../../lib/table-paste';
import { addTyped } from './actions';

export function AddLine({ busId, name, focused, span, onFocus, onStep }: {
  busId: string;
  /** Of the busbar, where there are several. */
  name: string | null;
  focused: boolean;
  span: number;
  onFocus: () => void;
  /** Up or down out of the line. */
  onStep: (by: number) => void;
}) {
  const t = useT();
  const libT = useLibT();
  const locale = useLocale((s) => s.locale);
  const [text, setText] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focused && document.activeElement !== ref.current) ref.current?.focus({ preventScroll: true });
    if (focused) ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [focused]);
  const read = useMemo(() => (text.trim() ? readLoadText(text, locale) : null), [text, locale]);
  const label = name ? t('tbl.addOn', { name }) : t('tbl.add');

  const add = () => {
    if (!read) return;
    const kind = read.kind === 'panelboard' && read.kw !== undefined ? 'load' : (read.kind ?? 'load');
    const row = { ...rowOfText(read), kind, name: read.name || libT(`${kind}.name`, libraryById[kind]?.name ?? kind) };
    addTyped(typedRow(row), busId, () => setText(''));
  };
  const said = read && [
    read.name,
    read.hp !== undefined ? `${read.hp} hp` : read.kw !== undefined ? `${Number(read.kw.toPrecision(4))} kW` : t('feed.noPowerShort'),
    read.phases && t(read.phases === 3 ? 'feed.three' : 'feed.single'),
    read.metres !== undefined && `${read.metres} m`,
  ].filter(Boolean);
  return (
    <tr className="add" data-row={`+${busId}`}>
      <td colSpan={span}>
        <div>
          <span aria-hidden>＋</span>
          <input
            ref={ref}
            dir={text ? 'auto' : undefined}
            value={text}
            placeholder={label}
            aria-label={label}
            autoComplete="off"
            enterKeyHint="done"
            onFocus={onFocus}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const key = e.ctrlKey || e.metaKey ? latinKey(e.nativeEvent).toLowerCase() : '';
              // Nothing typed to take back: the drawing's own undo.
              if (!text && (key === 'z' || key === 'y')) {
                const st = useEditorStore.getState();
                (key === 'y' || e.shiftKey ? st.redo : st.undo)();
                e.preventDefault();
                e.stopPropagation();
                return;
              }
              if (e.key === 'Enter') add();
              else if (e.key === 'Escape' && text) setText('');
              else if (e.key === 'ArrowUp') onStep(-1);
              else if (e.key === 'ArrowDown') onStep(1);
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          {read && (
            <button type="button" className="ole-b p" onMouseDown={(e) => e.preventDefault()} onClick={add}>
              {t('tbl.addNow')}
            </button>
          )}
        </div>
        {read && (
          <p>
            <bdi>{said!.join(t('feed.sep'))}</bdi>
            {read.notUnderstood.length > 0 && <span className="bad"> {t('feed.notRead', { list: read.notUnderstood.join(t('feed.sep')) })}</span>}
          </p>
        )}
      </td>
    </tr>
  );
}
