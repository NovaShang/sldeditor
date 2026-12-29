/** The ratings of what is selected as short fields side by side: the phone's
 *  one row. Everything else is behind "All". */

import { useState } from 'react';
import { useLocale, useT } from '../../i18n';
import { useLibT, paramName } from '../../i18n/library';
import { isPossible, readRating } from '../../lib/param-entry';
import { givenParam } from '../../lib/param-labels';
import { isCircuitDiagram } from '../../model';
import { useEditorStore } from '../../store';
import { busTarget, elementTarget, setParams, sharedFields, valueIn, wireTarget } from '../param-edit';
import { useDraft } from '../property-fields';

export function ShortFields() {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const libT = useLibT();
  const diagram = useEditorStore((s) => s.diagram);
  const library = useEditorStore((s) => s.internal.library);
  const readOnly = useEditorStore((s) => s.readOnly);
  const selection = useEditorStore((s) => s.selection);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const ids = new Set(selection);
  const standard = diagram.meta?.symbolStandard;
  const targets = selectedWire
    ? (diagram.wires ?? []).filter((w) => w.id === selectedWire).map((w) => wireTarget(w, standard))
    : [
        ...diagram.elements.filter((e) => ids.has(e.id)).map((e) => elementTarget(e, library)),
        ...(diagram.buses ?? []).filter((b) => ids.has(b.id)).map((b) => busTarget(b, library, isCircuitDiagram(diagram))),
      ];
  const fields = sharedFields(targets).filter((f) => f.type !== 'boolean');
  return fields.map((f) => {
    const values = targets.map((x) => valueIn(f, x) ?? '');
    const same = values.every((v) => v === values[0]);
    const label = [paramName(libT, targets[0].kind, f, standard), f.unit].filter(Boolean).join(' ');
    const set = (v: string) => {
      const text = v.trim();
      if (f.type !== 'number' || !text) return setParams(targets, fields, { [f.name]: text || undefined });
      const read = readRating(text, f, f.unit, locale);
      if (!read || !('value' in read) || !isPossible(f, read.value)) return false;
      setParams(targets, fields, { [f.name]: read.value });
    };
    if (readOnly) {
      if (!targets.some((x) => givenParam(x.host.params, f.name) !== undefined)) return null;
      return (
        <span key={f.name} className="row">
          <span>{label}</span>
          {same ? String(values[0]) : t('props.mixed')}
        </span>
      );
    }
    return (
      <Short
        key={`${targets.map((x) => x.id).join()}:${f.name}`}
        label={label}
        value={same ? String(values[0]) : ''}
        placeholder={same ? (f.default === undefined ? '' : String(f.default)) : t('props.mixed')}
        options={f.options?.map(String)}
        numeric={f.type === 'number'}
        onCommit={set}
      />
    );
  });
}

export function Short({
  label,
  name,
  value,
  placeholder,
  options,
  numeric,
  focus,
  ltr,
  onCommit,
  onLeave,
}: {
  label: string;
  /** What it is called where the label alone does not say it. */
  name?: string;
  value: string;
  placeholder?: string;
  options?: readonly string[];
  numeric?: boolean;
  /** Opens with its text selected, to be typed over. */
  focus?: boolean;
  /** Figures and signs, to be read from the left in every language. */
  ltr?: boolean;
  onCommit: (v: string) => boolean | void;
  onLeave?: () => void;
}) {
  const draft = useDraft(value, onCommit);
  return (
    <label className="row">
      {label}
      {options ? (
        <select className="ole-fi" value={value} onChange={(e) => onCommit(e.target.value)}>
          {!options.includes(value) && <option value={value}>{value || placeholder}</option>}
          {options.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : (
        <input
          className="ole-fi"
          aria-label={name}
          autoFocus={focus}
          data-ltr={ltr || undefined}
          inputMode={numeric ? 'decimal' : undefined}
          value={draft.text}
          placeholder={placeholder}
          onChange={(e) => draft.set(e.target.value)}
          onFocus={(e) => {
            draft.onFocus();
            e.target.select();
          }}
          onBlur={() => {
            draft.onBlur();
            onLeave?.();
          }}
          onKeyDown={(e) => {
            // Nothing typed here yet: undo is about the drawing.
            if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && draft.text === value) {
              e.preventDefault();
              e.currentTarget.blur();
              useEditorStore.getState().undo();
              return;
            }
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
            e.stopPropagation();
            e.currentTarget.blur();
          }}
        />
      )}
    </label>
  );
}

/** One of a list, with "Auto" before it where the tables can choose, and any
 *  other value behind it. */
export function Choice({ label, value, options, auto, other, disabled, onAuto, onPick }: {
  label: string;
  /** null: chosen by the tables. */
  value: string | null;
  options: readonly { value: string; label: string }[];
  /** Of the first entry: "Auto 20". */
  auto?: string;
  /** What is in the field when another value is typed. */
  other?: string;
  disabled?: boolean;
  onAuto?: () => void;
  onPick: (v: string) => void;
}) {
  const t = useT();
  const [typing, setTyping] = useState(false);
  if (typing) {
    return (
      <Short
        label={label}
        value={other ?? ''}
        focus
        onCommit={(v) => {
          if (v.trim()) onPick(v.trim());
        }}
        onLeave={() => setTyping(false)}
      />
    );
  }
  return (
    <label className="row pick">
      <span>{label}</span>
      <select
        className="ole-fi"
        disabled={disabled}
        value={value ?? AUTO}
        onChange={(e) => {
          if (e.target.value === AUTO) onAuto?.();
          else if (e.target.value === OTHER) setTyping(true);
          else onPick(e.target.value);
        }}
      >
        {auto !== undefined && <option value={AUTO}>{auto}</option>}
        {value !== null && !options.some((o) => o.value === value) && <option value={value}>{value}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
        {other !== undefined && <option value={OTHER}>{t('feed.other')}</option>}
      </select>
    </label>
  );
}
const AUTO = '\u0000auto';
const OTHER = '\u0000other';
