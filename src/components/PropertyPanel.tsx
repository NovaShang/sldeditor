/**
 * Right-panel property editor — minimal by design. Shows only what the user
 * needs to *configure* (name, note, kind-specific state). Transformations
 * (rotate/mirror/delete) live on the contextual floating toolbar; type label
 * lives in the panel header.
 */

import { useRef } from 'react';
import { libraryById } from '../element-library';
import { useT, type LocaleKey } from '../i18n';
import { useLibT } from '../i18n/library';
import { soleSelectedAnnotation, useEditorStore } from '../store';
import {
  annotationKind,
  isCircuitDiagram,
  type AnnotationId,
  type AnnotationStroke,
  type AnnotationStrokeWidth,
  type BoxAnnotation,
  type Bus,
  type BusId,
  type DiagramColor,
  type Element,
  type Junction,
  type LibraryEntry,
  type LineAnnotation,
  type ParamValue,
  type TableAnnotation,
  type TextAnnotation,
  type WireId,
} from '../model';
import {
  makeTableBody,
  TABLE_DEFAULT_CELL_H,
  TABLE_DEFAULT_CELL_W,
} from '../lib/annotation-geom';
import { inkClass } from '../lib/colors';
import {
  applyConductor,
  applyRailPreset,
  CONDUCTOR_PRESETS,
  longestWire,
  nodeHasConductor,
  RAIL_PRESETS,
  railHasPreset,
  wireHasConductor,
  type RailPreset,
} from '../lib/conductors';
import { nameLines } from '../lib/element-labels';
import { continuationKey, familyOf, isContinuation } from '../lib/kind-families';
import { connectorName, openConnectors, withPair, withPartnerOn } from '../store/continuation';
import { revealSoon } from '../canvas/reveal';
import { centerOnWorld } from '../canvas/fit-to-content';
import { cn } from '../lib/utils';
import { contactDeviceOf } from '../lib/contact-numbers';
import { pinName } from '../i18n/pin-names';
import { sheetIndexAt } from '../model';
import { pinLabelOf } from '../model/diagram-type';
import { addContactItems } from './contact-actions';
import { useContextMenu } from './ContextMenu';
import { isImeKey } from '../canvas/text-edit';
import { MultiInspector } from './MultiInspector';
import { busTarget, elementTarget, isLabelShown, setLabelsShown, wireTarget } from './param-edit';
import { ParamRows, StateRows } from './param-rows';
import {
  Appearance,
  ColorRow,
  endFieldEdit,
  Field,
  LabelRow,
  NumberRow,
  Section,
  SegRow,
  TextAreaRow,
  TextRow,
  useDraft,
} from './property-fields';
import { SizeRow } from './SizeRow';

export function PropertyPanel() {
  const t = useT();
  const selection = useEditorStore((s) => s.selection);
  const elements = useEditorStore((s) => s.diagram.elements);
  const buses = useEditorStore((s) => s.diagram.buses);
  const junctions = useEditorStore((s) => s.diagram.junctions);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const soleAnnotation = useEditorStore(soleSelectedAnnotation);

  // Every inspector is keyed by the id it edits, so a selection change
  // remounts it: a draft typed for one object can never be shown for, or
  // committed to, the next one. The unmounting fields commit what they hold
  // to the object they were editing (see `useDraft`).
  if (selectedWire) return <WirePanel key={selectedWire} wireId={selectedWire} />;
  if (selectedNode) return <NodePanel key={selectedNode} nodeId={selectedNode} />;
  if (soleAnnotation) return <AnnotationPanel key={soleAnnotation} annId={soleAnnotation} />;

  const total = selection.length + selectedAnnotations.length;

  if (total === 0) {
    return (
      <div className="px-4 py-5 text-center text-xs text-muted-foreground">
        {t('props.empty')}
      </div>
    );
  }

  if (total > 1) return <MultiInspector key={[...selection, '|', ...selectedAnnotations].join()} />;

  const id = selection[0];
  const bus = (buses ?? []).find((b) => b.id === id);
  if (bus) return <BusInspector key={id} bus={bus} />;
  const junction = (junctions ?? []).find((j) => j.id === id);
  if (junction) return <JunctionPanel key={id} junction={junction} />;
  const element = elements.find((e) => e.id === id);
  if (!element) return null;
  return <ElementInspector key={id} element={element} />;
}

function ElementInspector({ element }: { element: Element }) {
  const t = useT();
  const id = element.id;
  const library = useEditorStore((s) => s.internal.library);
  const lib = library.get(element.kind);
  const update = (patch: Partial<Element>) => useEditorStore.getState().updateElement(id, patch);
  return (
    <div className="flex flex-col gap-2.5 overflow-y-auto px-3 py-3 text-xs">
      <KindFamilyRow id={id} kind={element.kind} />
      <TextRow
        label={t('props.name')}
        // Without a name of its own the drawing shows the id, so that is the
        // name, not a hint about one.
        value={element.name?.trim() ? element.name : id}
        replaceable={!element.name?.trim()}
        // A device tag is routinely stacked ("QF1" over "630A/25kA"). This is
        // the same field as the canvas in-place editor and must behave the
        // same way (Enter done, Shift+Enter new line), or a name typed on the
        // canvas comes back here as one run-on line the moment anything else
        // is edited.
        multiline
        onCommit={(v) => {
          const next = nameLines(v, '').join('\n');
          if (!element.name?.trim() && (next === '' || next === id)) return false;
          update({ name: next === '' ? undefined : next });
        }}
      />
      <Section>
        <ParamRows targets={[elementTarget(element, library)]} />
        <ExtraParams element={element} lib={lib} />
        <StateRows elements={[element]} library={library} />
      </Section>
      <PinNumbersSection id={id} element={element} />
      <DeviceContactsSection id={id} element={element} />
      {isContinuation(element.kind) && <PartnerRow id={id} name={element.name} />}
      <Section>
        <LabelRow shown={!element.labelHidden} onChange={(on) => setLabelsShown([id], on)} />
        <TextAreaRow
          label={t('props.note')}
          value={element.note ?? ''}
          onCommit={(v) => update({ note: v.trim() === '' ? undefined : v.trim() })}
        />
      </Section>
      <Appearance color={element.color}>
        <ColorRow
          label={t('props.color')}
          value={element.color}
          onChange={(c) => update({ color: c === 'default' ? undefined : c })}
        />
        {lib && <SizeRow ids={[id]} />}
      </Appearance>
    </div>
  );
}

