/**
 * Actions the embedding app provides that the editor itself cannot implement.
 *
 * "Create a component" is the first: authoring a symbol means asking the AI
 * agent, and the agent lives in the host application, not in this package. The
 * editor owns the affordance — the button belongs in the component palette,
 * next to the symbols it will sit among — while the host owns what happens
 * when it is pressed.
 *
 * A tiny store rather than a prop threaded through EditorShell → RightPanel →
 * LibraryPopover: the callback is set once by the embedder and read in one
 * deep leaf, which is exactly the shape prop-drilling handles worst. Mirrors
 * `useLocale`, which solves the same problem for the same reason.
 */

import type { ReactNode } from 'react';
import { create } from 'zustand';

export interface HostActions {
  /**
   * Open the host's "describe the component you need" flow. Absent means the
   * host has no agent wired up (the standalone editor, the read-only viewer),
   * and the palette simply does not offer the button.
   */
  onCreateComponent: (() => void) | null;
  /**
   * Told when the user opens a health-check issue, ignores or restores one,
   * or applies its one-click fix (`fix`: Connect on a wire end that only looks
   * joined), so a host can measure whether flagged problems get looked at and
   * fixed. Absent = nobody listening.
   */
  onHealthEvent: ((e: HealthEvent) => void) | null;
  /**
   * Export one drawing sheet (the sheet inspector's "Export this sheet").
   * Exporting is the host's job — file formats, download, analytics — so the
   * editor only says which sheet. Absent = no export, and the button is not
   * offered.
   */
  onExportSheet: ((sheetId: string) => void) | null;
  /**
   * The host's own entries, listed at the end of the menu behind the eye. On
   * a phone every floating button a host adds beside the editor covers part of
   * the canvas; these give it a place to fold them into instead. While the
   * phone's toolbar shows, it carries `data-ole-unified-bar`, so the host can
   * hide its floating buttons on that.
   */
  menuItems: readonly HostMenuItem[];
  /** "Ask the AI" beside the selection: what the user wants done with it, for
   *  the host's assistant. Absent = the button is not offered. */
  onAskAi: ((text: string) => void) | null;
  /** What the host calls the project the drawing belongs to; the title block of
   *  a first sheet starts with it. */
  projectName: string | null;
}

export interface HostMenuItem {
  id: string;
  label: string;
  /** A 16px icon (lucide-style `<Icon />`); sized by the menu. */
  icon?: ReactNode;
  onSelect: () => void;
}

export interface HealthEvent {
  type: 'open' | 'dismiss' | 'restore' | 'fix';
  issueId: string;
  code: string;
}

interface HostActionsState extends HostActions {
  setHostActions: (actions: Partial<HostActions>) => void;
}

export const useHostActions = create<HostActionsState>((set) => ({
  onCreateComponent: null,
  onHealthEvent: null,
  onExportSheet: null,
  menuItems: [],
  onAskAi: null,
  projectName: null,
  setHostActions: (actions) => set(actions),
}));
