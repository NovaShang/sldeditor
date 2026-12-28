/**
 * The symbol library, over the toolbar. Open while the place tool is in hand
 * and nothing is picked: picking arms `placeKind` and puts the library away,
 * so the drawing is clear for one drop after another. From a phone's bottom
 * edge it comes up as a sheet.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORY_ORDER,
} from '../element-library';
import { useCoarsePointer } from '../hooks/use-media-query';
import { usePhoneShell } from '../hooks/use-phone';
import { useLocale, useT, type LocaleKey } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { useLibT } from '../i18n/library';
import { thumbViewBox } from '../lib/symbol-thumb';
import { searchEntries, type SearchResult } from '../lib/library-search';
import { useEditorStore, type ToolId } from '../store';
import { isCustomKind } from '../compiler';
import { useHostActions } from '../hooks/use-host-actions';
import { OtherTypeMatches } from './OtherTypeMatches';
import { SymbolThumb } from './SymbolThumb';
import { isImeKey } from '../canvas/text-edit';
import type { LibraryEntry } from '../model/library';
import { entryFitsDiagramType } from '../model/diagram-type';
import { isCircuitDiagram, type DiagramType } from '../model';
import { DownCaret, Sm, Ti } from './shell/icons';
import { layoutAll, useNumberWires } from './shell/tidy';
import { toolFor } from './shell/tools';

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

/** The kinds picked last, latest first. The list closes after every pick, and most drawings go back and forth between a few symbols. */
const RECENT_MAX = 6;
let recent: string[] = [];
function noteRecent(id: string): void {
  recent = [id, ...recent.filter((k) => k !== id)].slice(0, RECENT_MAX);
}

export function LibraryPopover() {
  const t = useT();
  const open = useEditorStore((s) => s.activeTool === 'place' && !s.placeKind);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const phone = usePhoneShell();
  const coarse = useCoarsePointer();
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setTool(phone && coarse ? 'pan' : 'select'), [setTool, phone, coarse]);

  // A press on the drawing puts it away, and does nothing else there.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element | null;
      if (!at?.closest?.('.ole-canvas-root') || at.closest('.ole-lib')) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open, close]);

  if (!open) return null;
  return (
    <div
      ref={ref}
      className={phone ? 'ole-lib phone' : 'ole-lib'}
      role="dialog"
      aria-label={t('library.title')}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <aside className="ole-glass ole-f">
        <LibraryBody sheet={phone} close={close} />
      </aside>
    </div>
  );
}

/** Tools that have no cell of their own on a phone's bar, and the joint, which
 *  has none on any. */
function DrawingTools({ phone, close }: { phone: boolean; close: () => void }) {
  const t = useT();
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const setTool = useEditorStore((s) => s.setActiveTool);
  const empty = useEditorStore((s) => s.diagram.elements.length === 0);
  const numbering = useNumberWires();
  const ids: ToolId[] = phone && !circuit ? ['busbar', 'junction'] : ['junction'];
  return (
    <section>
      <h3>{t('library.draw')}</h3>
      <div className="gr">
        {ids.map((id) => {
          const def = toolFor(id, circuit);
          return (
            <button key={id} type="button" title={t(def.use)} onClick={() => setTool(id)}>
              <Ti name={def.icon} />
              <span className="n">{t(def.name)}</span>
            </button>
          );
        })}
        {phone && (
          <button
            type="button"
            disabled={circuit ? numbering.disabled : empty}
            onClick={() => {
              close();
              if (circuit) numbering.run();
              else layoutAll();
            }}
          >
            <Ti name={circuit ? 'number' : 'tidy'} />
            <span className="n">{t(circuit ? 'circuit.numberWires' : 'layout.allAuto')}</span>
          </button>
        )}
      </div>
    </section>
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
  const [lately] = useState(() => recent);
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
      <label className="q">
        <Sm name="search" />
        <input
          type="text"
          value={query}
          autoComplete="off"
          // On a phone it would bring up the keyboard over the list.
          autoFocus={!sheet}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('library.searchPlaceholder')}
          aria-label={t('library.searchAria')}
        />
        {query && (
          <button type="button" aria-label={t('library.clearSearch')} onClick={() => setSearch('')}>
            <Sm name="close" />
          </button>
        )}
      </label>
      <div ref={list} className="ls">
        {search && !noMatch && <OtherTypeMatches query={query} here={search.all} />}
        {!isSearching && <DrawingTools phone={sheet} close={close} />}
        {!isSearching && recentEntries.length > 0 && (
          <section>
            <h3>{t('library.recent')}</h3>
            <ul className="gr">
              {recentEntries.map((entry) => (
                <ElementRow key={entry.id} entry={entry} />
              ))}
            </ul>
          </section>
        )}
        {noMatch ? (
          <>
            <p className="none">{t('library.empty')}</p>
            {search && <OtherTypeMatches query={query} here={search.all} />}
          </>
        ) : (
          categories.map((catId) => {
            const entries = filteredByCat[catId];
            if (!entries?.length) return null;
            const label =
              catId === CUSTOM_CATEGORY
                ? t('cat.custom')
                : t(termKey(`cat.${catId}` as LocaleKey, diagramType === 'circuit'));
            const isOpen = isSearching || !collapsed.has(catId);
            return (
              <details
                key={catId}
                open={isOpen}
                onToggle={(e) => {
                  if (isSearching) return;
                  handleToggle(catId, (e.currentTarget as HTMLDetailsElement).open);
                }}
              >
                <summary>
                  {label}
                  <DownCaret />
                </summary>
                <ul className="gr">
                  {entries.map((entry) => (
                    <ElementRow key={entry.id} entry={entry} />
                  ))}
                </ul>
              </details>
            );
          })
        )}
      </div>
      {onCreateComponent && (
        /* Offered here rather than in a menu because the moment you need it
           is the moment you have searched the palette and come up empty. */
        <button type="button" onClick={onCreateComponent} className="more">
          <Ti name="plus" />
          {t('library.createComponent')}
        </button>
      )}
    </>
  );
}

function ElementRow({ entry }: { entry: LibraryEntry }) {
  const t = useT();
  const libT = useLibT();
  const name = libT(`${entry.id}.name`, entry.name);
  const custom = isCustomKind(entry.id);
  const description = libT(`${entry.id}.desc`, entry.description ?? '');
  const setTool = useEditorStore((s) => s.setActiveTool);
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
      draggable
      onDragStart={(e) => {
        onDragStart(e);
        // It must stay on the page for the drag to go on, but not in its way.
        const el = e.currentTarget.closest<HTMLElement>('.ole-lib');
        setTimeout(() => el?.setAttribute('data-dragging', ''), 0);
      }}
      onDragEnd={() => setTool('select')}
      onClick={() => {
        noteRecent(entry.id);
        setTool('place', { placeKind: entry.id });
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        noteRecent(entry.id);
        setTool('place', { placeKind: entry.id });
      }}
      data-kind={entry.id}
      title={description ? `${name}\n${description}` : `${name}\n${t('library.itemHint')}`}
    >
      <SymbolThumb entry={entry} width={36} height={36} />
      <span className="n">{name}</span>
      {/* The group heading says these are the document's own, but a search cuts
          across groups, and nobody else's library has them. */}
      {custom && <i className="own-mark" title={t('library.customHint')} aria-label={t('library.customTag')} />}
    </li>
  );
}
