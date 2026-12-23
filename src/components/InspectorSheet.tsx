/**
 * Phone form of the inspector, opened from the line that names the selection
 * (`InspectorPeek`) and folded back into it. While one of its fields is
 * focused it sits on top of the on-screen keyboard. The canvas keeps the
 * selection in the part it leaves free (`useKeepSelectionClear`).
 */

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { ChevronDown, Undo2 } from 'lucide-react';
import { useCoarsePointer } from '../hooks/use-media-query';
import { usePanels } from '../hooks/use-panels';
import { useT } from '../i18n';
import { useEditorStore } from '../store';
import { BottomSheet, SheetButton } from './BottomSheet';
import { keyboardInset, type KeyboardInset } from './inspector-sheet';

const NO_KEYBOARD: KeyboardInset = { bottom: 0, visible: 0 };
let kbSnapshot: KeyboardInset = NO_KEYBOARD;

function readKeyboard(): KeyboardInset {
  const next = keyboardInset(window.innerHeight, window.visualViewport);
  if (next.bottom !== kbSnapshot.bottom || next.visible !== kbSnapshot.visible) kbSnapshot = next;
  return kbSnapshot;
}

/** The on-screen keyboard's cover of the page bottom (see `keyboardInset`). */
function useKeyboard(): KeyboardInset {
  return useSyncExternalStore(
    (onChange) => {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      if (!vv) return () => {};
      vv.addEventListener('resize', onChange);
      vv.addEventListener('scroll', onChange);
      return () => {
        vv.removeEventListener('resize', onChange);
        vv.removeEventListener('scroll', onChange);
      };
    },
    () => (typeof window !== 'undefined' ? readKeyboard() : NO_KEYBOARD),
    () => NO_KEYBOARD,
  );
}

export function InspectorSheet({
  title,
  count,
  children,
}: {
  title: string;
  /** "3 selected", or null for a single object. */
  count: string | null;
  children: ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const kb = useKeyboard();
  const coarse = useCoarsePointer();
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const clearSelection = useEditorStore((s) => s.clearSelection);
  const fold = () => usePanels.getState().setInspectorOpen(false);

  // A field focused inside the sheet: once the keyboard is up (the sheet has
  // moved on top of it), scroll that field into the sheet's visible part.
  useEffect(() => {
    if (kb.bottom === 0) return;
    const el = ref.current;
    const active = document.activeElement as HTMLElement | null;
    if (!el || !active || !el.contains(active)) return;
    active.scrollIntoView({ block: 'nearest' });
  }, [kb.bottom]);

  return (
    <BottomSheet
      sheetRef={ref}
      title={title}
      count={count}
      keyboard={kb}
      className="ole-right-panel ole-inspector-sheet z-40"
      onDismiss={fold}
      onClose={clearSelection}
      actions={
        <>
          {/* The sheet lies over the bottom bar and its undo button. */}
          {coarse && (
            <SheetButton label={t('tool.undo')} onClick={undo} disabled={!canUndo}>
              <Undo2 className="size-5" />
            </SheetButton>
          )}
          <SheetButton label={t('props.sheetCollapse')} onClick={fold} aria-expanded>
            <ChevronDown className="size-5" />
          </SheetButton>
        </>
      }
    >
      {children}
    </BottomSheet>
  );
}
