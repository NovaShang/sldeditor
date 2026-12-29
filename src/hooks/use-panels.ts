/**
 * Tiny Zustand store for cross-component panel open/closed state.
 *
 * The library popover is no longer tracked here — it follows the editor's
 * active tool (`activeTool === 'place'`) so the toolbar button behaves like
 * any other mutually-exclusive tool.
 */

import { create } from 'zustand';

const STORAGE_KEY = 'ole-panel-open';

interface Persisted {
  /** Health-check markers on the canvas. Absent = on (the default). */
  health?: boolean;
}

export type ChecksPage = 'problems' | 'outline';

interface PanelState {
  /** Show health-check markers and load figures on the canvas. Default on:
   *  the check is the point of the feature, and it can be switched off. */
  healthMarkers: boolean;
  /** Load totals beside busbars and transformers on the canvas. */
  healthFigures: boolean;
  setHealthFigures: (on: boolean) => void;
  setHealthMarkers: (on: boolean) => void;
  /** Checks panel open, and the issue it should scroll to (a marker click). */
  healthOpen: boolean;
  healthFocus: string | null;
  /** Its page: what is wrong, or every device in a list. */
  checksPage: ChecksPage;
  setChecksPage: (page: ChecksPage) => void;
  setHealthOpen: (open: boolean, focus?: string | null) => void;
  /** Height of the checks panel while it stands in the end column, px. The
   *  properties above it end where it begins. */
  healthHeight: number;
  setHealthHeight: (px: number) => void;
  /** Phone: the properties are unfolded from the line that names what is
   *  selected. Stays so from one selection to the next, until folded. */
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
  /** What the window shows: the drawing, or its circuits in a table. */
  mainView: 'drawing' | 'table';
  setMainView: (view: 'drawing' | 'table') => void;
  /** What the table is asked to show: the row it belongs to is marked. `key`:
   *  another one each time. */
  tableGoal: { id: string; key: number } | null;
  /** Height of the card at the top end while there is one, px. */
  cardHeight: number;
  cardWidth: number;
  /** Phone: the card of what is selected stands where the toolbar is. */
  cardCoversBar: boolean;
}

/** Load totals stand on the drawing only for those who asked for them in the
 *  checks panel, which always has them. `true` puts them there for everyone. */
const FIGURES_BY_DEFAULT = false;

function readInitial(): Pick<PanelState, 'healthMarkers' | 'healthFigures'> {
  const fallback = { healthMarkers: true, healthFigures: FIGURES_BY_DEFAULT };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const obj = JSON.parse(raw) as unknown;
    if (typeof obj !== 'object' || obj === null) return fallback;
    const o = obj as Record<string, unknown>;
    return { healthMarkers: o.health !== false, healthFigures: typeof o.figures === 'boolean' ? o.figures : FIGURES_BY_DEFAULT };
  } catch {
    return fallback;
  }
}

function persist(s: { healthMarkers: boolean; healthFigures: boolean }): void {
  try {
    const data: Persisted = { ...(s.healthMarkers ? {} : { health: false }),
      ...(s.healthFigures === FIGURES_BY_DEFAULT ? {} : { figures: s.healthFigures }) };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore quota / disabled storage
  }
}

export const usePanels = create<PanelState>((set, get) => ({
  ...readInitial(),
  setHealthMarkers: (healthMarkers) => {
    set({ healthMarkers });
    persist(get());
  },
  setHealthFigures: (healthFigures) => {
    set({ healthFigures });
    persist(get());
  },
  healthOpen: false,
  healthFocus: null,
  checksPage: 'problems',
  setChecksPage: (checksPage) => set({ checksPage }),
  setHealthOpen: (healthOpen, focus = null) =>
    set({ healthOpen, healthFocus: focus, ...(healthOpen ? { checksPage: 'problems' } : {}) }),
  healthHeight: 0,
  setHealthHeight: (healthHeight) => set({ healthHeight }),
  inspectorOpen: false,
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
  mainView: 'drawing',
  setMainView: (mainView) => set({ mainView, tableGoal: null }),
  tableGoal: null,
  cardHeight: 0,
  cardWidth: 0,
  cardCoversBar: false,
}));
