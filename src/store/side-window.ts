/** The window beside the drawing ("look at it alongside"): one at a time. */

import type { ReactNode } from 'react';
import { create } from 'zustand';
import { onOtherDocument } from './on-document';

export interface SideView {
  /** Remembers its size under this name. */
  id: string;
  title: string;
  /** Small text at the end of its head. */
  hint?: string;
  /** Buttons in its head, before the close button. */
  actions?: ReactNode;
  content: ReactNode;
  onClose?: () => void;
}

interface SideWindowState {
  view: SideView | null;
  /** Opens it, or takes the place of the one that is open. */
  open: (view: SideView) => void;
  /** With an id, only when that one is open. */
  close: (id?: string) => void;
}

export const useSideWindow = create<SideWindowState>((set, get) => ({
  view: null,
  open: (view) => {
    const before = get().view;
    if (before && before.id !== view.id) before.onClose?.();
    set({ view });
  },
  close: (id) => {
    const { view } = get();
    if (!view || (id !== undefined && view.id !== id)) return;
    set({ view: null });
    view.onClose?.();
  },
}));

// It is about the drawing that was open.
onOtherDocument(() => useSideWindow.getState().close());