/** Params in the file that the library does not declare, by their own names. */
function ExtraParams({ element, lib }: { element: Element; lib: LibraryEntry | undefined }) {
  const declared = new Set((lib?.params ?? []).map((p) => p.name));
  return Object.entries(element.params ?? {})
    .filter(([key]) => !declared.has(key))
    .map(([key, value]) => <ExtraParam key={key} element={element} name={key} value={value} />);
}

function ExtraParam({ element, name, value }: { element: Element; name: string; value: ParamValue }) {
  const t = useT();
  const onCommit = (next: ParamValue | undefined) => {
    const params = { ...(element.params ?? {}) };
    if (next === undefined) delete params[name];
    else params[name] = next;
    useEditorStore.getState().updateElement(element.id, {
      params: Object.keys(params).length > 0 ? params : undefined,
    });
  };
  if (typeof value === 'boolean') {
    return (
      <SegRow
        label={name}
        value={value ? 'yes' : 'no'}
        options={[
          { value: 'yes', label: t('common.yes') },
          { value: 'no', label: t('common.no') },
        ]}
        onChange={(v) => onCommit(v === 'yes')}
      />
    );
  }
  if (typeof value === 'number') return <NumberRow label={name} value={value} onCommit={onCommit} />;
  return (
    <TextRow label={name} value={value} onCommit={(v) => onCommit(v.trim() === '' ? undefined : v)} />
  );
}

// ---------------------------------------------------------------------------
// Bus inspector — selected bus shows name + Un + span (read-only span).
// ---------------------------------------------------------------------------

function BusInspector({ bus }: { bus: Bus }) {
  const t = useT();
  const id = bus.id;
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const library = useEditorStore((s) => s.internal.library);
  const onName = (v: string) => {
    useEditorStore.getState().renameBus(id, v.trim() || undefined);
  };
  return (
    <div className="flex flex-col gap-2.5 overflow-y-auto px-3 py-3 text-xs">
      {circuit && <RailConductorRow bus={bus} />}
      <TextRow
        label={t('props.name')}
        value={bus.name ?? ''}
        placeholder={bus.id}
        onCommit={onName}
      />
      <Section>
        <ParamRows targets={[busTarget(bus, library, circuit)]} />
      </Section>
      <Section>
        <LabelRow shown={isLabelShown(bus, true, circuit)} onChange={(on) => setLabelsShown([id], on)} />
        <TextAreaRow
          label={t('props.note')}
          value={bus.note ?? ''}
          onCommit={(v) =>
            updateBusEntry(id, { note: v.trim() === '' ? undefined : v.trim() })
          }
        />
      </Section>
      <Appearance color={bus.color}>
        <ColorRow
          label={t('props.color')}
          value={bus.color}
          onChange={(c) => updateBusEntry(id, { color: c === 'default' ? undefined : c })}
        />
      </Appearance>
    </div>
  );
}

function updateBusEntry(id: BusId, patch: Partial<Bus>) {
  useEditorStore.getState().dispatch((d) => {
    const buses = (d.buses ?? []).map((b) => (b.id === id ? { ...b, ...patch } : b));
    return { ...d, buses };
  });
}

// ---------------------------------------------------------------------------
// Annotation inspector — per-type controls for text / rect / line / table.
// ---------------------------------------------------------------------------

