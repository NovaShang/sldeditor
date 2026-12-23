/**
 * The File menu's actions and shortcuts, split out of `FileMenu` so a host
 * can render the menu in its own design system (see `FileMenu`).
 */

import { useEffect } from 'react';
import { fitToContentSoon } from '../canvas';
import { useLocale, useT } from '../i18n';
import { NotADrawingError, openDiagram, saveDiagram } from '../lib/file-io';
import { latinKey } from '../lib/text-entry';
import {
  hasDiagramContent,
  isDraftPersistenceOn,
  isUntouchedTemplate,
  listDraftBackups,
  restoreDraftBackup,
  useEditorStore,
} from '../store';
import { useNotice } from './use-notice';

export interface FileBackupItem {
  id: string;
  title: string;
  detail: string;
}

export interface FileActions {
  onNew: () => void;
  onOpen: () => Promise<void>;
  onSave: () => Promise<void>;
  onSaveAs: () => Promise<void>;
  /** Previous drawings the user can bring back, newest first, each with
   *  a ready-made title and detail line (time, size). Reads storage: call it
   *  when the menu opens, not on every render. */
  listBackups: () => FileBackupItem[];
  /** Put a previous drawing back; the current one is kept in the same list. */
  onRestore: (id: string) => void;
  /** The open file's name, or the editor's "Unnamed". */
  fileName: string;
  /** Menu labels in the editor's current locale. */
  labels: { file: string; new: string; open: string; save: string; saveAs: string; restore: string };
}

/**
 * The File menu's actions — New and Open (confirming before they replace a
 * drawing), Save / Save As through the OS file picker, and bringing back a
 * previous drawing — with their labels in the
 * editor's locale, for a host that renders the menu in its own design system.
 */
export function useFileActions(): FileActions {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const fileSession = useEditorStore((s) => s.fileSession);
  const loadDiagramFromFile = useEditorStore((s) => s.loadDiagramFromFile);
  const setFileSession = useEditorStore((s) => s.setFileSession);
  const setDiagram = useEditorStore((s) => s.setDiagram);

  const confirmReplace = (): boolean => {
    const { diagram } = useEditorStore.getState();
    if (!hasDiagramContent(diagram) || isUntouchedTemplate(diagram)) return true;
    const lines = [t('topbar.file.replaceConfirm')];
    if (isDraftPersistenceOn()) {
      lines.push(t('topbar.file.replaceKept', { item: t('topbar.file.restore') }));
    }
    return confirm(lines.join('\n\n'));
  };

  const onNew = () => {
    if (!confirmReplace()) return;
    // A new drawing hops its wire crossings; a drawing that predates the
    // setting keeps the look it was made with (absent = off).
    setDiagram({ version: '1', meta: { wireHops: true }, elements: [] });
    fitToContentSoon();
  };

  const onOpen = async () => {
    try {
      const result = await openDiagram();
      // Asked once a readable file is chosen: a question before the picker can
      // outlast the click that the browser requires for opening it.
      if (result && confirmReplace()) {
        loadDiagramFromFile(result.diagram, result.session);
        fitToContentSoon();
      }
    } catch (e) {
      alert(
        e instanceof NotADrawingError
          ? e.message
          : t('topbar.file.openFailed', { err: (e as Error).message }),
      );
    }
  };

  const onSave = async () => {
    try {
      const { diagram, fileSession } = useEditorStore.getState();
      const session = await saveDiagram(diagram, fileSession);
      if (!session) return;
      setFileSession(session);
      useNotice.getState().show(t('topbar.file.saved', { name: session.name }));
    } catch (e) {
      alert(t('topbar.file.saveFailed', { err: (e as Error).message }));
    }
  };

  const onSaveAs = async () => {
    try {
      const { diagram, fileSession } = useEditorStore.getState();
      const session = await saveDiagram(diagram, fileSession, { saveAs: true });
      if (!session) return;
      setFileSession(session);
      useNotice.getState().show(t('topbar.file.saved', { name: session.name }));
    } catch (e) {
      alert(t('topbar.file.saveFailed', { err: (e as Error).message }));
    }
  };

  const listBackups = (): FileBackupItem[] => {
    if (!isDraftPersistenceOn() || useEditorStore.getState().readOnly) return [];
    const time = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
    return listDraftBackups().map((b) => ({
      id: b.id,
      title: b.title ?? (b.names.join(', ') || t('common.unnamed')),
      detail: `${time.format(b.savedAt)} · ${t('topbar.file.backupItems', { n: b.elementCount })}`,
    }));
  };

  const onRestore = (id: string) => {
    if (restoreDraftBackup(id)) fitToContentSoon();
    else alert(t('topbar.file.restoreFailed'));
  };

  return {
    onNew,
    onOpen,
    onSave,
    onSaveAs,
    listBackups,
    onRestore,
    fileName: fileSession?.name ?? t('common.unnamed'),
    labels: {
      file: t('topbar.file.label'),
      new: t('topbar.file.new'),
      open: t('topbar.file.open'),
      save: t('topbar.file.save'),
      saveAs: t('topbar.file.saveAs'),
      restore: t('topbar.file.restore'),
    },
  };
}

/** ⌘O / ⌘S / ⌘⇧S (Ctrl on other platforms) for `actions`. Mount once. */
export function useFileShortcuts(
  actions: Pick<FileActions, 'onOpen' | 'onSave' | 'onSaveAs'>,
): void {
  const { onOpen, onSave, onSaveAs } = actions;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = latinKey(e).toLowerCase();
      if (k === 'o') {
        e.preventDefault();
        void onOpen();
      } else if (k === 's') {
        e.preventDefault();
        if (e.shiftKey) void onSaveAs();
        else void onSave();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onOpen, onSave, onSaveAs]);
}
