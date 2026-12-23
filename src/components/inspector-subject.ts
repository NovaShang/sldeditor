/** What the inspector is about, in words: for its title and for the one line
 *  that stands for it on a phone. */

import { libraryById } from '../element-library';
import { useT } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { useLibT } from '../i18n/library';
import { nameLines } from '../lib/element-labels';
import { paramLines } from '../lib/param-labels';
import { annotationKind, isCircuitDiagram, type LibraryEntry } from '../model';
import { useEditorStore } from '../store';
import { busTarget, wireTarget } from './param-edit';

export interface InspectorSubject {
  /** Heads the panel: "Circuit breaker", or a busbar's own name. */
  title: string;
  /** The kind of thing. */
  kind: string;
  /** How many, when more than one. */
  count: number | null;
  /** What it is called on the drawing. */
  name: string | null;
  /** Its ratings, as they are printed. */
  ratings: string[];
  symbol: LibraryEntry | null;
  /** The drawing sheet it is about, if it is one. */
  sheetId: string | null;
}

const ANNOTATION_TITLE = {
  rect: 'props.annRect',
  ellipse: 'props.annEllipse',
  enclosure: 'props.annEnclosure',
  line: 'props.annLine',
  table: 'props.annTable',
  text: 'props.annText',
} as const;

/** Null when nothing is selected. */
export function useInspectorSubject(): InspectorSubject | null {
  const t = useT();
  const libT = useLibT();
  const selection = useEditorStore((s) => s.selection);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const selectedSheet = useEditorStore((s) => s.selectedSheet);
  const diagram = useEditorStore((s) => s.diagram);
  const library = useEditorStore((s) => s.internal.library);

  const about = (title: string, more: Partial<InspectorSubject> = {}): InspectorSubject => ({
    title,
    kind: title,
    count: null,
    name: null,
    ratings: [],
    symbol: null,
    sheetId: null,
    ...more,
  });

  // Selecting a sheet clears every other selection (setSelectedSheet), so it
  // is an exclusive mode. An id with no sheet behind it (the sheet was just
  // undone away) falls through to the normal empty-selection rule.
  const page = selectedSheet ? (diagram.sheets ?? []).findIndex((sh) => sh.id === selectedSheet) : -1;
  if (page >= 0) return about(t('sheet.nameN', { n: page + 1 }), { sheetId: selectedSheet });
  if (selectedWire) {
    const wire = diagram.wires?.find((w) => w.id === selectedWire);
    const target = wire && wireTarget(wire, diagram.meta?.symbolStandard);
    return about(t('props.wire'), {
      name: wire?.label?.trim() || null,
      ratings: target ? paramLines(target.fields, target.host) : [],
    });
  }
  if (selectedNode) return about(t('props.node'));

  const total = selection.length + selectedAnnotations.length;
  if (total === 0) return null;
  const circuit = isCircuitDiagram(diagram);
  const kindName = (kind: string) => {
    const lib = library.get(kind) ?? libraryById[kind];
    return lib ? libT(`${lib.id}.name`, lib.name) : kind;
  };
  if (total > 1) {
    // Ten breakers: "Circuit breaker", 10 selected.
    const picked = new Set(selection);
    const of = diagram.elements.filter((e) => picked.has(e.id));
    const kinds = new Set(of.map((e) => e.kind));
    const alike = kinds.size === 1 && selectedAnnotations.length === 0 && of.length === picked.size;
    return about(alike ? kindName(of[0].kind) : t('props.title'), { count: total });
  }
  if (selectedAnnotations.length === 1) {
    const ann = (diagram.annotations ?? []).find((a) => a.id === selectedAnnotations[0]);
    // A lookup rather than a ternary chain: the chain's `else` branch silently
    // titled every unknown kind "TEXT", which is how a freshly drawn ellipse
    // came out labelled TEXT.
    return about(t(ANNOTATION_TITLE[ann ? annotationKind(ann) : 'text']));
  }
  const id = selection[0];
  const bus = (diagram.buses ?? []).find((b) => b.id === id);
  if (bus) {
    const target = busTarget(bus, library, circuit);
    // A circuit diagram's bus is a supply rail.
    const kind = t(termKey('props.bus', circuit));
    return about(bus.name ?? kind, {
      kind,
      name: bus.name?.trim() || null,
      ratings: paramLines(target.fields, target.host),
    });
  }
  const el = diagram.elements.find((e) => e.id === id);
  if (!el) {
    const junction = diagram.junctions?.some((j) => j.id === id);
    return about(t(junction ? 'props.junction' : 'props.title'));
  }
  const symbol = library.get(el.kind) ?? null;
  return about(kindName(el.kind), {
    name: nameLines(el.name, el.id).join(' '),
    ratings: paramLines(symbol?.params ?? [], el),
    symbol,
  });
}
