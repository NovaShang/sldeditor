/** What stands round the table: the main switch that is no longer enough, and
 *  undo, which the toolbar has on the drawing. */

import { useNotice } from '../../hooks/use-notice';
import { useT } from '../../i18n';
import { sentences } from '../../lib/utils';
import { useEditorStore } from '../../store';
import { useBoardWatch } from '../../store/circuit-draft';
import { useMainSwitch } from '../feeder/MainSwitchHint';
import { FixLine } from '../FixBar';
import { Ti } from '../shell/icons';

export function MainSwitchLine() {
  const t = useT();
  const said = useMainSwitch();
  const done = useNotice((s) => (s.text === t('main.done') ? s.text : null));
  if (!said) return done ? <p className="main" role="status">{done}</p> : null;
  return (
    <>
      <FixLine
        text={said.short ?? said.text}
        fix={said.fix}
        onDone={() => {
          const { at, next } = said;
          if (next) useBoardWatch.setState((s) => ({ changed: [...s.changed, { id: at, rating: next }] }));
          useNotice.getState().show(t('main.done'), 6000);
        }}
      />
      <small className="why">{sentences([said.short && `${said.text}${t('tbl.stop')}`, ...said.sub])}</small>
    </>
  );
}

export function UndoBar() {
  const t = useT();
  const { undo, redo } = useEditorStore.getState();
  const past = useEditorStore((s) => s.past.length > 0);
  const future = useEditorStore((s) => s.future.length > 0);
  return (
    <div className="ole-glass ole-f ole-undo" role="toolbar" aria-label={t('tool.undo')}>
      <button type="button" aria-label={t('tool.undo')} title={t('tool.undo')} disabled={!past} onClick={undo}>
        <Ti name="undo" />
      </button>
      <button type="button" aria-label={t('tool.redo')} title={t('tool.redo')} disabled={!future} onClick={redo}>
        <Ti name="redo" />
      </button>
    </div>
  );
}
