/**
 * What is selected, on one line above the phone's bottom bar: its name,
 * its ratings and what it is. A tap, or a pull upwards, opens the fields. It takes
 * the place the tool strip has while drawing, so nothing else moves and none
 * of the drawing is lost to a tap that only wanted to know what this is.
 */

import { useEffect, useRef } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { usePanels } from '../hooks/use-panels';
import { useT } from '../i18n';
import { noFling } from '../lib/no-fling';
import { useEditorStore } from '../store';
import type { InspectorSubject } from './inspector-subject';

/** Pulled up this far it opens. */
const PULL_PX = 10;

export function InspectorPeek({ subject }: { subject: InspectorSubject }) {
  const t = useT();
  const clear = useEditorStore((s) => s.clearSelection);
  const from = useRef<{ id: number; y: number } | null>(null);
  const pull = useRef<HTMLButtonElement>(null);
  useEffect(() => (pull.current ? noFling(pull.current) : undefined), []);
  const open = () => usePanels.getState().setInspectorOpen(true);
  const { name, kind, title, count, ratings, symbol } = subject;
  // The ratings first: the symbol says what it is, and the line may be cut.
  const more = [...ratings, ...(name ? [kind] : [])].join(' · ');
  return (
    <div className="ole-glass ole-inspector-peek pointer-events-auto flex min-h-11 min-w-0 flex-1 items-stretch rounded-2xl border border-border text-xs shadow-sm">
      <button
        ref={pull}
        type="button"
        aria-label={`${name ?? title}. ${t('props.sheetExpand')}`}
        aria-expanded={false}
        onClick={open}
        onPointerDown={(e) => {
          from.current = { id: e.pointerId, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const f = from.current;
          if (f && f.id === e.pointerId && f.y - e.clientY > PULL_PX) {
            from.current = null;
            open();
          }
        }}
        onPointerUp={() => {
          from.current = null;
        }}
        onPointerCancel={() => {
          from.current = null;
        }}
        className="flex min-w-0 flex-1 touch-none items-center gap-1.5 rounded-s-2xl ps-2.5 text-start active:bg-accent"
      >
        {symbol && (
          <svg
            aria-hidden
            viewBox={symbol.viewBox}
            className="ole-symbol h-7 w-7 shrink-0"
            preserveAspectRatio="xMidYMid meet"
            dangerouslySetInnerHTML={{ __html: symbol.svg }}
          />
        )}
        <span className="min-w-0 flex-1 py-1 leading-tight">
          <span dir="auto" className="block truncate font-medium text-foreground">
            {name ?? title}
          </span>
          {(more || count != null) && (
            <span dir="auto" className="block truncate text-[11px] text-muted-foreground">
              {count != null ? t('props.nSelected', { n: count }) : more}
            </span>
          )}
        </span>
        <ChevronUp aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <button
        type="button"
        onClick={clear}
        aria-label={t('common.close')}
        className="flex w-11 shrink-0 items-center justify-center rounded-e-2xl text-muted-foreground active:bg-accent"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
