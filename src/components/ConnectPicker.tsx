/**
 * "What goes here?": opens where a wire was let go in the open on a circuit
 * diagram. The contact that would hold a coil in comes first, then contacts of
 * the coils there are, then the usual parts; typing searches the library too.
 * A click elsewhere leaves the wire as it was pulled, Esc takes it back.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { closePull, contactChoices, placePart, placeWireOnly, usePull, usualChoices, type PartChoice, type Pull } from '../canvas/pull-part';
import { useLocale, useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { searchEntries } from '../lib/library-search';
import { formOf } from '../lib/operators';
import { useEditorStore } from '../store';
import { quickInsertEntries } from './quick-insert-state';
import { SymbolThumb } from './SymbolThumb';

const WIDTH = 260;
const PAD = 8;
const MAX_RESULTS = 8;

export function ConnectPicker() {
  const pull = usePull((s) => s.pull);
  const diagram = useEditorStore((s) => s.diagram);
  const readOnly = useEditorStore((s) => s.readOnly);
  // Undone or changed from elsewhere: what it was pulled from may be gone.
  const [of, setOf] = useState({ pull, diagram });
  if (of.pull !== pull) setOf({ pull, diagram });
  const stale = !!pull && (readOnly || (of.pull === pull && of.diagram !== diagram));
  useEffect(() => {
    if (stale) closePull();
  }, [stale]);
  if (!pull || stale) return null;
  return <Box key={pull.at.join()} pull={pull} />;
}

function Box({ pull }: { pull: Pull }) {
  const t = useT();
  const libT = useLibT();
  const locale = useLocale((s) => s.locale);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { library } = internal;

  const nameOf = (c: PartChoice) => {
    if (!c.device) return libT(`${c.kind}.name`, library.get(c.kind)?.name ?? c.kind);
    return t(formOf(c.kind) === 'nc' ? 'pull.contactNc' : 'pull.contactNo', { tag: c.device.tag });
  };
  const choices = useMemo((): PartChoice[] => {
    const q = query.trim().toLowerCase();
    if (!q) return usualChoices(internal, diagram, pull.from);
    const words = q.split(/\s+/);
    const contacts = contactChoices(internal, diagram, pull.from).filter((c) => {
      const text = `${nameOf(c)} ${libT(`${c.kind}.name`, library.get(c.kind)?.name ?? '')}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const found = searchEntries(quickInsertEntries(library, 'circuit'), query, locale);
    return [...contacts, ...found.map((r) => ({ id: r.entry.id, kind: r.entry.id }))].slice(0, MAX_RESULTS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, internal, diagram, pull, locale]);
  // After the last one: the wire alone.
  const count = choices.length + 1;
  const current = Math.min(active, count - 1);
  const chosen = choices[current] ?? null;

  useEffect(() => usePull.setState({ choice: chosen }), [chosen]);
  useEffect(() => {
    // On a phone the keyboard would cover the list.
    if (!window.matchMedia?.('(pointer: coarse)').matches) inputRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (boxRef.current?.contains(e.target as Node)) return;
      placeWireOnly(pull);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closePull();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [pull]);

  const pick = (i: number) => (choices[i] ? placePart(pull, choices[i]) : placeWireOnly(pull));
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current + (e.key === 'ArrowDown' ? 1 : count - 1)) % count);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      pick(current);
    }
  };
  useEffect(() => {
    boxRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' });
  }, [current]);

  const left = Math.max(PAD, Math.min(pull.screen[0] + 24, window.innerWidth - WIDTH - PAD));
  const top = Math.max(PAD, Math.min(pull.screen[1] - 24, window.innerHeight - 460));
  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label={t('pull.title')}
      className="ole-glass ole-f ole-quick-insert fixed z-50 flex flex-col p-1.5"
      style={{ left, top, width: WIDTH }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="relative">
        <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('pull.title')}
          aria-label={t('pull.title')}
          aria-controls="ole-pull-list"
          aria-activedescendant={`ole-pull-${current}`}
          className="h-8 w-full rounded-md border border-border/60 bg-background/50 ps-7 pe-2 text-xs placeholder:text-muted-foreground focus:border-border focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>
      <ul id="ole-pull-list" role="listbox" className="mt-1 max-h-80 overflow-y-auto">
        {[...choices, null].map((c, i) => {
          const entry = c && library.get(c.kind);
          return (
            <li
              key={c?.id ?? 'wire'}
              id={`ole-pull-${i}`}
              role="option"
              aria-selected={i === current}
              data-choice={c?.id ?? 'wire'}
              className={`flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 text-xs ${
                i === current ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
              }`}
              onPointerEnter={(e) => e.pointerType === 'mouse' && setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pick(i)}
            >
              {entry ? <SymbolThumb entry={entry} width={40} height={28} /> : <span className="w-10 text-center">─</span>}
              <span className="min-w-0 flex-1 truncate">{c ? nameOf(c) : t('pull.wireOnly')}</span>
              {c?.hold && <span className="shrink-0 text-muted-foreground">{t('contacts.hold')}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
