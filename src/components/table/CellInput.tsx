/**
 * The field in the cell one is in. It is always there and has the focus, unseen
 * until something is typed: so the first letter, a Chinese word that is still
 * being composed and a paste arrive like in any other field.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';

export interface CellOption {
  /** What is written into the cell. */
  text: string;
  label: string;
}

export interface Editing {
  /** `type`: begun with a letter, the arrows go on to the next cell. `edit`:
   *  opened, they move the caret and the list. */
  mode: 'type' | 'edit';
  /** Opened with a finger: a list needs no keyboard. */
  touch: boolean;
}

/** The text that is being typed, for whoever has to finish it. */
export interface Draft {
  text: string;
  /** Something was typed or picked since the cell was opened. */
  touched: boolean;
}

export function CellInput({
  value,
  label,
  editing,
  draft,
  options,
  numeric,
  wrong,
  onType,
  onLeave,
  onPick,
}: {
  value: string;
  label: string;
  editing: Editing | null;
  draft: React.RefObject<Draft>;
  options: readonly CellOption[];
  numeric: boolean;
  wrong: string | null;
  /** False: this cell takes nothing. */
  onType: () => boolean;
  onLeave: () => void;
  onPick: (text: string) => void;
}) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [keys, setKeys] = useState(false);
  const open = editing?.mode === 'edit';
  const touch = !!editing?.touch;
  const list = open && options.length > 0 && !(touch && keys);
  const listId = useId();
  const active = options.findIndex((o) => o.text === text || o.label === text);

  const set = (next: string, touched: boolean) => {
    draft.current = { text: next, touched };
    setText(next);
  };
  // Opened: with what is in it. Closed: empty, to begin anew.
  const was = useRef<Editing | null>(null);
  useLayoutEffect(() => {
    if (editing?.mode === 'edit' && was.current?.mode !== 'edit') {
      set(value, false);
      const el = ref.current;
      requestAnimationFrame(() => el === document.activeElement && el?.setSelectionRange(0, el.value.length));
    } else if (!editing) {
      set('', false);
      setKeys(false);
    }
    was.current = editing;
    // The value is that of the moment it was opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  return (
    <>
      <input
        ref={ref}
        className={cn('ole-cell', editing && 'on', wrong && 'wrong')}
        aria-label={value && !editing ? `${label}: ${value}` : label}
        aria-invalid={wrong ? true : undefined}
        role={options.length ? 'combobox' : undefined}
        aria-expanded={options.length ? list : undefined}
        aria-controls={list ? listId : undefined}
        aria-activedescendant={list && active >= 0 ? `${listId}-${active}` : undefined}
        dir="auto"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="next"
        inputMode={list && touch ? 'none' : numeric ? 'decimal' : 'text'}
        value={text}
        onChange={(e) => {
          set(e.target.value, true);
          if (!editing && !onType()) set('', false);
        }}
        onCompositionStart={() => {
          if (!editing) onType();
        }}
        onBlur={onLeave}
      />
      {wrong && (
        <span className="ole-cell-says" role="alert">
          {wrong}
        </span>
      )}
      {list && (
        <OptionList
          id={listId}
          anchor={ref}
          options={options}
          value={text}
          more={touch ? t('feed.other') : undefined}
          onMore={() => {
            setKeys(true);
            ref.current?.focus();
          }}
          onPick={onPick}
        />
      )}
    </>
  );
}

function OptionList({ id, anchor, options, value, more, onMore, onPick }: {
  id: string;
  anchor: React.RefObject<HTMLInputElement | null>;
  options: readonly CellOption[];
  value: string;
  more?: string;
  onMore: () => void;
  onPick: (text: string) => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const now = options.findIndex((o) => o.text === value || o.label === value);
  // Over the table, not in it: it would be cut off at its edge.
  useLayoutEffect(() => {
    const [el, at] = [ref.current, anchor.current?.getBoundingClientRect()];
    if (!el || !at) return;
    // Between the bars above and what lies below the table.
    const all = el.closest<HTMLElement>('.ole-table');
    const box = all?.getBoundingClientRect();
    const above = at.top - 8 - (box && all ? box.top + (parseFloat(getComputedStyle(all).paddingTop) || 0) : 0);
    const below = (box?.height ? Math.min(innerHeight, box.bottom) : innerHeight) - at.bottom - 12;
    const up = below < Math.min(el.scrollHeight, 200) && above > below;
    el.style.maxHeight = `${Math.min(280, up ? above : below)}px`;
    el.style.minWidth = `${at.width}px`;
    el.style.left = `${Math.max(4, Math.min(at.left, innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${up ? at.top - el.offsetHeight - 3 : at.bottom + 3}px`;
  }, [anchor, options]);
  useEffect(() => {
    ref.current?.children[now]?.scrollIntoView?.({ block: 'nearest' });
  }, [now]);
  return (
    <ul ref={ref} id={id} className="ole-glass ole-f ole-cell-list" role="listbox">
      {options.map((o, i) => (
        <li
          key={o.label}
          id={`${id}-${i}`}
          role="option"
          aria-selected={i === now}
          onMouseDown={(e) => {
            // The field keeps the focus, and the table does not take the press.
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onPick(o.text);
          }}
        >
          <bdi>{o.label}</bdi>
        </li>
      ))}
      {more && (
        <li
          role="option"
          aria-selected={false}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.stopPropagation();
            onMore();
          }}
        >
          {more}
        </li>
      )}
    </ul>
  );
}
