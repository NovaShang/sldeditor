/**
 * Element library popover. Visible whenever the place tool is active —
 * the FloatingToolbar's "元件" button toggles that tool, and picking an
 * entry here arms `placeKind`. Closing (X) returns to the select tool so
 * the place state and the popover stay in lockstep.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import {
  CATEGORY_ORDER,
} from '../element-library';
import { atLeast, useEditorTier } from '../hooks/editor-tier';
import { useCoarsePointer, usePhoneLandscape } from '../hooks/use-media-query';
import { barAtLeast, useBottomBar } from '../hooks/bottom-bar';
import { usePanels } from '../hooks/use-panels';
import { useLocale, useT, type LocaleKey } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { useLibT } from '../i18n/library';
import { thumbViewBox } from '../lib/symbol-thumb';
import { searchEntries, type SearchResult } from '../lib/library-search';
import { useEditorStore } from '../store';
import { isCustomKind } from '../compiler';
import { useHostActions } from '../hooks/use-host-actions';
import { OtherTypeMatches } from './OtherTypeMatches';
import { SymbolThumb } from './SymbolThumb';
import { isImeKey } from '../canvas/text-edit';
import type { LibraryEntry } from '../model/library';
import { entryFitsDiagramType } from '../model/diagram-type';
import type { DiagramType } from '../model';

const PALETTE_COLLAPSE_STORAGE_KEY = 'ole-palette-collapsed';

/**
 * Library entry IDs that should NOT appear in the palette. The bus is drawn
 * via the dedicated busbar tool (click + drag); having it in the element
 * grid would confuse users into trying to drop it like a fixed-size symbol.
 */
const PALETTE_HIDDEN_IDS = new Set<string>(['busbar']);

/**
 * Synthetic category for the symbols this document defines itself.
 *
 * Named for the DOCUMENT, not the user: a forked or shared drawing carries the
 * original author's symbols, and calling those "mine" would be a lie in the
 * one case where knowing the difference matters most. The point of separating
 * them at all is that a custom symbol is local vocabulary — it will not be in
 * anyone else's palette, and it is the only kind you can delete.
 */
const CUSTOM_CATEGORY = '__custom__';

/**
 * Group the palette by category.
 *
 * Derived from the document's merged library rather than snapshotted at module
 * load: a kind this drawing defines itself has to appear here, and it does not
 * exist until the file is open. Built-ins dominate and never change, so the
 * result is memoised on the map identity — `mergeCustomKinds` returns the
 * shipped map unchanged when a document defines nothing, which is the usual
 * case, so this recomputes approximately never.
 *
 * With `type`, only the symbols that belong in that drawing type are listed
 * (`entryFitsDiagramType`): a 3-pole contactor has no place in a single-line
 * palette, a busduct none in a circuit diagram's. Search uses the same list:
 * a search that turns up a distance relay in a circuit diagram offers a
 * symbol the drawing type has no use for.
 */
function groupByCategory(
  library: ReadonlyMap<string, LibraryEntry>,
  type?: DiagramType,
): Record<string, LibraryEntry[]> {
  const out: Record<string, LibraryEntry[]> = {};
  for (const entry of library.values()) {
    if (PALETTE_HIDDEN_IDS.has(entry.id)) continue;
    if (type && !entryFitsDiagramType(entry, type)) continue;
    const cat = isCustomKind(entry.id) ? CUSTOM_CATEGORY : entry.category;
    (out[cat] ??= []).push(entry);
  }
  return out;
}

