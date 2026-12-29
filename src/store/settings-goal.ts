/** Which part of the settings card a press on a sheet asked for. */

import { create } from 'zustand';

export type SettingsPart = 'sheet' | 'title';

interface SettingsGoalState {
  part: SettingsPart | null;
  /** Another one each time. */
  key: number;
  ask: (part: SettingsPart) => void;
  done: () => void;
}

export const useSettingsGoal = create<SettingsGoalState>((set) => ({
  part: null,
  key: 0,
  ask: (part) => set((s) => ({ part, key: s.key + 1 })),
  done: () => set({ part: null }),
}));
