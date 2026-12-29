/** The field of a place that could not be read: the param's own row, with its
 *  name, unit and checks, or a line of text. */

import { useRef, type ReactNode } from 'react';
import { useT } from '../i18n';
import { paramName, useLibT } from '../i18n/library';
import { targetName } from '../health/present';
import { isCircuitDiagram, RATING, RATING_PARAMS, unsureValue, withUnsureValue, type DiagramFile, type UnsureSpot } from '../model';
import type { InternalModel } from '../compiler';
import { useEditorStore } from '../store';
import { busTarget, elementTarget, wireTarget, type ParamTarget } from './param-edit';
import { ParamRows } from './param-rows';
import { TextRow } from './property-fields';

function targetOf(d: DiagramFile, internal: InternalModel, spot: UnsureSpot): ParamTarget | null {
  const element = d.elements.find((e) => e.id === spot.on);
  if (element) return elementTarget(element, internal.library);
  const bus = d.buses?.find((b) => b.id === spot.on);
  if (bus) return busTarget(bus, internal.library, isCircuitDiagram(d));
  const wire = d.wires?.find((w) => w.id === spot.on);
  return wire ? wireTarget(wire, d.meta?.symbolStandard) : null;
}

/** The params it is about; none for a name. */
const paramsOf = (spot: UnsureSpot): readonly string[] =>
  spot.prop === RATING ? RATING_PARAMS : spot.prop?.startsWith('params.') ? [spot.prop.slice('params.'.length)] : [];

/** `label`: for a value that is nothing of the drawing's. */
export function UnsureField({ spot, label: own }: { spot: UnsureSpot; label: string }) {
  const t = useT();
  const libT = useLibT();
  const d = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const target = targetOf(d, internal, spot);
  const params = paramsOf(spot);
  const [param] = params;
  const fields = target?.fields.filter((f) => params.includes(f.name)) ?? [];
  // Changing the param decides the spot in the same step (`settleUnsure`).
  if (target && fields.length) {
    return (
      <Confirming spot={spot}>
        <ParamRows targets={[{ ...target, fields }]} />
      </Confirming>
    );
  }
  const value = unsureValue(d, spot);
  const label = param
    ? paramName(libT, target?.kind ?? 'wire', { name: param }, d.meta?.symbolStandard)
    : spot.on === undefined || spot.prop === 'text'
      ? own
      : t(spot.prop === 'label' ? 'props.label' : 'props.name');
  return (
    <Confirming spot={spot}>
      <TextRow
        label={label}
        value={value === undefined ? '' : String(value)}
        onCommit={(v) => {
          const text = v.trim();
          if (!text || text === String(value ?? '')) return false;
          useEditorStore.getState().dispatch((x) => withUnsureValue(x, spot.n, text));
        }}
      />
    </Confirming>
  );
}

/** Enter in a field left as it was says that it is right. The field itself has
 *  nothing to store then. */
function Confirming({ spot, children }: { spot: UnsureSpot; children: ReactNode }) {
  const entered = useRef<string | null>(null);
  const textOf = (e: { target: EventTarget }) => (e.target instanceof HTMLInputElement ? e.target.value : null);
  const untouched = useRef(false);
  return (
    <div
      onFocusCapture={(e) => (entered.current = textOf(e))}
      onKeyDownCapture={(e) => {
        const text = textOf(e);
        untouched.current = e.key === 'Enter' && !e.nativeEvent.isComposing && !!text?.trim() && text === entered.current;
      }}
      onKeyDown={() => {
        if (!untouched.current) return;
        untouched.current = false;
        const { diagram, dispatch } = useEditorStore.getState();
        const value = unsureValue(diagram, spot);
        if (value !== undefined) dispatch((d) => withUnsureValue(d, spot.n, value));
      }}
    >
      {children}
    </div>
  );
}

/** What a spot is about, for one that does not say: "F3, rated current". */
export function useUnsureTitle(): (spot: UnsureSpot) => string {
  const t = useT();
  const libT = useLibT();
  const d = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  return (spot) => {
    if (spot.what) return spot.what;
    const target = targetOf(d, internal, spot);
    if (!target) return '';
    const params = paramsOf(spot);
    const wire = d.wires?.find((w) => w.id === spot.on);
    const names = (wire ? wire.ends.map((e) => e.split('.')[0]) : [target.id]).map((id) => targetName(internal, id, t));
    const what = params.map((name) => paramName(libT, target.kind, { name }, d.meta?.symbolStandard));
    return [names.join(' – '), ...what].filter(Boolean).join(', ');
  };
}
