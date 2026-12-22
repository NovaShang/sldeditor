/**
 * What a finger does now, and the way out: the strip above the bottom bar on
 * touch while Wire or Place is in hand. Both stay in hand for one wire or
 * symbol after another, and there is no Esc and no right-click to leave them.
 */

import { Cable, ChevronDown, Redo2, Undo2 } from 'lucide-react';
import { finishDrawingOnPhone } from '../canvas/touch';
import { useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { cn } from '../lib/utils';
import { useEditorStore } from '../store';

export function TouchToolStrip({
  picker,
  unified,
}: {
  /** The library is hidden while a symbol is armed: offer the way back. */
  picker: boolean;
  /** The bar is the phone's, whose resting tool is Pan. */
  unified: boolean;
}) {
  const t = useT();
  const libT = useLibT();
  const placeKind = useEditorStore((s) => (s.activeTool === 'place' ? s.placeKind : null));
  const entry = useEditorStore((s) =>
    s.activeTool === 'place' && s.placeKind ? s.internal.library.get(s.placeKind) : undefined,
  );
  const setTool = useEditorStore((s) => s.setActiveTool);
  // A wire being pulled may have to end under the strip.
  const dragging = useEditorStore((s) => s.wireDragFrom != null || s.placeFromTerminal != null);

  const symbol = (
    <>
      <span className="flex h-7 w-9 shrink-0 items-center justify-center">
        {entry ? (
          <svg
            viewBox={entry.viewBox}
            className="ole-symbol size-full"
            preserveAspectRatio="xMidYMid meet"
            dangerouslySetInnerHTML={{ __html: entry.svg }}
          />
        ) : (
          <Cable className="size-4" />
        )}
      </span>
      <span className="min-w-0 flex-1 py-1 text-start leading-tight">
        {placeKind && (
          <span className="flex items-center gap-1 font-medium text-foreground">
            <span className="truncate">{libT(`${placeKind}.name`, entry?.name ?? placeKind)}</span>
            {picker && <ChevronDown aria-hidden className="size-3 shrink-0" />}
          </span>
        )}
        <span className="block text-[11px] text-muted-foreground">
          {placeKind ? t('touch.placeHint') : t('touch.wireHint')}
        </span>
      </span>
    </>
  );

  return (
    <div
      className={cn(
        'ole-glass flex min-h-11 min-w-0 flex-1 items-stretch rounded-2xl border border-border text-xs shadow-sm transition-opacity',
        dragging ? 'pointer-events-none opacity-0' : 'pointer-events-auto',
      )}
    >
      {placeKind && picker ? (
        <button
          type="button"
          aria-label={t('touch.change')}
          onClick={() => setTool('place', { placeKind: null })}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-s-2xl ps-2 pe-1 active:bg-accent"
        >
          {symbol}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-1.5 ps-2 pe-1">{symbol}</div>
      )}
      <button
        type="button"
        onClick={() => (unified ? finishDrawingOnPhone() : setTool('select'))}
        className="shrink-0 rounded-e-2xl border-s border-border px-3.5 font-medium text-[var(--selection)] active:bg-accent"
      >
        {t('touch.done')}
      </button>
    </div>
  );
}

/** Undo, and Redo once there is something to redo, just above the phone's bar:
 *  the bar itself has no room left for a 44 px button. */
export function TouchUndo({ redo: withRedo = true }: { redo?: boolean }) {
  const t = useT();
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const dragging = useEditorStore((s) => s.wireDragFrom != null || s.placeFromTerminal != null);
  if (!canUndo && !(withRedo && canRedo)) return null;
  const btn =
    'flex size-11 items-center justify-center rounded-2xl text-muted-foreground active:bg-accent disabled:opacity-40';
  return (
    <div
      className={cn(
        'ole-glass flex shrink-0 rounded-2xl border border-border shadow-sm transition-opacity',
        dragging ? 'pointer-events-none opacity-0' : 'pointer-events-auto',
      )}
    >
      <button type="button" className={btn} onClick={undo} disabled={!canUndo} aria-label={t('tool.undo')}>
        <Undo2 className="size-5" />
      </button>
      {withRedo && canRedo && (
        <button type="button" className={btn} onClick={redo} aria-label={t('tool.redo')}>
          <Redo2 className="size-5" />
        </button>
      )}
    </div>
  );
}
