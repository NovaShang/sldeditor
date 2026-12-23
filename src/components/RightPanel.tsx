import { useEffect } from 'react';
import { usePanels } from '../hooks/use-panels';
import { useT } from '../i18n';
import { trackPointers, useInspectorWaits, usePhoneInspector } from './inspector-sheet';
import { useInspectorSubject } from './inspector-subject';
import { InspectorSheet } from './InspectorSheet';
import { useKeepSelectionClear } from './keep-selection-clear';
import { PropertyPanel } from './PropertyPanel';
import { SheetInspector } from './SheetInspector';

/** Room the column keeps while the checks stand below it, px. */
const MIN_ABOVE_CHECKS = 200;

export function RightPanel() {
  const t = useT();
  const subject = useInspectorSubject();
  const phone = usePhoneInspector();
  const waits = useInspectorWaits();
  const open = usePanels((s) => s.inspectorOpen);
  const healthHeight = usePanels((s) => (s.healthOpen ? s.healthHeight : 0));
  const none = subject === null;

  useEffect(() => trackPointers(), []);
  // The next thing selected starts with its line again.
  useEffect(() => {
    if (none) usePanels.getState().setInspectorOpen(false);
  }, [none]);
  useKeepSelectionClear(none || waits ? null : !phone ? 'column' : open ? 'sheet' : 'line');

  if (none || waits) return null;
  const { title, count, sheetId } = subject;
  const body = sheetId ? (
    // Keyed so a half-typed title-block field can never commit into the
    // next sheet the user clicks.
    <SheetInspector key={sheetId} sheetId={sheetId} />
  ) : (
    <PropertyPanel />
  );
  const howMany = count != null ? t('props.nSelected', { n: count }) : null;

  // Phones: the line above the bottom bar (`InspectorPeek`) stands for it
  // until it is asked for.
  if (phone) {
    if (!open) return null;
    return (
      <InspectorSheet title={title} count={howMany}>
        {body}
      </InspectorSheet>
    );
  }

  const top = '0.75rem + var(--ole-top-inset, 0px) + var(--ole-safe-top, 0px)';
  return (
    <aside
      // Fit view keeps the drawing out from under it.
      data-ole-occludes=""
      className="ole-glass ole-right-panel absolute z-10 flex w-60 flex-col overflow-hidden rounded-2xl border border-border shadow-sm"
      // `--ole-right-panel-reserve`: room kept free below the panel for the
      // view toolbar (default) — a host stacking its own floating buttons in
      // that corner raises it so they never cover the panel's last rows. While
      // the checks are open they stand there instead.
      style={{
        top: `calc(${top})`,
        insetInlineEnd: 'calc(0.75rem + var(--ole-edge-end))',
        maxHeight: healthHeight
          ? `max(${MIN_ABOVE_CHECKS}px, calc(100% - (${top}) - ${healthHeight}px - 8px))`
          : `calc(100% - (${top}) - 0.75rem - var(--ole-bottom-inset, 0px) - var(--ole-safe-bottom, 0px) - var(--ole-right-panel-reserve, 4.5rem))`,
      }}
    >
      <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-2">
        <span className="line-clamp-2 flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        {howMany != null && (
          <span className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
            {howMany}
          </span>
        )}
      </div>
      {body}
    </aside>
  );
}
