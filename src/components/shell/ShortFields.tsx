/** The ratings of what is selected as short fields side by side: the phone's
 *  one row. Everything else is behind "All". */

import { useT } from '../../i18n';
import { useLibT, paramName } from '../../i18n/library';
import { givenParam } from '../../lib/param-labels';
import { isCircuitDiagram } from '../../model';
import { useEditorStore } from '../../store';
import { busTarget, elementTarget, setParams, sharedFields, valueIn, wireTarget } from '../param-edit';
import { useDraft } from '../property-fields';

export function ShortFields() {
  const t = useT();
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
      const n = Number(text.replace(',', '.'));
      if (f.type === 'number' && text && !Number.isFinite(n)) return false;
      setParams(targets, fields, { [f.name]: text === '' ? undefined : f.type === 'number' ? n : text });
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
  value,
  placeholder,
  options,
  numeric,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  options?: readonly string[];
  numeric?: boolean;
  onCommit: (v: string) => boolean | void;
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
          inputMode={numeric ? 'decimal' : undefined}
          value={draft.text}
          placeholder={placeholder}
          onChange={(e) => draft.set(e.target.value)}
          onFocus={(e) => {
            draft.onFocus();
            e.target.select();
          }}
          onBlur={draft.onBlur}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
            e.stopPropagation();
            e.currentTarget.blur();
          }}
        />
      )}
    </label>
  );
}
