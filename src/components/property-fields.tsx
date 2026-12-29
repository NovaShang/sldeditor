/**
 * The rows the property inspectors are made of: a label and a control that
 * commits on Enter or blur and never loses what was typed.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ESC_KEEPS_TEXT, isImeKey, markTypingEnded, onLeavingPage } from '../canvas/text-edit';
import { useLocale, useT, type Locale } from '../i18n';
import { COLOR_ORDER, inkClass } from '../lib/colors';
import { readNumberWithUnit, splitMark, splitUnit, type NumberReading } from '../lib/number-entry';
import { shownUnit } from '../lib/param-entry';
import { convertPower } from '../lib/power-units';
import { cn } from '../lib/utils';
import type { DiagramColor, LibraryParamField } from '../model';

/**
 * The whole palette as swatches, always visible.
 *
 * A row of swatches rather than a dropdown because colour is a glanceable
 * property: the user is looking at the drawing, not reading a list, and one
 * click has to be enough. `default` shows as the theme's own ink so "back to
 * normal" is a swatch like any other rather than a hidden reset.
 */
export function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  /** null: the objects differ. */
  value: DiagramColor | null | undefined;
  onChange: (c: DiagramColor) => void;
}) {
  const t = useT();
  const current = value === null ? null : value ?? 'default';
  return (
    <Field label={label} mixed={value === null}>
      {/* Wraps: ten swatches do not fit one row of the panel. */}
      <div className="flex flex-wrap gap-1 pointer-coarse:grid pointer-coarse:grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]">
        {COLOR_ORDER.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={current === c}
            aria-label={t(`props.color.${c}` as Parameters<typeof t>[0])}
            title={t(`props.color.${c}` as Parameters<typeof t>[0])}
            onClick={() => onChange(c)}
            // Finger: a grid of targets at full touch height, on a second row
            // where the panel is narrow.
            className={cn(
              'size-6 rounded-md border transition-shadow pointer-coarse:h-11 pointer-coarse:w-full',
              current === c
                ? 'border-primary ring-1 ring-primary'
                : 'border-border/60 hover:border-border',
            )}
          >
            {/* Green-yellow shows both halves (as the conductor chip does);
                an inline background would override that class. */}
            <span
              className={cn(
                'block size-full rounded-[3px]',
                c === 'green-yellow' ? 'ole-pe-swatch' : inkClass(c),
              )}
              style={
                c === 'green-yellow'
                  ? undefined
                  : { backgroundColor: c === 'default' ? 'var(--foreground)' : 'currentColor' }
              }
            />
          </button>
        ))}
      </div>
    </Field>
  );
}

function MixedMark() {
  const t = useT();
  return <span className="block text-[10px] text-muted-foreground">{t('props.mixed')}</span>;
}

