import { useEffect, useRef } from 'react';
import { EditorShell } from './components/EditorShell';
import { useKeyboardShortcuts } from './canvas';
import { fitToSheetSoon } from './canvas/sheet-nav';
import { finishTextEdit, saveFieldsBeforeLeaving } from './canvas/text-edit';
import type { DiagramFile } from './model';
import { hasDiagramContent, keepTabDraft, useEditorStore } from './store';
import { useLocale, type Locale } from './i18n';
import { applyTheme, type Theme } from './hooks/use-theme';
import { useHostActions, type HealthEvent, type HostMenuItem } from './hooks/use-host-actions';
import { usePrintDrawing } from './hooks/use-print-drawing';
import { useToolUseReporter, type ToolUseEvent } from './hooks/use-tool-use';
import { useNoPageZoom } from './hooks/use-no-page-zoom';

export interface OneLineEditorProps {
  className?: string;
  /** Initial DiagramFile to render. Re-renders when this reference changes. */
  diagram?: DiagramFile;
  /**
   * Render as a view-only viewer: full pan/zoom/touch gestures and
   * fit-to-content on load are preserved, but every editing interaction and
   * all editing chrome are disabled. In this mode the passed `diagram` always
   * wins over any persisted document, and nothing is written to storage.
   */
  readOnly?: boolean;
  /**
   * Force the editor's UI language. When omitted, falls back to the user's
   * previous choice (localStorage) or the browser's locale. When set, the
   * embedder owns the language and any change to this prop is mirrored into
   * the locale store.
   */
  locale?: Locale;
  /**
   * Force the editor's color mode. When omitted, uses the user's previous
   * choice or OS `prefers-color-scheme`. Applied via the `dark` class on
   * `<html>` (the standard Tailwind pattern), so embedding hosts that share
   * the same documentElement will see the same class.
   */
  theme?: Theme;
  /**
   * Open the host's "create a component" flow, surfaced as a button in the
   * component palette. Authoring a symbol means asking an AI agent, which
   * lives in the embedding app — the editor owns the affordance, the host owns
   * the behaviour. Omit it and the button is not offered.
   */
  onCreateComponent?: () => void;
  /** Health-check interactions (opened an issue, marked one intentional,
   *  restored one), for host analytics. */
  onHealthEvent?: (e: HealthEvent) => void;
  /** Export one drawing sheet, offered as "Export this sheet" in the sheet
   *  inspector. Omit it and the button is not offered. */
  onExportSheet?: (sheetId: string) => void;
  /**
   * The user activated a drawing tool (wire, busbar/rail, place, junction,
   * text, rect, …), for host analytics. Once per activation — switching to a
   * tool, not every stroke drawn with it; `select`/`pan` are not reported, and
   * nothing is in `readOnly` mode. Throwing from it is swallowed.
   * Completed circuit gestures (add contact, quick insert, drop on a wire,
   * rail branch / hang) are reported through it too, with `kind: 'gesture'`.
   */
  onToolUse?: (e: ToolUseEvent) => void;
  /**
   * Extra entries for the menu behind the eye on a phone, after the editor's
   * own: somewhere to fold a host's floating buttons (help, feedback) on a
   * screen too small for them. While the phone's toolbar is showing it
   * carries `data-ole-unified-bar`, so the host can hide the floating
   * originals with `:has([data-ole-unified-bar])`.
   */
  menuItems?: readonly HostMenuItem[];
  /** "Ask the AI", the first button beside a selection. Leave it out in a host
   *  without an assistant. */
  onAskAi?: (text: string) => void;
  /** The project the drawing belongs to, for the title block of its first
   *  sheet. Leave it out while it has no name of its own. */
  projectName?: string;
  /**
   * The browser's Print (Ctrl/Cmd+P) prints the drawing, one page per sheet,
   * instead of the web page around it. On by default; it applies only while
   * the editor fills most of the window. `false` leaves printing to the host.
   */
  printDrawing?: boolean;
}

const NO_ITEMS: readonly HostMenuItem[] = [];

export function OneLineEditor({
  className,
  diagram,
  readOnly,
  locale,
  theme,
  onCreateComponent,
  onHealthEvent,
  onExportSheet,
  onToolUse,
  menuItems,
  onAskAi,
  projectName,
  printDrawing = true,
}: OneLineEditorProps) {
  useToolUseReporter(onToolUse, readOnly);
  const rootRef = useRef<HTMLDivElement>(null);
  usePrintDrawing(rootRef, printDrawing);

  useEffect(() => {
    useHostActions.getState().setHostActions({
      onCreateComponent: readOnly ? null : (onCreateComponent ?? null),
      onHealthEvent: readOnly ? null : (onHealthEvent ?? null),
      onExportSheet: readOnly ? null : (onExportSheet ?? null),
      menuItems: readOnly ? NO_ITEMS : (menuItems ?? NO_ITEMS),
      onAskAi: readOnly ? null : (onAskAi ?? null),
    });
  }, [onCreateComponent, onHealthEvent, onExportSheet, menuItems, onAskAi, readOnly]);

  useEffect(() => {
    useHostActions.getState().setHostActions({ projectName: projectName ?? null });
  }, [projectName]);

  // Keep the store's view-only flag in sync with the prop. Declared before the
  // seed effect so it runs first (effect order = declaration order) — by the
  // time we force-seed below, storage writes are already suppressed.
  useEffect(() => {
    useEditorStore.getState().setReadOnly(!!readOnly);
  }, [readOnly]);

  useEffect(() => {
    if (!diagram) return;
    if (readOnly) {
      // Viewer: the passed diagram always wins over any persisted document,
      // and we switch to the hand (pan) tool for a clean view-only cursor.
      useEditorStore.getState().setDiagram(diagram);
      useEditorStore.getState().setActiveTool('pan');
      return;
    }
    // Editor: don't clobber persisted/in-progress work on remount or HMR. Only
    // seed the initial diagram if the store is empty (first visit / cleared
    // storage). Consumers wanting to force-replace can call setDiagram
    // imperatively.
    if (!hasDiagramContent(useEditorStore.getState().diagram)) {
      useEditorStore.getState().setDiagram(diagram);
    }
  }, [diagram, readOnly]);

  // Another tab can only take over the shared draft while this one is in the
  // background, so that is when this tab puts its own copy aside.
  useEffect(() => {
    if (readOnly) return;
    // Text still in an open editor goes into the drawing first; capture, so
    // that it is there before a host saves on the same event.
    const keep = () => {
      finishTextEdit();
      saveFieldsBeforeLeaving();
      keepTabDraft();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') keep();
    };
    window.addEventListener('visibilitychange', onHide, true);
    window.addEventListener('pagehide', keep, true);
    return () => {
      window.removeEventListener('visibilitychange', onHide, true);
      window.removeEventListener('pagehide', keep, true);
    };
  }, [readOnly]);

  useEffect(() => {
    if (locale) useLocale.getState().setLocale(locale);
  }, [locale]);

  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  // Reset the viewport to fit the diagram on first mount — covers both the
  // fresh-seed path above and the case where persisted state rehydrated a
  // diagram from a previous session. `fitToSheetSoon` waits a few frames
  // for the canvas DOM to attach.
  useEffect(() => {
    fitToSheetSoon({ first: true });
  }, []);

  useKeyboardShortcuts();
  useNoPageZoom(rootRef);

  return (
    <div ref={rootRef} className={`ole-root ${className ?? 'h-full w-full'}`}>
      <EditorShell />
    </div>
  );
}
