/**
 * Where the editor's drawing lives between page loads.
 *
 *  - `ole-editor` (localStorage): the latest draft of any tab. What a new tab
 *    starts from.
 *  - `ole-editor` (sessionStorage): THIS tab's draft. Preferred on reload, so
 *    two tabs each keep their own drawing.
 *  - `ole-editor-backups` (localStorage): a short ring of previous drawings.
 *    A drawing goes in before something else takes its place.
 *
 * Every draft carries a `draftId`, minted at a page's first edit and again
 * whenever the document is replaced, so no two pages write under the same id
 * (a duplicated tab copies sessionStorage, so an id read from storage proves
 * nothing). The ring keeps one entry per id: two tabs edited in turn take one
 * place each, not one per switch.
 *
 * This module owns the storage only. `store.ts` decides when to call it.
 * Storage can be blocked, full or corrupt at any time: nothing here throws.
 */

import { isBlankPage } from '../lib/blank-page';
import type { DiagramFile } from '../model';

export const DRAFT_KEY = 'ole-editor';
export const BACKUPS_KEY = 'ole-editor-backups';
/** Persisted-state version; the payload keeps zustand's `{ state, version }`. */
export const DRAFT_VERSION = 2;
const MAX_BACKUPS = 30;
/**
 * Characters the ring may take of the about 5M a browser allows per origin,
 * which the live draft and the host share. The newest entry is exempt. The
 * rest is not a reserve anyone has to stay within: whoever runs out of room
 * takes it from the oldest entries (`withBackupRoom`).
 */
const MAX_BACKUP_CHARS = 3_000_000;

export interface DraftBackup {
  id: string;
  /** When the drawing was put aside (epoch ms). */
  savedAt: number;
  title: string | null;
  /** The first few names in it, to tell untitled drawings apart. */
  names: string[];
  /** Things drawn: devices, buses and annotations. */
  elementCount: number;
}

interface StoredBackup {
  id: string;
  draftId?: string;
  savedAt: number;
  diagram: DiagramFile;
}

export interface DraftPayload<S extends { diagram: DiagramFile } = { diagram: DiagramFile }> {
  state: S;
  version: number;
  draftId?: string;
  /** The drawing is a template nobody has changed yet. */
  untouched?: boolean;
}

/** True when there is anything to export or print, an empty sheet included.
 *  What a user would miss: `isBlankPage`. */
export function hasDiagramContent(d: DiagramFile): boolean {
  return [d.elements, d.buses, d.junctions, d.wires, d.annotations, d.sheets].some(
    (list) => (list?.length ?? 0) > 0,
  );
}

const countDrawn = (d: DiagramFile): number =>
  d.elements.length + (d.buses?.length ?? 0) + (d.annotations?.length ?? 0);

const newId = (): string =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// ---- Raw storage access ----------------------------------------------------

type Area = 'localStorage' | 'sessionStorage';