/** Segmented single-choice control. */
export function SegRow<T extends string>({
  label,
  value,
  mixed,
  options,
  onChange,
}: {
  label: string;
  /** '' when nothing is chosen, or the objects differ. */
  value: T | '';
  mixed?: boolean;
  options: { value: T; label: string; glyph?: React.ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <Field label={label} mixed={mixed}>
      <div role="group" aria-label={label} className={cn('flex overflow-hidden rounded-md border border-border/60', options.length <= 3 && 'flex-wrap')}>
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            aria-label={o.label}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={cn(
              'h-7 truncate text-[11px] transition-colors',
              // Letters and glyphs share the row evenly; words take what they
              // need, on a second row where a language is too long for one.
              o.glyph || options.length > 3 ? 'flex-1 px-0.5' : 'flex-[1_0_auto] px-1',
              o.glyph && 'flex items-center justify-center',
              value === o.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {o.glyph ?? o.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Form bits
// ---------------------------------------------------------------------------

export function Field({
  label,
  mixed,
  children,
}: {
  label: string;
  /** Several objects with different values, in a control that has no place of
   *  its own to say so. */
  mixed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="ole-field flex items-center gap-2">
      {/* Wraps rather than truncates: "Active po…" told the user nothing. */}
      <label title={label} className="w-20 shrink-0 break-words text-[11px] leading-tight text-muted-foreground">
        {label}
        {mixed && <MixedMark />}
      </label>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * The uncommitted text of a field that commits on blur (TextRow, PinField,
 * NumberInput). A typed value must never be silently dropped, so besides blur
 * it is also committed when the field unmounts — the inspector remounts per
 * selected object (see `PropertyPanel`), and some ways of changing the
 * selection never blur the field (outline clicks, the assistant, a chrome
 * button that keeps focus where it is). The unmount commit goes through the
 * field's own latest `commit`, i.e. to the object it was editing.
 *
 * `set` writes through a ref as well as state, so a blur dispatched in the
 * same tick as a keystroke or an Escape revert sees the current text, not
 * the previous render's.
 *
 * A `commit` that returns false had nothing to change: the field goes back to
 * the stored value.
 */
export function useDraft(value: string, commit: (text: string) => boolean | void) {
  const [text, setText] = useState(value);
  const focused = useRef(false);
  const live = useRef({ text, value, commit });
  live.current.value = value;
  live.current.commit = commit;
  // The last text handed to `commit`: blur followed by unmount (or a commit
  // the store normalises back to the old value) must not commit it twice.
  const lastSent = useRef<string | null>(null);

  const set = (next: string) => {
    live.current.text = next;
    setText(next);
  };
  const flush = () => {
    const cur = live.current;
    if (cur.text === cur.value || cur.text === lastSent.current) return;
    lastSent.current = cur.text;
    if (cur.commit(cur.text) === false) {
      set(cur.value);
      lastSent.current = null;
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => onLeavingPage(() => flushRef.current()), []);

  // External change (undo/redo, the assistant): adopt it unless the user is
  // typing here — resetting mid-edit would clobber keystrokes.
  useEffect(() => {
    if (focused.current) return;
    live.current.text = value;
    setText(value);
    lastSent.current = null;
  }, [value]);

  useEffect(() => () => flushRef.current(), []);

  return {
    text,
    set,
    /** Back to the stored value; the blur that usually follows is a no-op. */
    revert: () => {
      set(live.current.value);
      lastSent.current = null;
    },
    onFocus: () => {
      focused.current = true;
    },
    onBlur: () => {
      focused.current = false;
      flush();
    },
  };
}

/** Enter or Esc in a text field: both keep the text, as on the canvas. */
export function endFieldEdit(
  key: string,
  draft: { revert: () => void },
  el: HTMLElement | null,
): void {
  if (key === 'Escape' && !ESC_KEEPS_TEXT) draft.revert();
  if (key === 'Enter') markTypingEnded();
  el?.blur();
}

/** Rows a `multiline` TextRow will grow to before it starts scrolling. */
const TEXT_ROW_MAX_ROWS = 6;

export function TextRow({
  label,
  value,
  placeholder,
  unit,
  multiline,
  replaceable,
  suggestions,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  /** Offered while typing (single line only). */
  suggestions?: readonly string[];
  unit?: string;
  /**
   * The value may hold line breaks and the box grows with the content.
   * Enter still commits — it is a name, and "type it, press Enter" is what
   * everyone does; with Enter as a newline, most users' first Enter became
   * a stray line break in the name instead of "done". A deliberate line
   * break is Shift+Enter, the same as when renaming on the canvas.
   * ⌘/Ctrl+Enter and Escape commit too.
   */
  multiline?: boolean;
  /** The value is a default most people replace: entering the field selects it,
   *  so typing starts a new one. */
  replaceable?: boolean;
  /** Return false when there was nothing to change. */
  onCommit: (v: string) => boolean | void;
}) {
  const draft = useDraft(value, onCommit);
  const local = draft.text;
  const listId = useId();
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const entered = useRef(false);
  // As high as the text, wrapped lines included: `rows` counts line breaks
  // only, and a name just over the width showed the upper half of its rest.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!multiline || !el) return;
    el.style.height = 'auto';
    const { lineHeight, paddingTop, paddingBottom } = getComputedStyle(el);
    const most = TEXT_ROW_MAX_ROWS * parseFloat(lineHeight) + parseFloat(paddingTop) + parseFloat(paddingBottom);
    const border = el.offsetHeight - el.clientHeight;
    if (el.scrollHeight) el.style.height = `${Math.min(el.scrollHeight, Math.ceil(most) || Infinity) + border}px`;
  }, [local, multiline]);
  const commonProps = {
    'aria-label': label,
    value: local,
    placeholder,
    // A name reads in its own direction: "-QF1" stays "-QF1" in a
    // right-to-left interface.
    dir: 'auto' as const,
    onChange: (e: { target: { value: string } }) => draft.set(e.target.value),
    onFocus: () => {
      draft.onFocus();
      entered.current = true;
      if (replaceable) ref.current?.select();
    },
    // The press that focuses also puts the caret down, after the focus.
    onClick: () => {
      const el = ref.current;
      if (replaceable && entered.current && el && el.selectionStart === el.selectionEnd) el.select();
      entered.current = false;
    },
    onBlur: draft.onBlur,
    className: cn(
      'w-full rounded-md border border-border/60 bg-background/50 px-2 text-[11px] focus:border-border focus:outline-none focus:ring-1 focus:ring-ring',
      unit && 'pe-8',
      multiline ? 'resize-none py-1.5 leading-snug' : 'h-7',
    ),
  };
  return (
    <Field label={label}>
      <div className="relative">
        {multiline ? (
          <textarea
            ref={ref}
            rows={Math.min(
              TEXT_ROW_MAX_ROWS,
              Math.max(1, local.split('\n').length),
            )}
            onKeyDown={(e) => {
              // Shift+Enter falls through to the textarea: a line break.
              if (!isImeKey(e.nativeEvent) && ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape')) {
                e.preventDefault();
                endFieldEdit(e.key, draft, ref.current);
              }
              // Everything else belongs to the box — but must not reach the
              // canvas hotkeys behind it.
              e.stopPropagation();
            }}
            {...commonProps}
          />
        ) : (
          <input
            ref={ref}
            type="text"
            list={suggestions?.length ? listId : undefined}
            onKeyDown={(e) => {
              if (isImeKey(e.nativeEvent)) return;
              if (e.key === 'Enter' || e.key === 'Escape') endFieldEdit(e.key, draft, ref.current);
            }}
            {...commonProps}
          />
        )}
        {!multiline && !!suggestions?.length && (
          <datalist id={listId}>
            {suggestions.map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        )}
        {unit && (
          <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
    </Field>
  );
}

/** How long after the last keystroke a note auto-saves. */
const NOTE_AUTOSAVE_MS = 350;

/**
 * Multi-line text row that **auto-saves while typing** (debounced) and
 * flushes on blur/unmount. Notes used to persist on blur only, which read
 * as data loss: type a note, press Enter (newline — documented behavior),
 * see no confirmation, click elsewhere → "my note disappeared". Auto-saving
 * also covers the panel unmounting while occluded, where blur never fires.
 *
 * Call sites must pass a `key` tied to the edited entity so a pending
 * debounce can never flush into a different element after a selection
 * change (the remount's unmount-flush commits against the old closure).
 */
export function TextAreaRow({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
}) {
  const [local, setLocal] = useState(value);
  const focused = useRef(false);
  const timer = useRef<number | null>(null);
  // Live refs so the debounce/unmount flush always sees the latest text and
  // never re-commits what it already sent (commits trim, so the store value
  // can legitimately differ from `local` while typing trailing whitespace).
  const latest = useRef({ local, value, onCommit });
  latest.current = { local, value, onCommit };
  const lastSent = useRef<string | null>(null);

  // External change (undo/redo, AI edit): adopt it unless the user is
  // actively typing here — resetting mid-edit would clobber keystrokes.
  useEffect(() => {
    if (!focused.current) {
      setLocal(value);
      lastSent.current = null;
    }
  }, [value]);

  const flush = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    const cur = latest.current;
    if (cur.local === cur.value || cur.local === lastSent.current) return;
    lastSent.current = cur.local;
    cur.onCommit(cur.local);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => onLeavingPage(() => flushRef.current()), []);

  // Flush on unmount so nothing is lost when the panel closes while the
  // textarea still holds uncommitted text.
  useEffect(() => () => flushRef.current(), []);

  return (
    <Field label={label}>
      <textarea
        rows={2}
        value={local}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(e) => {
          setLocal(e.target.value);
          if (timer.current !== null) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            timer.current = null;
            flushRef.current();
          }, NOTE_AUTOSAVE_MS);
        }}
        onBlur={() => {
          focused.current = false;
          flush();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !isImeKey(e.nativeEvent)) e.currentTarget.blur();
        }}
        className="w-full resize-none rounded-md border border-border/60 bg-background/50 px-2 py-1 text-[11px] focus:border-border focus:outline-none focus:ring-1 focus:ring-ring"
      />
    </Field>
  );
}

/**
 * The text box of a numeric field. A plain text input on purpose:
 * `type="number"` reads a decimal comma by the browser's language, not the
 * user's, and keeps what it cannot read to itself (see `number-entry.ts`).
 *
 * Text that is not a number, or could be two different ones, is never
 * committed and never thrown away: it stays in the box, marked invalid as
 * soon as it is typed, with a line that says what to write instead.
 */
export function NumberInput({
  label,
  shown,
  unit,
  placeholder,
  arrows,
  read,
  normalize,
  possible,
  literal,
  onCommit,
}: {
  label: string;
  /** The stored value as text; '' when not set. */
  shown: string;
  /** Printed inside the box, and accepted after the number. */
  unit?: string;
  placeholder?: string;
  /** ↑ / ↓ change the number by one. */
  arrows?: boolean;
  /** Reads the text; default: a number, optionally followed by `unit`. */
  read?: (text: string, locale: Locale) => NumberReading;
  /** Bring a number into range, or null when it makes no sense here. */
  normalize?: (n: number) => number | null;
  /** Whether the value can be so at all: no current is negative. */
  possible?: (n: number) => boolean;
  /** Text that is right as it stands, though not a number: "3P+N". Handed on
   *  as the text of an undefined number. */
  literal?: (text: string) => boolean;
  /** Undefined = cleared. Return false when nothing changed: the box goes
   *  back to showing the stored value. */
  onCommit: (v: number | undefined, text: string) => boolean | void;
}) {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const readText = (text: string): NumberReading => {
    const r = readAny(text);
    return r && 'value' in r && possible && !possible(r.value) ? null : r;
  };
  const readAny = (text: string): NumberReading => {
    const r = read ? read(text, locale) : readNumberWithUnit(text, unit, locale);
    if (!r || 'ambiguous' in r || !normalize) return r;
    const value = normalize(r.value);
    return value === null ? null : { value };
  };
  const draft = useDraft(shown, (text) => {
    const empty = text.trim() === '';
    if (literal?.(text)) return onCommit(undefined, text);
    const r = empty ? null : readText(text);
    if (!empty && !(r && 'value' in r)) return undefined;
    return onCommit(r && 'value' in r ? r.value : undefined, text);
  });
  const ref = useRef<HTMLInputElement>(null);
  const errorId = useId();
  let error: string | null = null;
  if (draft.text !== shown && draft.text.trim() !== '' && !literal?.(draft.text)) {
    const r = readText(draft.text);
    if (!r) error = t(readAny(draft.text) ? 'props.numberImpossible' : 'props.numberInvalid');
    else if ('ambiguous' in r) {
      error = t('props.numberAmbiguous', { a: r.ambiguous[0], b: r.ambiguous[1] });
    }
  }
  return (
    <div className="min-w-0 flex-1">
      <div className="relative">
        <input
          ref={ref}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={label}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          value={draft.text}
          placeholder={placeholder}
          onChange={(e) => draft.set(e.target.value)}
          onFocus={draft.onFocus}
          onBlur={draft.onBlur}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') ref.current?.blur();
            if (e.key === 'Escape') {
              draft.revert();
              ref.current?.blur();
            }
            if (arrows && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
              const r = draft.text.trim() === '' ? { value: 0 } : readText(draft.text);
              if (!r || !('value' in r)) return;
              e.preventDefault();
              const next = r.value + (e.key === 'ArrowUp' ? 1 : -1);
              draft.set(String(Number(next.toPrecision(12))));
            }
          }}
          className={cn(
            'h-7 w-full min-w-0 rounded-md border border-border/60 bg-background/50 px-2 font-mono text-[11px] tabular-nums placeholder:font-sans placeholder:text-muted-foreground focus:border-border focus:outline-none focus:ring-1 focus:ring-ring',
            unit && 'pe-8',
            error && 'border-destructive focus:border-destructive focus:ring-destructive',
          )}
        />
        {unit && (
          <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
            {unit}
          </span>
        )}
      </div>
      {error && (
        <div id={errorId} role="status" className="mt-0.5 text-[10px] leading-snug text-destructive">
          {error}
        </div>
      )}
    </div>
  );
}

/** How a numeric row shows what several objects, or an odd file, hold. */
interface NumberShown {
  /** Several objects with different values: says so instead of a value. */
  mixed?: boolean;
  /** A value that is not a number, as it stands in the file. */
  raw?: string;
}

export function NumberRow({
  label,
  value,
  unit,
  placeholder,
  mixed,
  raw,
  normalize,
  read,
  possible,
  literal,
  onCommit,
}: NumberShown & {
  label: string;
  /** Undefined = not set: the field shows empty (with `placeholder`), not 0. */
  value: number | undefined;
  unit?: string;
  placeholder?: string;
  normalize?: (n: number) => number | null;
  read?: (text: string, locale: Locale) => NumberReading;
  possible?: (n: number) => boolean;
  /** Text to keep as it is, in the form it is kept in. */
  literal?: (text: string) => string | null;
  /** Called with undefined when the user clears a field that had a value. */
  onCommit: (v: number | undefined, literal?: string) => void;
}) {
  const t = useT();
  return (
    <Field label={label}>
      <NumberInput
        label={label}
        shown={value === undefined ? raw ?? '' : String(value)}
        unit={unit}
        placeholder={mixed ? t('props.mixed') : placeholder}
        arrows={!mixed}
        read={read}
        possible={possible}
        literal={literal && ((text) => literal(text) !== null)}
        normalize={normalize}
        onCommit={(n, text) => {
          const kept = literal?.(text);
          if (kept) return kept === raw ? false : onCommit(undefined, kept);
          if (n === value && !raw) return false;
          onCommit(n);
        }}
      />
    </Field>
  );
}

/**
 * A rating that is written with a letter in front of it: a breaker's "C16" is
 * 16 A with trip curve C. The box takes the number alone or the marking as it
 * stands on the device, and hands back both parts.
 */
export function MarkedNumberRow({
  label,
  value,
  mixed,
  raw,
  unit,
  marks,
  read,
  possible,
  onCommit,
}: NumberShown & {
  label: string;
  value: number | undefined;
  unit?: string;
  marks: readonly string[];
  read: (text: string, locale: Locale) => NumberReading;
  possible?: (n: number) => boolean;
  onCommit: (v: number | undefined, mark?: string) => void;
}) {
  const t = useT();
  return (
    <Field label={label}>
      <NumberInput
        label={label}
        shown={value === undefined ? raw ?? '' : String(value)}
        unit={unit}
        placeholder={mixed ? t('props.mixed') : undefined}
        arrows={!mixed}
        read={(text, locale) => read(splitMark(text, marks)[1], locale)}
        possible={possible}
        onCommit={(n, text) => {
          const [mark] = splitMark(text, marks);
          if (n === value && !mark && !raw) return false;
          onCommit(n, mark);
          // The box shows the number; the letter has moved to its own row.
          return n === value ? false : undefined;
        }}
      />
    </Field>
  );
}

/**
 * A rating that can be given in several units (W/kW/MW, V/kV…). Shown in the
 * unit the label on the drawing uses (a 0.006 MW load reads 6 kW) unless the
 * user picks another one. A number typed alone is in the unit beside it, which
 * is this field's own: what was picked for the last device says nothing here.
 */
export function PowerRow({
  label,
  value,
  mixed,
  raw,
  field,
  choices,
  unitLabel,
  read,
  possible,
  onCommit,
}: NumberShown & {
  label: string;
  value: number | undefined;
  field: LibraryParamField;
  choices: readonly string[];
  unitLabel: string;
  read: (text: string, unit: string, locale: Locale) => NumberReading;
  possible?: (n: number) => boolean;
  onCommit: (v: number | undefined, text: string) => void;
}) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const storedUnit = field.unit!;
  const unit = picked ?? shownUnit(field, value);
  const shown = value === undefined ? raw ?? '' : String(convertPower(value, storedUnit, unit));
  return (
    <Field label={label}>
      <div className="flex items-start gap-1">
        <NumberInput
          label={label}
          shown={shown}
          placeholder={mixed ? t('props.mixed') : undefined}
          read={(text, locale) => read(text, unit, locale)}
          possible={possible}
          onCommit={(n, text) => {
            const suffix = n === undefined ? '' : splitUnit(text)[1].toLowerCase();
            // The unit stays while the number is being corrected: 1000 kVA does
            // not turn into 1 MVA under the hands of someone typing 1250.
            if (n === undefined) setPicked(null);
            else setPicked(suffix ? (choices.find((c) => c.toLowerCase() === suffix) ?? null) : unit);
            if (n === value && !raw) return false;
            onCommit(n, text);
          }}
        />
        <select
          aria-label={unitLabel}
          value={unit}
          onChange={(e) => setPicked(e.target.value)}
          className="ole-unit h-7 w-16 shrink-0 rounded-md border border-border/60 bg-transparent px-1 text-[11px]"
        >
          {choices.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
}

/** A question under a field: the value stands, one press takes the other. */
export function MeantRow({ text, onAccept }: { text: string; onAccept: () => void }) {
  return (
    <div role="status" className="ms-[5.5rem] -mt-0.5">
      <button
        type="button"
        onClick={onAccept}
        className="rounded-md border border-border/60 px-1.5 py-0.5 text-start text-[11px] leading-snug text-foreground hover:bg-accent pointer-coarse:min-h-11"
      >
        {text}
      </button>
    </div>
  );
}

/** Whether the label is on the drawing. */
export function LabelRow({ shown, onChange }: { shown: boolean | null; onChange: (shown: boolean) => void }) {
  const t = useT();
  return (
    <SegRow
      label={t('props.label')}
      mixed={shown === null}
      value={shown === null ? '' : shown ? 'shown' : 'hidden'}
      options={[
        { value: 'shown', label: t('props.labelShown') },
        { value: 'hidden', label: t('props.labelHidden') },
      ]}
      onChange={(v) => {
        if ((v === 'shown') !== shown) onChange(v === 'shown');
      }}
    />
  );
}

/** A group of rows with a hairline above it. */
export function Section({ children }: { children: React.ReactNode }) {
  return <div className="mt-1 flex flex-col gap-1.5 border-t border-border/40 pt-2.5 empty:hidden">{children}</div>;
}

/** Open or closed for the whole session: the inspector is a new one for every
 *  selection. */
let appearanceOpen = false;

/** Colour and size, last and folded: they say nothing about the circuit. The
 *  colour is on the title row, so an unusual one is seen without opening. */
export function Appearance({ color, children }: { color?: DiagramColor | null; children: React.ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(appearanceOpen);
  const id = useId();
  return (
    <div className="mt-1 border-t border-border/40 pt-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          appearanceOpen = !open;
          setOpen(!open);
        }}
        className="-mx-1.5 flex h-7 w-[calc(100%+0.75rem)] items-center gap-1.5 rounded-md px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:h-11"
      >
        <ChevronRight className={cn('size-3 shrink-0 transition-transform rtl:rotate-180', open && 'rotate-90 rtl:rotate-90')} />
        <span className="flex-1 text-start">{t('props.appearance')}</span>
        {!open && color && color !== 'default' && (
          <span
            aria-hidden
            className={cn('size-3 rounded-full', color === 'green-yellow' ? 'ole-pe-swatch' : cn('bg-current', inkClass(color)))}
          />
        )}
      </button>
      <div id={id} hidden={!open} className="flex-col gap-2 pt-1.5 [&:not([hidden])]:flex">
        {children}
      </div>
    </div>
  );
}
