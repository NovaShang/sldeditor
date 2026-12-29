/**
 * What the wheel does on this device, kept in the browser: whether a trackpad
 * has given itself away here (see `wheel-input`), and what the user chose.
 */

import { create } from 'zustand';

/** `auto` goes by the device; the others are the user's word. */
export type WheelChoice = 'auto' | 'zoom' | 'pan';

const KEYS = { trackpad: 'ole-trackpad', choice: 'ole-wheel' } as const;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}
function readChoice(): WheelChoice {
  const v = read(KEYS.choice);
  return v === 'zoom' || v === 'pan' ? v : 'auto';
}

interface WheelDeviceState {
  trackpad: boolean;
  choice: WheelChoice;
  setTrackpad: (trackpad: boolean) => void;
  choose: (choice: WheelChoice) => void;
}

export const useWheelDevice = create<WheelDeviceState>((set, get) => ({
  trackpad: read(KEYS.trackpad) === '1',
  choice: readChoice(),
  setTrackpad: (trackpad) => {
    if (get().trackpad === trackpad) return;
    set({ trackpad });
    write(KEYS.trackpad, trackpad ? '1' : '0');
  },
  choose: (choice) => {
    set({ choice });
    write(KEYS.choice, choice);
  },
}));
