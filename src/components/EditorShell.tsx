import { useEffect, useRef } from 'react';
import { CanvasSvg } from '../canvas';
import { ElementHoverLabel } from '../canvas/ElementHoverLabel';
import { useObservedWidth } from '../hooks/editor-tier';
import { EditorTierProvider } from '../hooks/use-editor-tier';
import { useOnboarding } from '../hooks/use-onboarding';
import { usePanels } from '../hooks/use-panels';
import { finishTextEditBy, openTextEditNode, releaseHeldKey } from '../canvas/text-edit';
import { isTextEntry } from '../lib/text-entry';
import { useEditorStore } from '../store';
import { ContextMenuHost, useContextMenu } from './ContextMenu';
import { setSheetDeletePrompt } from './sheet-delete';
import { ContextualToolbar } from './ContextualToolbar';
import { AnnotationEditToolbar } from './AnnotationEditToolbar';
import { Feeder } from './feeder/Feeder';
import { FloatingToolbar } from './FloatingToolbar';
import { HealthPanel } from './HealthPanel';
import { useCaretInView } from '../canvas/caret-in-view';
import { useUndoInView } from '../canvas/undo-in-view';
import { LibraryPopover } from './LibraryPopover';
import { OnboardingCard } from './OnboardingCard';
import { QuickInsert } from './QuickInsert';
import { RightPanel } from './RightPanel';
import { MaterialReturn } from './handin/MaterialList';
import { SideWindow } from './SideWindow';
import { TitleCellEditor } from './TitleCellEditor';
import { TableView } from './TableView';
import { BackToDrawing } from './nav/BackToDrawing';
import { ChecksButton } from './nav/ChecksButton';
import { useMeasuredRoom } from './nav/room';
import { SheetColumn } from './nav/SheetColumn';
import { TopBars } from './nav/TopBars';

/**
 * Keep keyboard focus where shortcuts can reach it.
 *
 * Two failure modes this guards against:
 *   1. Clicking a chrome button leaves it focused → next Space press activates
 *      the button instead of starting a pan, etc. Fix: preventDefault on
 *      mousedown of chrome buttons so they never steal focus from the canvas.
 *   2. Tab navigation puts focus on a chrome button → user has no way to
 *      reset short of clicking. Fix: clicking the canvas blurs the active
 *      element, restoring the "no focus" baseline shortcuts expect.
 *
 * Clicking the canvas also blurs a focused text field — the property panel's
 * Name box, the in-canvas name editor — and that one is load-bearing: their
 * onBlur is what commits the typed text. The canvas tools preventDefault
 * their pointerdown (drag, marquee, double-click), which cancels the
 * browser's own blur, so without this the field stayed focused, the click
 * changed the selection underneath it and the edit was thrown away. This
 * listener runs in the capture phase, i.e. before any tool, so the commit
 * lands on the object the field was editing, not the one just clicked.
 *
 * Tab still works for keyboard-only users who actually want to navigate the
 * chrome — only mouse interactions are made focus-neutral.
 */
function useFocusGuards() {
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      // Don't steal text selection or input focus.
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) {
        return;
      }
      const btn = t.closest('button');
      const glass = btn?.closest('.ole-glass');
      if (!glass) return;
      e.preventDefault();
      // The button keeps the focus where it is, so a field elsewhere would
      // hold on to its text: Export right after typing left the name out.
      const active = document.activeElement;
      if (active === openTextEditNode()) return; // the press has dealt with it
      if (isTextEntry(active) && !glass.contains(active)) (active as HTMLElement).blur();
    };
    const onPointerDown = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (!t) return;
      // A press anywhere but in the open in-canvas editor (or on its own
      // buttons) finishes it and keeps the text, whatever has the focus.
      if (!openTextEditNode()?.contains(t) && !t.closest('[data-text-edit-toolbar]')) {
        finishTextEditBy(e);
      }
      releaseHeldKey();
      if (!t.closest('.ole-canvas-root')) return;
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) return;
      // A press inside the focused editor itself (the in-canvas editors live
      // in the canvas) is the user placing the caret, not leaving.
      if (active.contains(t)) return;
      active.blur();
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);
}

/** Lets a sheet deletion ask its question with the editor's own menu. */
function SheetDeletePrompt() {
  const { open } = useContextMenu();
  useEffect(() => {
    setSheetDeletePrompt(open);
    return () => setSheetDeletePrompt(null);
  }, [open]);
  return null;
}

/** Fills what the host's panels leave between them, to measure it. */
function Room() {
  const ref = useRef<HTMLDivElement>(null);
  useMeasuredRoom(ref);
  return <div ref={ref} aria-hidden className="ole-room" />;
}

export function EditorShell() {
  useFocusGuards();
  const readOnly = useEditorStore((s) => s.readOnly);
  const quickStart = useOnboarding((s) => s.asked);
  const rootRef = useRef<HTMLDivElement>(null);
  // Measured here (where the ref lives) so the layout effect runs *after*
  // this component's own ref attaches. A child component's layout effect
  // would fire before the parent's ref is set, so the first read is null.
  const width = useObservedWidth(rootRef);
  useCaretInView(rootRef);
  useUndoInView();
  const table = usePanels((s) => s.mainView === 'table');
  return (
    <ContextMenuHost>
      <SheetDeletePrompt />
      <div
        ref={rootRef}
        data-ole-view={table ? 'table' : 'drawing'}
        className="relative h-full w-full overflow-hidden bg-background text-foreground"
      >
        <EditorTierProvider width={width}>
          <Room />
          <CanvasSvg />
          <TableView />
          <TopBars />
          <SheetColumn />
          <RightPanel />
          <SideWindow />
          <MaterialReturn />
          <ElementHoverLabel />
          {readOnly && <BackToDrawing />}
          {!readOnly && (
            <>
              <HealthPanel />
              <Feeder />
              <FloatingToolbar />
              <ChecksButton />
              <ContextualToolbar />
              <AnnotationEditToolbar />
              <LibraryPopover />
              <QuickInsert />
              <TitleCellEditor />
              {quickStart && <OnboardingCard />}
            </>
          )}
        </EditorTierProvider>
      </div>
    </ContextMenuHost>
  );
}