function AnnotationPanel({ annId }: { annId: AnnotationId }) {
  const t = useT();
  const ann = useEditorStore((s) =>
    (s.diagram.annotations ?? []).find((a) => a.id === annId),
  );
  if (!ann) {
    return (
      <div className="px-4 py-5 text-center text-xs text-muted-foreground">
        {t('props.annNotFound', { id: annId })}
      </div>
    );
  }
  const patch = (p: Record<string, unknown>) =>
    useEditorStore.getState().updateAnnotation(annId, p);

  const kind = annotationKind(ann);
  switch (kind) {
    // Rect and ellipse expose the same controls; only the stroke default
    // differs (a rect is a group frame, an ellipse is a drawn shape).
    case 'rect':
    case 'ellipse':
    case 'enclosure': {
      const r = ann as BoxAnnotation;
      return (
        <div className="flex flex-col gap-2.5 px-3 py-3 text-xs">
          {r.type === 'enclosure' ? (
            <TextRow
              label={t('props.annEnclosureName')}
              value={r.name ?? ''}
              placeholder={t('props.annEnclosureNamePlaceholder')}
              onCommit={(v) =>
                patch({ name: v.trim() === '' ? undefined : v.trim() })
              }
            />
          ) : (
            <TextRow
              label={t('props.annLabel')}
              value={r.label ?? ''}
              placeholder={t('props.annLabelPlaceholder')}
              onCommit={(v) =>
                patch({ label: v.trim() === '' ? undefined : v.trim() })
              }
            />
          )}
          <ColorRow
            label={t('props.color')}
            value={r.color}
            onChange={(c) => patch({ color: c === 'default' ? undefined : c })}
          />
          <StrokeRows
            stroke={r.stroke}
            strokeWidth={r.strokeWidth}
            defaultStroke={kind === 'ellipse' ? 'solid' : 'dashed'}
            patch={patch}
          />
          <SegRow
            label={t('props.annFill')}
            value={r.fill ?? 'none'}
            options={[
              { value: 'none', label: t('props.annFillNone') },
              { value: 'tint', label: t('props.annFillTint') },
            ]}
            onChange={(v) => patch({ fill: v === 'none' ? undefined : v })}
          />
          {r.type === 'enclosure' && (
            <div className="text-[10px] leading-snug text-muted-foreground">
              {t('props.annEnclosureHint')}
            </div>
          )}
        </div>
      );
    }
    case 'line': {
      const l = ann as LineAnnotation;
      return (
        <div className="flex flex-col gap-2.5 px-3 py-3 text-xs">
          <ColorRow
            label={t('props.color')}
            value={l.color}
            onChange={(c) => patch({ color: c === 'default' ? undefined : c })}
          />
          <StrokeRows
            stroke={l.stroke}
            strokeWidth={l.strokeWidth}
            defaultStroke="solid"
            patch={patch}
          />
          <SegRow
            label={t('props.annArrow')}
            value={l.arrow ?? 'none'}
            options={[
              { value: 'none', label: t('props.annArrowNone') },
              { value: 'end', label: t('props.annArrowEnd') },
              { value: 'both', label: t('props.annArrowBoth') },
            ]}
            onChange={(v) => patch({ arrow: v === 'none' ? undefined : v })}
          />
        </div>
      );
    }
    case 'table': {
      const tb = ann as TableAnnotation;
      return (
        <div className="flex flex-col gap-2.5 px-3 py-3 text-xs">
          <StepperRow
            label={t('props.annRows')}
            value={tb.rowHeights.length}
            min={1}
            onChange={(n) => patch(resizeTableRows(tb, n))}
          />
          <StepperRow
            label={t('props.annCols')}
            value={tb.colWidths.length}
            min={1}
            onChange={(n) => patch(resizeTableCols(tb, n))}
          />
          <ColorRow
            label={t('props.color')}
            value={tb.color}
            onChange={(c) => patch({ color: c === 'default' ? undefined : c })}
          />
          <FontSizeRow
            label={t('props.annFontSize')}
            value={tb.fontSize}
            onCommit={(fs) => patch({ fontSize: fs })}
          />
        </div>
      );
    }
    default: {
      const tx = ann as TextAnnotation;
      return (
        <div className="flex flex-col gap-2.5 px-3 py-3 text-xs">
          <ColorRow
            label={t('props.color')}
            value={tx.color}
            onChange={(c) => patch({ color: c === 'default' ? undefined : c })}
          />
          <FontSizeRow
            label={t('props.annFontSize')}
            value={tx.fontSize}
            onCommit={(fs) => patch({ fontSize: fs })}
          />
        </div>
      );
    }
  }
}

/** Grow/shrink table rows from the end, preserving existing cell content. */
function resizeTableRows(
  tb: TableAnnotation,
  n: number,
): Pick<TableAnnotation, 'rowHeights' | 'cells'> {
  const cols = tb.colWidths.length;
  const lastH = tb.rowHeights[tb.rowHeights.length - 1] ?? TABLE_DEFAULT_CELL_H;
  const rowHeights = tb.rowHeights.slice(0, n);
  while (rowHeights.length < n) rowHeights.push(lastH);
  const cells = tb.cells.slice(0, n).map((r) => [...r]);
  while (cells.length < n) cells.push(makeTableBody(cols, 1).cells[0]);
  return { rowHeights, cells };
}

/** Grow/shrink table columns from the end, preserving existing content. */
function resizeTableCols(
  tb: TableAnnotation,
  n: number,
): Pick<TableAnnotation, 'colWidths' | 'cells'> {
  const lastW = tb.colWidths[tb.colWidths.length - 1] ?? TABLE_DEFAULT_CELL_W;
  const colWidths = tb.colWidths.slice(0, n);
  while (colWidths.length < n) colWidths.push(lastW);
  const cells = tb.cells.map((row) => {
    const next = row.slice(0, n);
    while (next.length < n) next.push('');
    return next;
  });
  return { colWidths, cells };
}