function read(area: Area, key: string): string | null {
  try {
    return globalThis[area]?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(area: Area, key: string, value: string): boolean {
  try {
    const store = globalThis[area];
    if (!store) return false;
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(area: Area, key: string): void {
  try {
    globalThis[area]?.removeItem(key);
  } catch {
    // blocked storage: nothing to remove
  }
}

const isDiagram = (d: unknown): d is DiagramFile =>
  !!d && typeof d === 'object' && Array.isArray((d as DiagramFile).elements);

function parsePayload(raw: string | null): DraftPayload | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as DraftPayload | null;
    return p && isDiagram(p.state?.diagram) ? p : null;
  } catch {
    return null;
  }
}

// ---- Ring of previous drawings ---------------------------------------------

/** Newest first. */
function readBackups(): StoredBackup[] {
  try {
    const list = JSON.parse(read('localStorage', BACKUPS_KEY) ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return (list as StoredBackup[]).filter(
      (b) => !!b && typeof b.id === 'string' && isDiagram(b.diagram),
    );
  } catch {
    return [];
  }
}

/**
 * Put a drawing at the front of the ring. An entry with the same content or
 * from the same draft gives way to it; the oldest are dropped to fit. Returns
 * false (ring unchanged) when storage will not take it. `mayBeOlder`: another
 * page may have carried this draft further, so its entry stays.
 */
export function pushBackup(diagram: DiagramFile, draftId?: string, mayBeOlder = false): boolean {
  const json = JSON.stringify(diagram);
  const kept = readBackups().filter(
    (b) => (mayBeOlder || !draftId || b.draftId !== draftId) && JSON.stringify(b.diagram) !== json,
  );
  const list = [{ id: newId(), draftId, savedAt: Date.now(), diagram }, ...kept].slice(0, MAX_BACKUPS);
  for (;;) {
    const raw = JSON.stringify(list);
    const fits = raw.length <= MAX_BACKUP_CHARS || list.length === 1;
    if (fits && write('localStorage', BACKUPS_KEY, raw)) return true;
    if (list.length === 1) return false;
    list.pop();
  }
}

/**
 * Run a write to localStorage that must not fail for want of room: while it
 * does, the oldest previous drawing gives way and it is tried again. `save`
 * returns true once it has written; false here means even an empty ring did
 * not help, and the ring is then left as it was.
 */
export function withBackupRoom(save: () => boolean): boolean {
  if (save()) return true;
  const before = read('localStorage', BACKUPS_KEY);
  const list = readBackups();
  while (list.length > 0) {
    list.pop();
    if (list.length === 0) remove('localStorage', BACKUPS_KEY);
    else if (!write('localStorage', BACKUPS_KEY, JSON.stringify(list))) break;
    if (save()) return true;
  }
  if (before !== null) write('localStorage', BACKUPS_KEY, before);
  return false;
}

export function listDraftBackups(): DraftBackup[] {
  return readBackups().map((b) => ({
    id: b.id,
    savedAt: b.savedAt,
    title: b.diagram.meta?.title?.trim() || null,
    names: firstNames(b.diagram),
    elementCount: countDrawn(b.diagram),
  }));
}

function firstNames(d: DiagramFile): string[] {
  const out = new Set<string>();
  for (const { name } of [...(d.buses ?? []), ...d.elements]) {
    const line = name?.split('\n')[0].trim();
    if (line) out.add(line);
    if (out.size === 3) break;
  }
  return [...out];
}

export function readBackup(id: string): DiagramFile | null {
  return readBackups().find((b) => b.id === id)?.diagram ?? null;
}

// ---- This tab's draft ------------------------------------------------------

let draftId = newId();
/** Loaded and not edited here yet: the id is still that of the page that wrote it. */
let borrowedId = false;
/** The shared slot as this tab last read or wrote it. Anything else found
 *  there was written by another tab. */
let lastShared: string | null = null;

/** The document was replaced: what follows is a different drawing. */
export function startNewDraft(): void {
  draftId = newId();
  borrowedId = false;
}

/** Put this tab's drawing into the ring. */
export function pushOwnDraft(diagram: DiagramFile): boolean {
  return pushBackup(diagram, draftId, borrowedId);
}

/** This tab's stored draft (else the latest of any tab), without adopting it. */
export function peekDraft(): DraftPayload | null {
  return (
    parsePayload(read('sessionStorage', DRAFT_KEY)) ?? parsePayload(read('localStorage', DRAFT_KEY))
  );
}

/** Read the draft this tab continues with. */
export function loadDraft(): DraftPayload | null {
  startNewDraft();
  const draft = peekDraft();
  if (draft?.draftId) {
    draftId = draft.draftId;
    borrowedId = true;
  }
  const rawShared = read('localStorage', DRAFT_KEY);
  const shared = parsePayload(rawShared);
  // Only a slot holding the very drawing we load is ours to overwrite.
  lastShared =
    draft && shared && JSON.stringify(shared.state.diagram) === JSON.stringify(draft.state.diagram)
      ? rawShared
      : null;
  return draft;
}

const serialize = (state: DraftPayload['state'], untouched: boolean): string =>
  JSON.stringify({
    state,
    version: DRAFT_VERSION,
    draftId,
    ...(untouched ? { untouched } : {}),
  } satisfies DraftPayload);

/** Write this tab's draft. Returns false when no storage took it. */
export function saveDraft(state: DraftPayload['state'], untouched = false): boolean {
  if (borrowedId) startNewDraft();
  const raw = serialize(state, untouched);
  const shared = saveShared(state.diagram, raw);
  const own = write('sessionStorage', DRAFT_KEY, raw);
  // An older copy left in the tab would win over the newer shared draft.
  if (!own && shared) remove('sessionStorage', DRAFT_KEY);
  return own || shared;
}

/** Keep this tab's own copy, leaving the shared slot alone. */
export function saveTabDraft(state: DraftPayload['state'], untouched = false): void {
  write('sessionStorage', DRAFT_KEY, serialize(state, untouched));
}

function saveShared(diagram: DiagramFile, raw: string): boolean {
  const current = read('localStorage', DRAFT_KEY);
  if (current !== null && current !== lastShared) {
    const other = parsePayload(current);
    if (
      other &&
      !isBlankPage(other.state.diagram) &&
      JSON.stringify(other.state.diagram) !== JSON.stringify(diagram)
    ) {
      // An empty canvas has nothing worth another tab's place.
      if (isBlankPage(diagram)) return false;
      // A template as it came opens again from where it came from.
      if (!other.untouched) pushBackup(other.state.diagram, other.draftId);
    }
  }
  // The live drawing comes before the oldest backups.
  if (!withBackupRoom(() => write('localStorage', DRAFT_KEY, raw))) return false;
  lastShared = raw;
  return true;
}
