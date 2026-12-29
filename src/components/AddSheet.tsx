/** One more sheet: its paper, which way up, and the button. */

import { useState } from 'react';
import { soon } from '../canvas/fit-to-content';
import { goToSheet } from '../canvas/sheet-nav';
import { useNotice } from '../hooks/use-notice';
import { useT } from '../i18n';
import { cn } from '../lib/utils';
import {
  defaultPaperSeries,
  formatSheetScale,
  PAPER_LABEL,
  PAPER_ORDER,
  paperSeries,
  paperSeriesOrder,
  paperSizeText,
  type DiagramFile,
  type PaperId,
  type PaperSeries,
  type SheetOrientation,
} from '../model';
import { useEditorStore } from '../store';

const USUAL = 4;
/** The headings are names of standards. */
const papersOf = (series: PaperSeries) => PAPER_ORDER.filter((p) => paperSeries(p) === series);
/** Legal is an office paper. */
const usualOf = (series: PaperSeries): PaperId[] => papersOf(series).filter((p) => p !== 'legal').slice(0, USUAL);

/** The paper of the last sheet, else what drawings are printed on here. */
export function nextPaper(d: DiagramFile): PaperId {
  return d.sheets?.at(-1)?.paper ?? (defaultPaperSeries(d) === 'iso' ? 'a3' : 'tabloid');
}

const ENLARGED_MS = 7000;

export function AddSheet({ onAdded }: { onAdded: () => void }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const series = defaultPaperSeries(diagram);
  const usual = usualOf(series);
  const [paper, setPaper] = useState(() => nextPaper(diagram));
  const [way, setWay] = useState<SheetOrientation>(() => diagram.sheets?.at(-1)?.orientation ?? 'landscape');
  const [all, setAll] = useState(!usual.includes(paper));

  const add = () => {
    const st = useEditorStore.getState();
    const id = st.addSheet(paper, way);
    const sheets = useEditorStore.getState().diagram.sheets ?? [];
    const { scale } = sheets.find((s) => s.id === id) ?? {};
    goToSheet(sheets.length - 1);
    // Once more beside its card, which opens with it.
    soon(() => (goToSheet(sheets.length - 1), true));
    // The one thing the canvas does not say: the frame came out larger than
    // the paper. Only a first sheet is put around the drawing.
    if (scale && scale > 1 && sheets.length === 1) {
      useNotice.getState().show(t('sheet.enlarged', { paper: PAPER_LABEL[paper], scale: formatSheetScale(scale) }), ENLARGED_MS);
    }
    onAdded();
  };
  const pick = (p: PaperId) => (
    <button key={p} type="button" role="radio" aria-checked={paper === p} title={paperSizeText(p)} onClick={() => setPaper(p)}>
      {PAPER_LABEL[p]}
    </button>
  );
  return (
    <div className="ole-newsheet">
      <div role="radiogroup" aria-label={t('sheet.paper')} className="papers">
        {usual.map(pick)}
        {!all && (
          <button type="button" onClick={() => setAll(true)}>
            {t('tool.more')}
          </button>
        )}
        {all &&
          paperSeriesOrder(diagram).map((s) => {
            const rest = papersOf(s).filter((p) => !usual.includes(p));
            return (
              rest.length > 0 && (
                <div key={s} role="presentation" className={cn('papers', 'rest')}>
                  {rest.map(pick)}
                </div>
              )
            );
          })}
      </div>
      <div className="do">
        <div role="group" aria-label={t('sheet.orientation')} className="sg">
          {(['landscape', 'portrait'] as const).map((o) => (
            <button key={o} type="button" aria-pressed={way === o} onClick={() => setWay(o)}>
              {t(`sheet.${o}`)}
            </button>
          ))}
        </div>
        <button type="button" className="ole-b p" onClick={add}>
          {t('sheet.addIt')}
        </button>
      </div>
    </div>
  );
}