function categoryIds(byCat: Record<string, LibraryEntry[]>, type: DiagramType): string[] {
  const known = new Set<string>([...CATEGORY_ORDER, CUSTOM_CATEGORY]);
  const order = CATEGORY_ORDER.filter((c) => byCat[c]?.length);
  // On a circuit diagram "wiring" is the terminals and the earth, in constant
  // use; on a single-line diagram it is ducts and links.
  if (type === 'circuit' && order.includes('busbar')) {
    order.splice(order.indexOf('busbar'), 1);
    order.splice(order.indexOf('control') + 1, 0, 'busbar');
  }
  const extras = Object.keys(byCat).filter((c) => !known.has(c));
  return [
    // First, and only when the document has any: the thing you just made is
    // what you are looking for, and it is at the top of the list.
    ...(byCat[CUSTOM_CATEGORY]?.length ? [CUSTOM_CATEGORY] : []),
    ...order,
    ...extras,
  ];
}

function readPaletteCollapsed(): Set<string> {
  try {
    const raw = window.localStorage.getItem(PALETTE_COLLAPSE_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr)
      ? new Set(arr.filter((x) => typeof x === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function writePaletteCollapsed(s: Set<string>) {
  try {
    window.localStorage.setItem(
      PALETTE_COLLAPSE_STORAGE_KEY,
      JSON.stringify([...s]),
    );
  } catch {
    // ignore
  }
}

/** The kinds picked last, latest first. A phone's list closes after every pick,
 *  and most drawings go back and forth between a few symbols. */
const RECENT_MAX = 4;
let recent: string[] = [];
function noteRecent(id: string): void {
  recent = [id, ...recent.filter((k) => k !== id)].slice(0, RECENT_MAX);
}

export function LibraryPopover() {
  const t = useT();
  const open = useEditorStore((s) => s.activeTool === 'place');
  const placeKind = useEditorStore((s) => s.placeKind);
  const contactArmed = useEditorStore((s) => s.placeTemplate !== null);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const outlineOpen = usePanels((s) => s.outlineOpen);
  const tier = useEditorTier();
  // A phone on its side gets the picker too: docked, the list and the canvas
  // would share the little room there is.
  const landscape = usePhoneLandscape();
  const sheet = atLeast(tier, 'dense') || landscape;
  const coarse = useCoarsePointer();
  const { mode } = useBottomBar();
  // The unified touch bar has no Select button; closing must not leave the
  // user in a tool the bar cannot show.
  const closeTo = sheet || (coarse && barAtLeast(mode, 'dense')) ? 'pan' : 'select';
  // Insets so the popover never reaches the floating chrome:
  //  - top: leave room for the TopBar     (12px gutter + 48px toolbar + 8px margin)
  //  - bottom: leave room for the bottom-toolbars / outline button
  //  - when outline is expanded, leave room for the outline panel (max ~50vh)
  const TOP_INSET = 68;
  // Outline panel max-height (when library open) is `min(40vh, ...)`, anchored
  // at bottom-3, so reserved bottom space = 40vh + 12px (anchor) + 8px (gap).
  const BOTTOM_INSET = outlineOpen
    ? 'calc(40vh + 20px)'
    : !barAtLeast(mode, 'dense')
      ? '68px'
      : coarse
        ? '130px' // …the taller bar of a narrow editor and the strip above it
        : '78px';
  const maxHeight = sheet
    ? undefined
    : `calc(100vh - ${TOP_INSET}px - ${BOTTOM_INSET})`;
  // Phone-class flow: the library is a full-canvas picker that pops up while
  // place mode is active *and* no element is armed yet. Picking an entry
  // arms `placeKind` and hides the picker so the canvas stays clear for one
  // drop after another; the touch strip names the armed kind and brings the
  // picker back, and so does the Place button.
  // "Add contact" has chosen already: the library would only lie over the
  // device. The Place tool or its key brings it.
  if (!open || contactArmed) return null;
  if (sheet && placeKind != null) return null;
  // Phone-class layout: fill the canvas area between the top bar and the
  // unified bottom bar. Wider viewports keep the classic 288px dock at the start
  // edge (left, or right under `dir=rtl`).
  const wrapperStyle: React.CSSProperties = sheet
    ? {
        top: landscape
          ? `calc(max(${TOP_INSET}px, 8px + var(--ole-top-inset, 0px)) + var(--ole-safe-top, 0px))`
          : `calc(${TOP_INSET}px + var(--ole-top-inset, 0px) + var(--ole-safe-top, 0px))`,
        insetInlineStart: 'calc(0.75rem + var(--ole-edge-start))',
        insetInlineEnd: 'calc(0.75rem + var(--ole-edge-end))',
        bottom: 'calc(4rem + var(--ole-bottom-inset, 0px) + var(--ole-safe-bottom, 0px) + 0.75rem)',
      }
    : { top: TOP_INSET };
  return (
    <div
      className={sheet ? 'absolute z-20' : 'absolute start-3 z-20'}
      style={wrapperStyle}
      data-ole-occludes={sheet ? undefined : ''}
      role="dialog"
      aria-label={t('library.title')}
    >
      <aside
        className={
          sheet
            ? 'ole-glass flex h-full w-full flex-col overflow-hidden rounded-2xl border border-border shadow-md'
            : 'ole-glass flex w-72 flex-col overflow-hidden rounded-2xl border border-border shadow-md'
        }
        style={maxHeight ? { maxHeight } : undefined}
      >
        <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-2">
          <span className="flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('library.title')}
          </span>
          <button
            type="button"
            onClick={() => setTool(closeTo)}
            className="flex items-center justify-center rounded-md p-1 text-muted-foreground pointer-coarse:-my-1.5 pointer-coarse:-me-2 pointer-coarse:size-11 hover:bg-accent hover:text-accent-foreground"
            aria-label={t('common.close')}
            title={t('common.close')}
          >
            <X className="size-3.5 pointer-coarse:size-5" />
          </button>
        </div>
        <LibraryBody sheet={sheet} close={() => setTool(closeTo)} />
      </aside>
    </div>
  );
}

function LibraryBody({ sheet, close }: { sheet: boolean; close: () => void }) {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    readPaletteCollapsed(),
  );
  const library = useEditorStore((s) => s.internal.library);
  const diagramType = useEditorStore((s) => s.internal.diagramType);
  const onCreateComponent = useHostActions((s) => s.onCreateComponent);
  const isSearching = query.trim().length > 0;
  // Browsing and search both list the document type's symbols.
  const paletteByCat = useMemo(
    () => groupByCategory(library, diagramType),
    [library, diagramType],
  );
  const browseCategories = useMemo(() => categoryIds(paletteByCat, diagramType), [paletteByCat, diagramType]);

  // Search keeps the category groups, but best matches first: within a group
  // by score (name hit > keyword > description), and the groups by their best
  // hit, so "lamp" opens on the indicator light rather than whatever group
  // happens to come first in the palette.
  const search = useMemo(() => {
    if (!isSearching) return null;
    const byCat: Record<string, LibraryEntry[]> = {};
    const best: Record<string, number> = {};
    const all: SearchResult[] = [];
    for (const [cat, entries] of Object.entries(paletteByCat)) {
      const hits = searchEntries(entries, query, locale);
      if (!hits.length) continue;
      byCat[cat] = hits.map((h) => h.entry);
      best[cat] = hits[0].score;
      all.push(...hits);
    }
    const order = browseCategories
      .filter((c) => byCat[c])
      .sort((a, b) => best[b] - best[a]);
    return { byCat, order, all };
  }, [isSearching, query, locale, paletteByCat, browseCategories]);
  const filteredByCat = search ? search.byCat : paletteByCat;
  const categories = search ? search.order : browseCategories;

  // Read when the list opens: it is gone again before it could change.
  const [lately] = useState(() => (sheet ? recent : []));
  const recentEntries = lately.flatMap((id) => {
    const entry = library.get(id);
    return entry && entryFitsDiagramType(entry, diagramType) ? [entry] : [];
  });

  const noMatch =
    isSearching && Object.values(filteredByCat).every((e) => !e?.length);

  const handleToggle = useCallback((catId: string, isOpen: boolean) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(catId);
      else next.add(catId);
      writePaletteCollapsed(next);
      return next;
    });
  }, []);

  // The row Enter takes: the first result, until the arrows move on. The rows
  // are read off the list, folded groups and other types' matches as they are.
  const list = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [moved, setMoved] = useState(false);
  const marking = isSearching || moved;
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>('details[open] li[data-kind], section li[data-kind]') ?? [])];
  useEffect(() => {
    const all = marking ? rows() : [];
    all.forEach((row, i) => row.toggleAttribute('data-marked', i === at));
    if (moved) all[at]?.scrollIntoView({ block: 'nearest' });
    return () => all.forEach((row) => row.removeAttribute('data-marked'));
  });
  const setSearch = (q: string) => {
    setQuery(q);
    setAt(0);
    setMoved(false);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeKey(e.nativeEvent)) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (query) setSearch('');
      else {
        e.currentTarget.blur();
        close();
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const last = rows().length - 1;
      const next = marking ? at + (e.key === 'ArrowDown' ? 1 : -1) : 0;
      setAt(Math.max(0, Math.min(last, next)));
      setMoved(true);
    } else if (e.key === 'Enter' && marking) {
      e.preventDefault();
      const row = rows()[at];
      if (!row) return;
      // The keys are the drawing's again: R turns what is in hand.
      e.currentTarget.blur();
      row.click();
    }
  };

  return (
    <>
      <div className="space-y-1.5 px-2 pb-1.5 pt-2">
        <SearchBox value={query} onChange={setSearch} onKeyDown={onKeyDown} />
        {onCreateComponent && (
          /* Offered here rather than in a menu because the moment you need it
             is the moment you have searched the palette and come up empty. */
          <button
            type="button"
            onClick={onCreateComponent}
            className="flex w-full cursor-pointer items-center gap-1.5 rounded-md border border-dashed border-border px-2 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors pointer-coarse:min-h-11 hover:border-solid hover:bg-accent hover:text-accent-foreground"
          >
            <Plus className="size-3.5 shrink-0" />
            <span className="truncate">{t('library.createComponent')}</span>
          </button>
        )}
      </div>
      <div ref={list} className="flex-1 overflow-y-auto px-2 pb-2">
        {search && !noMatch && <OtherTypeMatches query={query} here={search.all} />}
        {!isSearching && recentEntries.length > 0 && (
          <section className="mb-2">
            <h3 className="flex min-h-9 items-center px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('library.recent')}
            </h3>
            <ul className="space-y-px">
              {recentEntries.map((entry) => (
                <ElementRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </section>
        )}
        {noMatch ? (
          <>
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              {t('library.empty')}
            </p>
            {search && <OtherTypeMatches query={query} here={search.all} />}
          </>
        ) : (
          categories.map((catId) => {
            const entries = filteredByCat[catId];
            if (!entries?.length) return null;
            const total = paletteByCat[catId]?.length ?? entries.length;
            const label =
              catId === CUSTOM_CATEGORY
                ? t('cat.custom')
                : t(termKey(`cat.${catId}` as LocaleKey, diagramType === 'circuit'));
            const isOpen = isSearching || !collapsed.has(catId);
            return (
              <details
                key={catId}
                open={isOpen}
                className="group mb-2 last:mb-0"
                onToggle={(e) => {
                  if (isSearching) return;
                  handleToggle(
                    catId,
                    (e.currentTarget as HTMLDetailsElement).open,
                  );
                }}
              >
                <summary className="flex cursor-pointer select-none items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-semibold pointer-coarse:min-h-11 uppercase tracking-wide text-muted-foreground hover:bg-accent hover:text-accent-foreground">
                  <ChevronDown className="size-3 transition-transform [details:not([open])>summary>&]:-rotate-90" />
                  <span className="flex-1">{label}</span>
                  <CountChip>
                    {isSearching && entries.length !== total
                      ? `${entries.length}/${total}`
                      : total}
                  </CountChip>
                </summary>
                <ul className="mt-0.5 space-y-px">
                  {entries.map((entry) => (
                    <ElementRow key={entry.id} entry={entry} />
                  ))}
                </ul>
              </details>
            );
          })
        )}
      </div>
    </>
  );
}

function SearchBox({
  value,
  onChange,
  onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const t = useT();
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t('library.searchPlaceholder')}
        className="h-7 w-full rounded-md border border-border/60 bg-background/50 ps-7 pe-7 pointer-coarse:h-11 pointer-coarse:pe-11 text-xs placeholder:text-muted-foreground focus:border-border focus:outline-none focus:ring-1 focus:ring-ring"
        aria-label={t('library.searchAria')}
      />
      {value && (
        <button
          type="button"
          aria-label={t('library.clearSearch')}
          onClick={() => onChange('')}
          className="absolute end-1 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-sm p-0.5 pointer-coarse:end-0 pointer-coarse:size-11 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <X className="size-3" />
        </button>
      )}
    </div>
  );
}

function ElementRow({ entry }: { entry: LibraryEntry }) {
  const t = useT();
  const libT = useLibT();
  const name = libT(`${entry.id}.name`, entry.name);
  const custom = isCustomKind(entry.id);
  const description = libT(`${entry.id}.desc`, entry.description ?? '');
  const setTool = useEditorStore((s) => s.setActiveTool);
  const armed = useEditorStore(
    (s) => s.activeTool === 'place' && s.placeKind === entry.id,
  );
  const onDragStart = (e: React.DragEvent<HTMLLIElement>) => {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/x-oneline-kind', entry.id);
    e.dataTransfer.setData('text/plain', entry.id);
    const ghost = document.createElement('div');
    ghost.className = 'ole-glass';
    ghost.style.cssText = [
      'position:absolute',
      'top:-9999px',
      'left:-9999px',
      'width:64px',
      'height:64px',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'border-radius:12px',
      'border:1px solid var(--border)',
      'box-shadow:0 4px 12px rgba(0,0,0,0.12)',
      'color:var(--foreground)',
      'padding:8px',
    ].join(';');
    ghost.innerHTML = `<svg class="ole-symbol ole-symbol-thumb" viewBox="${thumbViewBox(entry, 48, 48)}" width="48" height="48" preserveAspectRatio="xMidYMid meet">${entry.svg}</svg>`;
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, 32, 32);
    setTimeout(() => ghost.remove(), 0);
  };

  return (
    <li
      className={`group flex cursor-grab items-center gap-2.5 rounded-md px-2 py-1 transition-colors pointer-coarse:min-h-11 hover:bg-accent data-marked:bg-accent active:cursor-grabbing ${
        armed ? 'bg-accent ring-1 ring-[var(--selection)]/60' : ''
      }`}
      draggable
      onDragStart={onDragStart}
      onClick={() => {
        noteRecent(entry.id);
        setTool('place', { placeKind: entry.id });
      }}
      role="button"
      tabIndex={0}
      aria-pressed={armed}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        noteRecent(entry.id);
        setTool('place', { placeKind: entry.id });
      }}
      data-kind={entry.id}
      title={description ? `${name} — ${description}` : `${name} — ${t('library.itemHint')}`}
    >
      <SymbolThumb entry={entry} width={48} height={32} />
      <span className="line-clamp-2 min-w-0 text-xs leading-tight text-foreground/80 group-hover:text-accent-foreground">
        {name}
      </span>
      {custom && (
        /* The group heading already says these are the document's own, but a
           search cuts across groups and this is exactly when it matters: a
           custom symbol is local vocabulary that nobody else's palette has. */
        <span
          className="ms-auto shrink-0 rounded-sm border border-border/70 px-1 py-px font-mono text-[9px] leading-none text-muted-foreground"
          title={t('library.customHint')}
        >
          {t('library.customTag')}
        </span>
      )}
    </li>
  );
}

function CountChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
      {children}
    </span>
  );
}
