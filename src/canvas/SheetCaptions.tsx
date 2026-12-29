/** "Sheet 3" over each sheet while they are too small to read their title
 *  blocks, at the same size at every zoom. HTML over the canvas like the labels
 *  of a highlight, so no export has them. */

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n';
import { sheetIndexAt, sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { useHighlight } from '../store/highlight';
import { boxOf } from './lit';
import type { ViewportApi } from './useViewport';

/** Narrower than this, px, a sheet is seen from far. */
const FAR_PX = 480;
/** Narrower than this there is no room for the words. */
const LEAST_PX = 44;

/** Several sheets, and all of them seen from far. */
const isFar = (widest: number, scale: number) => widest * scale < FAR_PX;

function useWidest(): number {
  const sheets = useEditorStore((s) => s.diagram.sheets);
  return useMemo(() => (sheets && sheets.length > 1 ? Math.max(...sheets.map((s) => sheetRect(s).w)) : 0), [sheets]);
}

/** Indexes of the sheets with something lit on them. */
function useLitSheets(on: boolean): ReadonlySet<number> {
  const lit = useHighlight((s) => (s.highlight?.dim ? s.highlight.lit : undefined));
  const internal = useEditorStore((s) => s.internal);
  const sheets = useEditorStore((s) => s.diagram.sheets);
  return useMemo(() => {
    const at = new Set<number>();
    if (on && sheets) {
      for (const id of lit ?? []) {
        const b = boxOf(internal, id);
        if (b) at.add(sheetIndexAt(sheets, [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2]));
      }
    }
    return at;
  }, [on, lit, internal, sheets]);
}

export function SheetCaptions({ viewport }: { viewport: ViewportApi }) {
  const t = useT();
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const widest = useWidest();
  const [far, setFar] = useState(false);
  const lit = useLitSheets(far);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const follow = () => {
      const { tx, ty, scale } = viewport.getViewport();
      const now = widest > 0 && isFar(widest, scale);
      setFar(now);
      const el = ref.current;
      if (!now || !el || !sheets) return;
      el.style.transform = `translate(${tx}px, ${ty}px)`;
      [...el.children].forEach((c, i) => {
        const r = sheetRect(sheets[i]);
        const caption = c as HTMLElement;
        caption.style.transform = `translate(${Math.round((r.x + r.w) * scale)}px, ${Math.round(r.y * scale)}px) translate(-100%, -100%)`;
        caption.hidden = r.w * scale < LEAST_PX;
      });
    };
    follow();
    return viewport.subscribe(follow);
  }, [viewport, sheets, widest, far]);
  if (!far || !sheets) return null;
  return (
    <div className="ole-sheet-captions" ref={ref} aria-hidden>
      {sheets.map((s, i) => (
        <span key={s.id} data-on={lit.has(i) ? '' : undefined}>
          {t('sheet.nameN', { n: i + 1 })}
        </span>
      ))}
    </div>
  );
}
