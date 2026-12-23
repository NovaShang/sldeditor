import { useEffect, useSyncExternalStore } from 'react';
import { useCoarsePointer, usePhoneLandscape } from '../hooks/use-media-query';
import { arePointersDown, getInspectorSheetTop, inspectorAsSheet, subscribePointers, trackPointers } from './inspector-sheet';
import { InspectorSheet } from './InspectorSheet';
import { libraryById } from '../element-library';
import { atLeast, useEditorTier } from '../hooks/editor-tier';
import { useT } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { useLibT } from '../i18n/library';
import { cn } from '../lib/utils';
import { annotationKind, isCircuitDiagram } from '../model';
import { soleSelectedAnnotation, useEditorStore } from '../store';
import { PropertyPanel } from './PropertyPanel';
import { SheetInspector } from './SheetInspector';

export function RightPanel() {
  const t = useT();
  const libT = useLibT();
  const selection = useEditorStore((s) => s.selection);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const soleAnnotation = useEditorStore(soleSelectedAnnotation);
  const annotations = useEditorStore((s) => s.diagram.annotations);
  const elements = useEditorStore((s) => s.diagram.elements);
  const buses = useEditorStore((s) => s.diagram.buses);
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const selectedSheet = useEditorStore((s) => s.selectedSheet);
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const tier = useEditorTier();
  const compactWidth = atLeast(tier, 'dense');
  const coarse = useCoarsePointer();
  // A phone on its side has no height for a sheet: a full-height column.
  const landscape = usePhoneLandscape();
  const asSheet = !landscape && inspectorAsSheet(tier, coarse);
  // On a phone the canvas is all there is: while a drawing tool is in hand,
  // what it just made is selected but the panel stays out of the way.
  const drawing = useEditorStore(
    (s) =>
      s.activeTool === 'place' ||
      s.activeTool === 'wire' ||
      s.activeTool === 'busbar' ||
      s.activeTool === 'junction',
  );

  // The press that selects may go on as a drag: a sheet that is not open yet
  // would come up over what is being dragged. It waits for every finger.
  const held = useSyncExternalStore(
    subscribePointers,
    () => arePointersDown() && getInspectorSheetTop() === null,
    () => false,
  );

  useEffect(() => trackPointers(), []);

  // Selecting a sheet clears every other selection (setSelectedSheet), so it
  // is an exclusive mode. An id with no sheet behind it (the sheet was just
  // undone away) falls through to the normal empty-selection rule.
  const sheetIndex = selectedSheet ? (sheets ?? []).findIndex((sh) => sh.id === selectedSheet) : -1;

  if (
    sheetIndex < 0 &&
    selection.length === 0 &&
    selectedAnnotations.length === 0 &&
    !selectedNode &&
    !selectedWire
  )
    return null;

  if (drawing && coarse && (landscape || compactWidth)) return null;

  let title = t('props.title');
  let count: number | null = null;
  if (sheetIndex >= 0) {
    title = t('sheet.nameN', { n: sheetIndex + 1 });
  } else if (selectedWire) {
    title = t('props.wire');
  } else if (selectedNode) {
    title = t('props.node');
  } else if (soleAnnotation) {
    const ann = (annotations ?? []).find((a) => a.id === soleAnnotation);
    const kind = ann ? annotationKind(ann) : 'text';
    // A lookup rather than a ternary chain: the chain's `else` branch silently
    // titled every unknown kind "TEXT", which is how a freshly drawn ellipse
    // came out labelled TEXT.
    const ANN_TITLE = {
      rect: 'props.annRect',
      ellipse: 'props.annEllipse',
      enclosure: 'props.annEnclosure',
      line: 'props.annLine',
      table: 'props.annTable',
      text: 'props.annText',
    } as const;
    title = t(ANN_TITLE[kind]);
  } else if (selection.length === 1 && selectedAnnotations.length === 0) {
    const id = selection[0];
    const bus = (buses ?? []).find((b) => b.id === id);
    if (bus) {
      // A circuit diagram's bus is a supply rail.
      title = bus.name ?? t(termKey('props.bus', circuit));
    } else {
      const el = elements.find((e) => e.id === id);
      if (el) {
        const lib = libraryById[el.kind];
        title = lib ? libT(`${lib.id}.name`, lib.name) : el.kind;
      } else {
        title = t('props.junction');
      }
    }
  } else {
    count = selection.length + selectedAnnotations.length;
    // Ten breakers: "Circuit breaker", 10 selected.
    const picked = new Set(selection);
    const kinds = new Set(elements.filter((e) => picked.has(e.id)).map((e) => e.kind));
    if (kinds.size === 1 && selectedAnnotations.length === 0) {
      const [kind] = kinds;
      const lib = libraryById[kind];
      const only = elements.filter((e) => picked.has(e.id)).length === picked.size;
      if (lib && only) title = libT(`${lib.id}.name`, lib.name);
    }
  }

  const body =
    selectedSheet && sheetIndex >= 0 ? (
      // Keyed so a half-typed title-block field can never commit into the
      // next sheet the user clicks.
      <SheetInspector key={selectedSheet} sheetId={selectedSheet} />
    ) : (
      <PropertyPanel />
    );

  // Phones: a bottom sheet instead of a column over the canvas — the column
  // covered half the screen, usually including what was just tapped.
  if (asSheet) {
    if (held) return null;
    return (
      <InspectorSheet
        title={title}
        count={count != null ? t('props.nSelected', { n: count }) : null}
      >
        {body}
      </InspectorSheet>
    );
  }

  return (
    <aside
      className={cn(
        'ole-glass ole-right-panel absolute z-10 flex flex-col overflow-hidden rounded-2xl border border-border shadow-sm',
        compactWidth ? 'w-52' : 'w-60',
      )}
      // `--ole-right-panel-reserve`: room kept free below the panel for the
      // view toolbar (default) — a host stacking its own floating buttons in
      // that corner raises it so they never cover the panel's last rows.
      style={landscape ? {
        // The bottom bar keeps to the other side (see FloatingToolbar).
        top: 'calc(0.75rem + var(--ole-top-inset, 0px) + var(--ole-safe-top, 0px))',
        bottom: 'calc(0.5rem + var(--ole-bottom-inset, 0px) + var(--ole-safe-bottom, 0px))',
        insetInlineEnd: 'calc(0.75rem + var(--ole-edge-end))',
      } : {
        top: `calc(${compactWidth ? '4.5rem' : '0.75rem'} + var(--ole-top-inset, 0px) + var(--ole-safe-top, 0px))`,
        insetInlineEnd: 'calc(0.75rem + var(--ole-edge-end))',
        maxHeight: `calc(100% - ${compactWidth ? '5.25rem' : '1.5rem'} - var(--ole-top-inset, 0px) - var(--ole-safe-top, 0px) - var(--ole-bottom-inset, 0px) - var(--ole-safe-bottom, 0px) - var(--ole-right-panel-reserve, 4.5rem))`,
      }}
    >
      <div className="flex items-center gap-1.5 border-b border-border/40 px-3 py-2">
        <span className="flex-1 truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        {count != null && (
          <span className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-muted-foreground">
            {t('props.nSelected', { n: count })}
          </span>
        )}
      </div>
      {body}
    </aside>
  );
}
