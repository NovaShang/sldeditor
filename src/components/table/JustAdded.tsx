/** What was just done to the table: how many circuits came in, and everything of
 *  a list that was changed, left open or left out. */

import { useState } from 'react';
import { useT } from '../../i18n';
import { useEditorStore } from '../../store';
import { useTableView, type JustAdded as Added, type SaidList } from '../../store/table-view';

export function JustAdded({ fresh }: { fresh: Added }) {
  const t = useT();
  const { ask } = fresh;
  return (
    <div className="now">
      <p>
        <span role="status">{fresh.text}</span>
        <button type="button" onClick={() => useEditorStore.getState().undo()}>
          {t('tool.undo')}
        </button>
        {ask && !!fresh.lists?.length && (
          <button
            type="button"
            onClick={() => {
              useEditorStore.getState().undo();
              useTableView.setState({ ask });
            }}
          >
            {t('tbl.review')}
          </button>
        )}
      </p>
      {fresh.lists?.map((l) => <Rest key={l.key} list={l} />)}
    </div>
  );
}

const FIRST = 4;

function Rest({ list: { key, items } }: { list: SaidList }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // One more is no longer than the words for it.
  const more = items.length > FIRST + 1;
  const shown = more && !open ? items.slice(0, FIRST) : items;
  return (
    <p data-said={key}>
      <span>{t(key, { list: shown.map((x) => `\u2068${x}\u2069`).join(t('feed.sep')) })}</span>
      {more && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('tbl.less') : t('tbl.rest', { n: items.length - FIRST })}
        </button>
      )}
    </p>
  );
}