/** Stroke style + weight — shared by every shape that has a stroke. */
function StrokeRows({
  stroke,
  strokeWidth,
  defaultStroke,
  patch,
}: {
  stroke: AnnotationStroke | undefined;
  strokeWidth: AnnotationStrokeWidth | undefined;
  defaultStroke: AnnotationStroke;
  patch: (p: Record<string, unknown>) => void;
}) {
  const t = useT();
  return (
    <>
      <SegRow
        label={t('props.annStroke')}
        value={stroke ?? defaultStroke}
        options={[
          { value: 'solid' as const, label: t('props.annStrokeSolid'), glyph: <StrokeGlyph width={1.5} /> },
          { value: 'dashed' as const, label: t('props.annStrokeDashed'), glyph: <StrokeGlyph width={1.5} dash="5 3" /> },
          { value: 'dotted' as const, label: t('props.annStrokeDotted'), glyph: <StrokeGlyph width={1.5} dash="0.1 3" /> },
        ]}
        onChange={(v) => patch({ stroke: v })}
      />
      <SegRow
        label={t('props.annStrokeWidth')}
        value={String(strokeWidth ?? 1)}
        options={[
          { value: '1', label: t('props.annWidthThin'), glyph: <StrokeGlyph width={1} /> },
          { value: '2', label: t('props.annWidthMedium'), glyph: <StrokeGlyph width={2.5} /> },
          { value: '3', label: t('props.annWidthThick'), glyph: <StrokeGlyph width={4} /> },
        ]}
        onChange={(v) => patch({ strokeWidth: Number(v) })}
      />
    </>
  );
}

/**
 * A stroke option drawn rather than named.
 *
 * "Thin / Medium / Thick" and "Solid / Dashed / Dotted" do not fit three-across
 * in a 224px panel in English, and would not fit in German or Russian either —
 * but a weight is a thing you can simply show, which is what every drawing tool
 * does. The word survives as the accessible name and the tooltip.
 */
