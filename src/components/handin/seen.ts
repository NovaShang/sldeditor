/**
 * What has been shown before an export already, so that the same list does not
 * open by itself a second time. By the host's name for the document, kept in
 * the browser; without one, for as long as this document is open.
 */

import { useEditorStore } from '../../store';
import type { HandinItem } from './items';

const STORAGE_KEY = 'ole-handin-seen';
/** The documents used last. */
const MAX_DOCS = 40;
const MAX_KEYS = 2000;

let here: { root: object; keys: Set<string> } | null = null;

/** The state this document was opened in: the same through all edits. */
function rootOf(): object {
  const { past, diagram } = useEditorStore.getState();
  return past[0] ?? diagram;
}

type Kept = Record<string, string[]>;
function read(): Kept {
  try {
    const all = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown;
    return typeof all === 'object' && all !== null ? (all as Kept) : {};
  } catch {
    return {};
  }
}

function seenIn(doc: string | undefined): ReadonlySet<string> {
  const kept = doc === undefined ? undefined : read()[doc];
  if (Array.isArray(kept)) return new Set(kept);
  return here?.root === rootOf() ? here.keys : new Set();
}

const keysOf = (items: readonly HandinItem[]) => items.flatMap((i) => i.ones.map((o) => o.key));

/** Whether there is something to say that has not been said. */
export function isNew(doc: string | undefined, items: readonly HandinItem[]): boolean {
  const loud = keysOf(items.filter((i) => !i.quiet));
  if (!loud.length) return false;
  const seen = seenIn(doc);
  return loud.some((k) => !seen.has(k));
}

export function markSeen(doc: string | undefined, items: readonly HandinItem[]): void {
  // Added to what was shown before: one sheet has less to say than all.
  const keys = [...new Set([...seenIn(doc), ...keysOf(items)])].slice(-MAX_KEYS);
  here = { root: rootOf(), keys: new Set(keys) };
  if (doc === undefined) return;
  const { [doc]: _old, ...rest } = read();
  const all = [...Object.entries(rest).slice(1 - MAX_DOCS), [doc, keys]];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(all)));
  } catch {
    // no storage: for as long as it is open
  }
}
