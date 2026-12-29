/**
 * The grid: seeing it and snapping to it are two switches, kept in the browser.
 * `G` and `Shift+G` work them from the keyboard (see `nav/grid-state`).
 */

import { create } from 'zustand';

export const GRID_SIZE = 10;

const KEYS = { shown: 'ole-grid', snap: 'ole-snap' } as const;

function read(key: string): boolean {
  try {
    return window.localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

interface GridState {
  shown: boolean;
  snap: boolean;
  toggle: (what: keyof typeof KEYS) => void;
}

export const useGrid = create<GridState>((set, get) => ({
  shown: read(KEYS.shown),
  snap: read(KEYS.snap),
  toggle: (what) => {
    const on = !get()[what];
    set({ [what]: on });
    try {
      window.localStorage.setItem(KEYS[what], on ? '1' : '0');
    } catch {
      // ignore
    }
  },
}));

export function isSnapEnabled(): boolean {
  if (typeof document === 'undefined') return true;
  return document.querySelector('.ole-canvas-root') !== null && useGrid.getState().snap;
}

export function snap(v: number): number {
  return isSnapEnabled() ? Math.round(v / GRID_SIZE) * GRID_SIZE : v;
}

export function snapPoint(p: [number, number]): [number, number] {
  return [snap(p[0]), snap(p[1])];
}
