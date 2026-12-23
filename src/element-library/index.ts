import type { LibraryEntry } from '../model/library';

const modules = import.meta.glob<{ default: LibraryEntry }>('./*.json', {
  eager: true,
});

/** All library entries, in filesystem order. */
export const libraryEntries: LibraryEntry[] = Object.values(modules).map(
  (m) => m.default,
);

/** O(1) lookup by `LibraryEntry.id`. */
export const libraryById: Record<string, LibraryEntry> = Object.fromEntries(
  libraryEntries.map((e) => [e.id, e]),
);

/**
 * Display order and Chinese labels for palette categories.
 * Categories not listed here fall through to the end with their raw id.
 */
export const CATEGORY_ORDER: readonly string[] = [
  // The way the power goes, and with it the way a drawing is begun: where it
  // comes from, what switches and protects it, what it feeds.
  'source',
  'transformer',
  'switching',
  'protection',
  'motor-control',
  'control',
  'load',
  'instrument-transformer',
  'measurement',
  'renewable',
  'storage',
  'compensation',
  'passive',
  'grounding',
  // Buses are drawn with their own tool; what is left here is ducts and links.
  'busbar',
];

export const CATEGORY_LABELS: Record<string, string> = {
  busbar: '母线 / 接线',
  switching: '开关',
  protection: '保护',
  'motor-control': '电机控制',
  control: '控制 / 信号',
  transformer: '变压器',
  'instrument-transformer': '互感器',
  measurement: '测量仪表',
  source: '电源',
  load: '负荷',
  storage: '储能',
  compensation: '无功补偿',
  passive: '无源元件',
  grounding: '中性点接地',
  renewable: '新能源 / 电力电子',
};

/** Entries grouped by category, preserving filesystem order within each group. */
export const libraryByCategory: Record<string, LibraryEntry[]> = (() => {
  const groups: Record<string, LibraryEntry[]> = {};
  for (const entry of libraryEntries) {
    (groups[entry.category] ??= []).push(entry);
  }
  return groups;
})();