function StrokeGlyph({ width, dash }: { width: number; dash?: string }) {
  return (
    <svg viewBox="0 0 28 12" className="h-3 w-7" aria-hidden>
      <line
        x1="2"
        y1="6"
        x2="26"
        y2="6"
        stroke="currentColor"
        strokeWidth={width}
        strokeDasharray={dash}
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Switch a contact between NO / NC / the four time-delay forms, or an
 * off-page connector between outgoing and incoming — in place, wires kept
 * (see `lib/kind-families.ts`). Renders nothing for kinds outside a family.
 */
function KindFamilyRow({ id, kind }: { id: string; kind: string }) {
  const t = useT();
  const libT = useLibT();
  const family = familyOf(kind);
  if (!family) return null;
  const change = (next: string) => useEditorStore.getState().changeKind(id, next);
  if (family.id === 'continuation') {
    return (
      <SegRow
        label={t('props.direction')}
        value={kind}
        options={[
          { value: 'continuation-out', label: t('props.directionOut') },
          { value: 'continuation-in', label: t('props.directionIn') },
        ]}
        onChange={change}
      />
    );
  }
  const label = t('props.contactType');
  return (
    <Field label={label}>
      <select
        aria-label={label}
        value={kind}
        onChange={(e) => change(e.target.value)}
        className="h-7 w-full min-w-0 rounded-md border border-border/60 bg-transparent px-1.5 text-[11px]"
      >
        {family.kinds.map((k) => (
          <option key={k} value={k}>
            {libT(`${k}.name`, libraryById[k]?.name ?? k)}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Where an off-page connector goes on. Same name = same conductor (the compiler
 * merges them). With a partner: a button that goes there, named by its sheet.
 * Without one: the sheets it could go on on, which puts the other end there,
 * and the ends that are still open. None at all is no error, it may be on
 * another drawing.
 */
function PartnerRow({ id, name }: { id: string; name: string | undefined }) {
  const t = useT();
  const key = continuationKey(name);
  // Select what is stored and derive below: a selector that builds a new
  // array every call never settles under zustand 5.
  const diagram = useEditorStore((s) => s.diagram);
  const layout = useEditorStore((s) => s.internal.layout);
  const sheets = diagram.sheets ?? [];
  const sheetOf = (e: string) => {
    const at = layout.get(e)?.at;
    return at ? sheetIndexAt(sheets, at) : -1;
  };
  const here = sheetOf(id);
  const partners = key
    ? diagram.elements
        .filter((e) => e.id !== id && isContinuation(e.kind) && continuationKey(e.name) === key)
        .map((e) => e.id)
    : [];
  const jump = (pid: string) => {
    useEditorStore.getState().setSelection([pid]);
    revealSoon([pid], { flash: true });
  };
  if (partners.length > 0) {
    return (
      <Field label={t('props.partner')}>
        <div className="flex flex-wrap gap-1">
          {partners.map((pid) => {
            const n = sheetOf(pid);
            return (
              <button
                key={pid}
                type="button"
                onClick={() => jump(pid)}
                className="min-h-7 min-w-0 rounded-md border border-border/60 px-2 py-1 text-start text-[11px] leading-tight hover:bg-accent"
              >
                {n >= 0 && n !== here ? t('props.partnerJumpSheet', { n: n + 1 }) : t('props.partnerShow')}
              </button>
            );
          })}
        </div>
      </Field>
    );
  }
  const open = openConnectors(diagram, id);
  const others = sheets.map((s, i) => ({ s, i })).filter(({ i }) => i !== here);
  if (open.length + others.length === 0) {
    return (
      <Field label={t('props.partner')}>
        <span className="text-[11px] text-muted-foreground">{t(key ? 'props.partnerNone' : 'props.partnerUnnamed')}</span>
      </Field>
    );
  }
  const choose = (v: string) => {
    const st = useEditorStore.getState();
    if (v.startsWith('e:')) {
      st.dispatch((d) => withPair(d, id, v.slice(2)));
      return;
    }
    let made: string | null = null;
    st.dispatch((d) => {
      const r = withPartnerOn(d, st.internal, id, v.slice(2));
      made = r?.partner ?? null;
      return r?.diagram ?? d;
    });
    if (made) jump(made);
  };
  return (
    <Field label={t('props.partnerContinue')}>
      <select
        aria-label={t('props.partnerContinue')}
        value=""
        onChange={(e) => choose(e.target.value)}
        className="h-7 w-full min-w-0 rounded-md border border-border/60 bg-transparent px-1.5 text-[11px]"
      >
        <option value="" disabled>
          {t('props.partnerPick')}
        </option>
        {others.map(({ s, i }) => (
          <option key={s.id} value={`s:${s.id}`}>
            {t('sheet.nameN', { n: i + 1 })}
            {s.title ? ` · ${s.title}` : ''}
          </option>
        ))}
        {open.map((e) => {
          const n = sheetOf(e.id);
          return (
            <option key={e.id} value={`e:${e.id}`}>
              {t('props.partnerOpen', { id: connectorName(e) })}
              {n >= 0 ? ` · ${t('sheet.nameN', { n: n + 1 })}` : ''}
            </option>
          );
        })}
      </select>
    </Field>
  );
}

/** Integer stepper with − / + buttons (rows/cols count). */
function StepperRow({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (v: number) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={`${label} −`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          className="h-7 w-7 rounded-md border border-border/60 text-[13px] leading-none text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
        >
          −
        </button>
        <span className="w-8 text-center font-mono text-[11px] tabular-nums">
          {value}
        </span>
        <button
          type="button"
          aria-label={`${label} +`}
          onClick={() => onChange(value + 1)}
          className="h-7 w-7 rounded-md border border-border/60 text-[13px] leading-none text-muted-foreground hover:bg-accent"
        >
          +
        </button>
      </div>
    </Field>
  );
}

const FONT_SIZE_MIN = 5;
const FONT_SIZE_MAX = 32;
const FONT_SIZE_DEFAULT = 8;

/** Numeric font-size input; empty commits back to the default. */
function FontSizeRow({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number | undefined;
  onCommit: (v: number | undefined) => void;
}) {
  return (
    <NumberRow
      label={label}
      value={value}
      placeholder={String(FONT_SIZE_DEFAULT)}
      unit="px"
      normalize={(n) => Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(n)))}
      onCommit={onCommit}
    />
  );
}

// ---------------------------------------------------------------------------
// Wire inspector — shows the two endpoints and a "select whole node" action.
// ---------------------------------------------------------------------------

function WirePanel({ wireId }: { wireId: WireId }) {
  const t = useT();
  const wires = useEditorStore((s) => s.diagram.wires);
  const elements = useEditorStore((s) => s.diagram.elements);
  const buses = useEditorStore((s) => s.diagram.buses);
  const junctions = useEditorStore((s) => s.diagram.junctions);
  const terminalToNode = useEditorStore((s) => s.internal.terminalToNode);
  const library = useEditorStore((s) => s.internal.library);
  const circuit = useEditorStore((s) => s.internal.diagramType === 'circuit');
  const setSelectedNode = useEditorStore((s) => s.setSelectedNode);
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard);
  const wire = (wires ?? []).find((w) => w.id === wireId);
  if (!wire) {
    return (
      <div className="px-4 py-5 text-center text-xs text-muted-foreground">
        {t('props.wireNotFound', { id: wireId })}
      </div>
    );
  }
  const nodeId = terminalToNode.get(wire.ends[0]);
  const elemById = new Map(elements.map((e) => [e.id, e]));
  const busById = new Map((buses ?? []).map((b) => [b.id, b]));
  const junctionById = new Map((junctions ?? []).map((j) => [j.id, j]));
  const describeEnd = (end: string): { id: string; label: string; pin?: string } => {
    if (!end.includes('.')) {
      const b = busById.get(end);
      if (b) return { id: end, label: b.name ?? end };
      const j = junctionById.get(end);
      return { id: end, label: j?.name ?? end };
    }
    const dot = end.indexOf('.');
    const elId = end.slice(0, dot);
    const pin = end.slice(dot + 1);
    const el = elemById.get(elId);
    return { id: elId, label: el?.name ?? elId, pin: pinName(t, el, library.get(el?.kind ?? ''), pin, circuit) ?? pin };
  };
  const a = describeEnd(wire.ends[0]);
  const b = describeEnd(wire.ends[1]);
  return (
    <div className="flex flex-col gap-3 overflow-y-auto px-3 py-3 text-xs">
      <div className="space-y-1">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t('props.wire')}
        </div>
        <div className="font-mono text-[12px]">{wire.id}</div>
      </div>
      <ConductorRow wireIds={[wire.id]} />
      <TextRow
        label={t('props.label')}
        value={wire.label ?? ''}
        placeholder={t('props.labelPlaceholder')}
        onCommit={(v) =>
          useEditorStore
            .getState()
            .updateWire(wireId, { label: v.trim() === '' ? undefined : v.trim() })
        }
      />
      <Section>
        <ParamRows targets={[wireTarget(wire, standard)]} />
      </Section>
      <ul className="space-y-0.5 border-t border-border/40 pt-2">
        {[a, b].map((e, i) => (
          <li
            key={i}
            className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent"
            onClick={() => useEditorStore.getState().setSelection([e.id])}
          >
            <span className="flex-1 truncate font-mono text-[11px]">{e.id}</span>
            <span className="truncate text-[10px] text-muted-foreground">{e.label}</span>
            {e.pin && (
              <span className="font-mono text-[10px] text-muted-foreground/80">
                {e.pin}
              </span>
            )}
          </li>
        ))}
      </ul>
      {nodeId && (
        <button
          type="button"
          className="self-start rounded-md border border-border/60 px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent"
          onClick={() => setSelectedNode(nodeId)}
        >
          {t('props.selectWholeNode')}
        </button>
      )}
      <Appearance color={wire.color}>
        <ColorRow
          label={t('props.color')}
          value={wire.color}
          onChange={(c) =>
            useEditorStore
              .getState()
              .updateWire(wireId, { color: c === 'default' ? undefined : c })
          }
        />
      </Appearance>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Circuit diagrams: conductor presets and pin numbers.
// ---------------------------------------------------------------------------

/**
 * "Conductor" — five chips, L1 L2 L3 N PE, each setting the IEC 60445 colour
 * AND the designation of the wire(s) in one undo step (see `lib/conductors`).
 * Circuit diagrams only: a single-line diagram's one line is all phases.
 * For a whole node (`node`), the label goes on its longest wire only.
 */
function ConductorRow({ wireIds, node }: { wireIds: string[]; node?: boolean }) {
  const t = useT();
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const wires = useEditorStore((s) => s.diagram.wires);
  const renders = useEditorStore((s) => s.internal.wireRenders);
  if (!circuit || wireIds.length === 0) return null;
  const ids = new Set(wireIds);
  const picked = (wires ?? []).filter((w) => ids.has(w.id));
  const labelOn = node ? longestWire(wireIds, renders) : undefined;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">{t('props.conductor')}</span>
      <div role="group" aria-label={t('props.conductor')} className="flex overflow-hidden rounded-md border border-border/60">
        {CONDUCTOR_PRESETS.map((p) => {
          const active = node
            ? nodeHasConductor(picked, p, labelOn)
            : picked.length > 0 && picked.every((w) => wireHasConductor(w, p));
          return (
            <ConductorChip
              key={p.label}
              preset={p}
              active={active}
              onClick={() =>
                useEditorStore.getState().dispatch((d) => applyConductor(d, wireIds, p, labelOn))
              }
            />
          );
        })}
      </div>
    </div>
  );
}

/** The colour name each conductor colour is announced by (tooltip). */
const CONDUCTOR_COLOR_KEY: Partial<Record<DiagramColor, LocaleKey>> = {
  brown: 'props.conductor.L1',
  default: 'props.conductor.L2',
  gray: 'props.conductor.L3',
  blue: 'props.conductor.N',
  'green-yellow': 'props.conductor.PE',
};

/** One segment of a conductor row: colour dot + designation. */
function ConductorChip({
  preset,
  active,
  onClick,
}: {
  preset: RailPreset;
  active: boolean;
  onClick: () => void;
}) {
  const t = useT();
  const colorKey = CONDUCTOR_COLOR_KEY[preset.color];
  const tip = colorKey ? `${preset.label} · ${t(colorKey)}` : preset.label;
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={tip}
      title={tip}
      onClick={onClick}
      className={cn(
        'flex h-7 flex-1 items-center justify-center gap-1 border-border/60 font-mono text-[11px] transition-colors [&:not(:first-child)]:border-l',
        active
          ? 'bg-accent font-semibold text-foreground'
          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 rounded-full',
          preset.color === 'green-yellow' ? 'ole-pe-swatch' : cn('bg-current', inkClass(preset.color)),
        )}
        style={preset.color === 'default' ? { backgroundColor: 'var(--foreground)' } : undefined}
      />
      {preset.label}
    </button>
  );
}

/**
 * "Conductor" for a supply rail: one click names AND colours it. Two rows —
 * the main-circuit conductors (L1 L2 L3 N PE, as on a wire) and the control
 * potentials (L +24V 0V) — because eight chips do not fit one row of the
 * panel.
 */
function RailConductorRow({ bus }: { bus: Bus }) {
  const t = useT();
  const rows = [RAIL_PRESETS.slice(0, CONDUCTOR_PRESETS.length), RAIL_PRESETS.slice(CONDUCTOR_PRESETS.length)];
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">{t('props.conductor')}</span>
      {rows.map((row, i) => (
        <div
          key={i}
          role="group"
          aria-label={t('props.conductor')}
          className="flex overflow-hidden rounded-md border border-border/60"
        >
          {row.map((p) => (
            <ConductorChip
              key={p.label}
              preset={p}
              active={railHasPreset(bus, p)}
              onClick={() =>
                useEditorStore.getState().dispatch((d) => applyRailPreset(d, bus.id, p))
              }
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * "Pin numbers" — the designation printed beside each terminal on a circuit
 * diagram, editable per element (`Element.pinLabels`). The fields are laid out
 * the way the pins sit on the canvas — top pins in the first row, left to
 * right — so no terminal ids are needed to tell them apart.
 *
 * A field's placeholder is the library default; clearing a field returns to
 * it. "Hide" blanks every designation of the element (stored as `''`, which
 * `pinLabelOf` reads as hidden); a pin hidden that way shows "—".
 */
/**
 * The device's cross-reference, in the inspector: every other piece carrying
 * the selected coil's / contact's tag with its terminal numbers (click one
 * to go to it), and "Add contact" for the next one.
 */
function DeviceContactsSection({ id, element }: { id: string; element: Element }) {
  const t = useT();
  const libT = useLibT();
  const contextMenu = useContextMenu();
  const diagram = useEditorStore((s) => s.diagram);
  const library = useEditorStore((s) => s.internal.library);
  const terminals = useEditorStore((s) => s.internal.terminals);
  const btnRef = useRef<HTMLButtonElement>(null);
  const layout = useEditorStore((s) => s.internal.layout);
  if (!isCircuitDiagram(diagram)) return null;
  const device = contactDeviceOf(diagram, element);
  if (!device) return null;
  const others = device.members.filter((m) => m.id !== id);
  const pinsOf = (m: Element) => {
    const entry = library.get(m.kind);
    const labels = (entry?.terminals ?? [])
      .map((lt) => pinLabelOf(m, entry, lt.id))
      .filter((l): l is string => !!l);
    // A changeover is one contact with three pins: "11-12-14".
    if (labels.length === 3) return labels.join('-');
    // In pairs, one per pole: "13-14", "1-2 3-4 5-6".
    const pairs: string[] = [];
    for (let i = 0; i < labels.length; i += 2) pairs.push(labels.slice(i, i + 2).join('-'));
    return pairs.join(' ');
  };
  // Which sheet a piece is drawn on, once there is more than one to look on.
  const sheets = diagram.sheets ?? [];
  const pageOf = (m: Element) => {
    const at = sheets.length > 1 ? layout.get(m.id)?.at : undefined;
    const page = at ? sheetIndexAt(sheets, at) : -1;
    return page < 0 ? null : t('contacts.page', { n: page + 1, total: sheets.length });
  };
  const goTo = (m: Element) => {
    const st = useEditorStore.getState();
    st.setSelection([m.id]);
    const pin = terminals.get(`${m.id}.t1`);
    if (pin) centerOnWorld(pin.world);
  };
  const openMenu = () => {
    const r = btnRef.current?.getBoundingClientRect();
    const items = addContactItems(t, id);
    if (!r || items.length === 0) return;
    contextMenu.open(r.left, r.bottom + 4, items);
  };
  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
      <span className="text-[11px] text-muted-foreground">
        {t('contacts.listTitle', { tag: device.tag })}
      </span>
      {others.length === 0 ? (
        <span className="text-[11px] text-muted-foreground/70">{t('contacts.none')}</span>
      ) : (
        <ul className="flex flex-col gap-px">
          {others.map((m) => {
            const entry = library.get(m.kind);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => goTo(m)}
                  className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-start hover:bg-accent hover:text-accent-foreground"
                >
                  <span className="truncate">{libT(`${m.kind}.name`, entry?.name ?? m.kind)}</span>
                  <span className="shrink-0 text-end font-mono text-[10px] text-muted-foreground">
                    {pinsOf(m)}
                    {pageOf(m) && <span className="block font-sans">{pageOf(m)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        ref={btnRef}
        type="button"
        onClick={openMenu}
        aria-haspopup="menu"
        className="self-start rounded border border-dashed border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:border-solid hover:bg-accent hover:text-foreground"
      >
        + {t('contacts.add')}
      </button>
    </div>
  );
}

function PinNumbersSection({ id, element }: { id: string; element: Element }) {
  const t = useT();
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const lib = useEditorStore((s) => s.internal.library.get(element.kind));
  const terminals = useEditorStore((s) => s.internal.terminals);
  if (!circuit || !lib || lib.terminals.length === 0) return null;

  const own = element.pinLabels ?? {};
  const allHidden = lib.terminals.every((lt) => own[lt.id] === '');

  // Rows by on-canvas height, then left to right.
  const placed = lib.terminals.map((lt, i) => {
    const w = terminals.get(`${id}.${lt.id}`)?.world ?? [lt.x, lt.y];
    return { lt, x: w[0], y: w[1], i };
  });
  placed.sort((a, b) => a.y - b.y || a.x - b.x || a.i - b.i);
  const rows: (typeof placed)[] = [];
  for (const p of placed) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0].y - p.y) < 1) last.push(p);
    else rows.push([p]);
  }

  const write = (next: Record<string, string>) => {
    useEditorStore.getState().updateElement(id, {
      pinLabels: Object.keys(next).length > 0 ? next : undefined,
    });
  };
  const commit = (terminalId: string, raw: string) => {
    const v = raw.trim();
    const fallback = lib.terminals.find((lt) => lt.id === terminalId)?.label ?? '';
    const next = { ...own };
    if (v === '' || v === fallback) delete next[terminalId];
    else next[terminalId] = v;
    write(next);
  };
  const toggleHidden = () => {
    const next: Record<string, string> = {};
    if (allHidden) {
      // Show again: drop the blanks, keep any real overrides.
      for (const [k, v] of Object.entries(own)) if (v !== '') next[k] = v;
    } else {
      for (const lt of lib.terminals) next[lt.id] = '';
    }
    write(next);
  };

  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">{t('props.pinNumbers')}</span>
        <button
          type="button"
          onClick={toggleHidden}
          aria-pressed={allHidden}
          className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {allHidden ? t('props.pinNumbersShow') : t('props.pinNumbersHide')}
        </button>
      </div>
      {!allHidden &&
        rows.map((row) => (
          <div key={row[0].lt.id} className="flex gap-1">
            {row.map(({ lt }) => (
              <PinField
                key={lt.id}
                value={own[lt.id] ?? ''}
                placeholder={own[lt.id] === '' ? '—' : lt.label ?? ''}
                ariaLabel={`${t('props.pinNumbers')} ${lt.label ?? lt.id}`}
                title={lt.label}
                onCommit={(v) => commit(lt.id, v)}
              />
            ))}
          </div>
        ))}
    </div>
  );
}

function PinField({
  value,
  placeholder,
  ariaLabel,
  title,
  onCommit,
}: {
  value: string;
  placeholder: string;
  ariaLabel: string;
  /** The library default, so a filled-in field still says what it replaced. */
  title?: string;
  onCommit: (v: string) => void;
}) {
  const draft = useDraft(value, onCommit);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <input
      ref={ref}
      type="text"
      value={draft.text}
      placeholder={placeholder}
      aria-label={ariaLabel}
      title={title}
      onChange={(e) => draft.set(e.target.value)}
      onFocus={draft.onFocus}
      onBlur={draft.onBlur}
      onKeyDown={(e) => {
        if (isImeKey(e.nativeEvent)) return;
        if (e.key === 'Enter' || e.key === 'Escape') endFieldEdit(e.key, draft, ref.current);
      }}
      className="h-7 w-0 min-w-0 flex-1 rounded-md border border-border/60 bg-background/50 px-1 text-center font-mono text-[11px] placeholder:text-muted-foreground/60 focus:border-border focus:outline-none focus:ring-1 focus:ring-ring"
    />
  );
}

// ---------------------------------------------------------------------------
// Junction panel — a free-standing point connection node.
// ---------------------------------------------------------------------------

function JunctionPanel({ junction }: { junction: Junction }) {
  const t = useT();
  const world = useEditorStore((s) => s.internal.junctions.get(junction.id)?.world);
  const at = junction.layout?.at ?? world;
  return (
    <div className="flex flex-col gap-2.5 px-3 py-3 text-xs">
      <div className="space-y-1">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t('props.junction')}
        </div>
        <div className="font-mono text-[12px]">{junction.id}</div>
      </div>
      <TextRow
        label={t('props.name')}
        value={junction.name ?? ''}
        placeholder={junction.id}
        onCommit={(v) =>
          useEditorStore
            .getState()
            .updateJunction(junction.id, { name: v.trim() === '' ? undefined : v.trim() })
        }
      />
      <TextAreaRow
        key={junction.id}
        label={t('props.note')}
        value={junction.note ?? ''}
        onCommit={(v) =>
          useEditorStore
            .getState()
            .updateJunction(junction.id, { note: v.trim() === '' ? undefined : v.trim() })
        }
      />
      {at && (
        <div className="flex items-center justify-between border-t border-border/40 pt-2">
          <span className="text-muted-foreground">{t('props.junctionPos')}</span>
          <span className="font-mono text-[11px]">
            {Math.round(at[0])}, {Math.round(at[1])}
          </span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Connectivity-node panel — shown when a wire is the selected target.
// ---------------------------------------------------------------------------

function NodePanel({ nodeId }: { nodeId: string }) {
  const t = useT();
  const node = useEditorStore((s) => s.internal.nodes.get(nodeId));
  const elements = useEditorStore((s) => s.diagram.elements);
  const wires = useEditorStore((s) => s.diagram.wires);
  const terminalToNode = useEditorStore((s) => s.internal.terminalToNode);
  const setSelection = useEditorStore((s) => s.setSelection);
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard);

  if (!node) {
    return (
      <div className="px-4 py-5 text-center text-xs text-muted-foreground">
        {t('props.nodeNotFound', { id: nodeId })}
      </div>
    );
  }

  // Group terminals by element so the list reads "QF1: a, b" rather than
  // a flat 1-per-row blob.
  const byElement = new Map<string, string[]>();
  for (const ref of node.terminals) {
    const dot = ref.indexOf('.');
    if (dot < 0) continue;
    const eId = ref.slice(0, dot);
    const pin = ref.slice(dot + 1);
    const arr = byElement.get(eId) ?? [];
    arr.push(pin);
    byElement.set(eId, arr);
  }

  const elById = new Map(elements.map((e) => [e.id, e]));
  const nodeWires = (wires ?? []).filter((w) => terminalToNode.get(w.ends[0]) === nodeId);

  return (
    <div className="flex flex-col gap-3 px-3 py-3 text-xs">
      <div className="space-y-1">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
          {t('props.node')}
        </div>
        <div className="font-mono text-[12px]">
          {node.id}
        </div>
        <div className="text-[11px] text-muted-foreground">
          {t('props.nodeStats', {
            terminals: node.terminals.length,
            elements: byElement.size,
          })}
        </div>
      </div>

      {/* A node is one potential: a preset colours every wire on it and
          writes the designation once, on its longest wire. */}
      <ConductorRow node wireIds={nodeWires.map((w) => w.id)} />
      {nodeWires.length > 0 && (
        <Section>
          <ParamRows targets={nodeWires.map((w) => wireTarget(w, standard))} />
        </Section>
      )}

      <ul className="space-y-0.5 border-t border-border/40 pt-2">
        {[...byElement.entries()].map(([eId, pins]) => {
          const el = elById.get(eId);
          return (
            <li
              key={eId}
              className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent"
              onClick={() => setSelection([eId])}
              title={t('props.selectElement', { label: eId })}
            >
              <span className="flex-1 truncate font-mono text-[11px]">{eId}</span>
              <span className="truncate text-[10px] text-muted-foreground">
                {el?.name ?? ''}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground/80">
                {pins.join(', ')}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

