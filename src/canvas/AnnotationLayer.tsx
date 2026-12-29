/**
 * Renders structural labels (element ID + showOnCanvas params) next to each
 * element. Labels are derived purely from `Element` data and the library
 * schema — they do not live in the diagram's serialized form.
 *
 * The label block is positioned at the world projection of the element's
 * `LibraryEntry.label` anchor (or a viewBox-derived fallback). Element
 * rotation moves the anchor accordingly, but the text itself is rendered
 * upright (no rotate on the text group) so labels stay readable.
 *
 * Visibility is governed by `DiagramFile.meta.labelMode`:
 *   - 'off' → no labels.
 *   - 'id'  → element name/ID only.
 *   - 'all' → ID plus each library param marked `showOnCanvas: true`.
 * Default when unset: 'all'.
 *
 * Type size comes from `DiagramFile.meta.labelFontSize`. The glyph size itself
 * is a stylesheet concern (`.ole-annotation-text`), so the document value is
 * published as the `--ole-label-font-size` custom property on this layer's
 * group and the stylesheet reads it — leaving the class free to be restyled by
 * a host and defaulting to 7px when the field is absent. The *geometry*
 * (baseline nudge, line stacking, wire-label offset) takes the same size as an
 * argument so the canvas can't drift from the SVG / DXF exporters.
 *
 * Wire labels (`Wire.label`, e.g. phase designations L1/L2/L3/N/PE) render
 * here too — anchored mid-wire via `placeWireLabel`, hidden at 'off'.
 *
 * Off-page connectors on a multi-sheet drawing get one derived line, "→ n/N"
 * (the partner's page), when the user typed no target — see
 * `continuationSheetRefs`.
 */

import { useMemo } from 'react';
import { useCanvasStore } from '../store';
import type { LabelMode } from '../model';
import {
  continuationSheetRefs,
  fallbackAnchor,
  labelBlockWidth,
  labelLineHeight,
  labelLines,
  labelOffsetOf,
  nameLines,
  placeLabel,
  resolveLabelFontSize,
} from '../lib/element-labels';
import { placeWireTexts } from '../lib/wire-labels';
import { inkClass } from '../lib/colors';
import { useRuntime } from '../runtime/runtime-context';
import { useLiveModel } from './live-routes';
import { useLit } from './lit';
import { NameEditor } from './NameEditor';

export function AnnotationLayer() {
  const elements = useCanvasStore((s) => s.internal.elements);
  const layout = useCanvasStore((s) => s.internal.layout);
  const mode: LabelMode = useCanvasStore(
    (s) => s.diagram.meta?.labelMode ?? 'all',
  );
  const fontSize = useCanvasStore((s) =>
    resolveLabelFontSize(s.diagram.meta?.labelFontSize),
  );
  const editingElement = useCanvasStore((s) => s.editingElement);
  const sheets = useCanvasStore((s) => s.diagram.sheets);
  const sheetRefs = useMemo(
    () => continuationSheetRefs(elements.values(), layout, sheets),
    [elements, layout, sheets],
  );
  // Live data (viewer only): a `label.text` binding replaces the whole block,
  // a hidden element takes its label with it.
  const runtime = useRuntime().props;
  const lineHeight = labelLineHeight(fontSize);
  const lit = useLit();

  return (
    <g
      className="ole-annotation-layer"
      pointerEvents="none"
      style={{ '--ole-label-font-size': `${fontSize}px` } as React.CSSProperties}
    >
      {Array.from(elements.values()).map((re) => {
        const place = layout.get(re.element.id);
        if (!place || !re.libraryDef) return null;
        const rt = runtime[re.element.id];
        if (rt?.visible === false) return null;
        const anchor = re.libraryDef.label ?? fallbackAnchor(re.libraryDef, fontSize);
        const lines =
          rt?.labelText !== undefined
            ? nameLines(rt.labelText, '')
            : labelLines(re, mode, sheetRefs.get(re.element.id));
        const { world, textAnchor, dy } = placeLabel(
          anchor,
          re.libraryDef,
          place,
          Math.max(1, lines.length),
          fontSize,
          labelOffsetOf(re.element),
        );
        if (editingElement === re.element.id) {
          return (
            <NameEditor
              key={re.element.id}
              elementId={re.element.id}
              currentName={re.element.name?.trim() || re.element.id}
              world={world}
              anchor={textAnchor}
              fontSize={fontSize}
            />
          );
        }
        if (mode === 'off') return null;
        if (lines.length === 0) return null;
        // The block is a drag target (SelectTool moves it and stores the
        // delta as `Element.labelOffset`), so it gets a transparent rect
        // behind the glyphs — hitting bare `<text>` means hitting the letter
        // strokes themselves, which is far too fiddly to grab. Opting back
        // into the pointer events this layer turns off wholesale is left to
        // the stylesheet, which does it ONLY under the select tool: any other
        // tool (or read-only, which attaches only pan) must keep clicking
        // straight through the label to the canvas underneath it.
        const blockW = labelBlockWidth(lines, fontSize);
        const blockX =
          textAnchor === 'middle' ? -blockW / 2 : textAnchor === 'end' ? -blockW : 0;
        return (
          <g
            key={re.element.id}
            className="ole-annotation ole-element-label"
            data-element-label={re.element.id}
            data-lit={lit(re.element.id)}
            transform={`translate(${world[0]} ${world[1]})`}
          >
            {/* Inner group exists purely so SelectTool can park a live drag
                transform on it without clobbering the anchor translate
                above — a CSS transform would override the presentation
                attribute rather than compose with it. */}
            <g data-element-label-body="">
              <rect
                className="ole-element-label-hit"
                x={blockX - 2}
                y={dy - fontSize}
                width={blockW + 4}
                height={lines.length * lineHeight + fontSize * 0.4}
              />
              {lines.map((line, i) => (
                <text
                  key={i}
                  x={0}
                  y={dy + i * lineHeight}
                  textAnchor={textAnchor}
                  className="ole-annotation-text"
                >
                  {line}
                </text>
              ))}
            </g>
          </g>
        );
      })}
      {mode !== 'off' && <WireLabels fontSize={fontSize} />}
    </g>
  );
}

/** Wire labels, wrapped where a long one would reach the next feeder. On its
 *  own because it redraws at every step of a drag, and the device labels need
 *  not. */
function WireLabels({ fontSize }: { fontSize: number }) {
  const { wireRenders } = useLiveModel();
  const lit = useLit();
  const wireTexts = useMemo(
    () => placeWireTexts(wireRenders, fontSize),
    [wireRenders, fontSize],
  );
  return (
    <>
      {wireTexts.map((placed) => {
        const r = wireRenders.get(placed.wireId)!;
        return (
          <text
            key={`${placed.part}-${r.wireId}`}
            data-wire-label={r.wireId}
            data-lit={lit(r.wireId)}
            transform={placed.upward ? `rotate(-90 ${placed.world[0]} ${placed.world[1]})` : undefined}
            x={placed.world[0]}
            y={placed.world[1]}
            textAnchor={placed.textAnchor}
            // A wire label takes its wire's ink; an element's structural
            // label deliberately does not. The two look alike but say
            // different things. An element label is the device's IDENTITY
            // (QF1, 630 A), orthogonal to whatever the colour is coding —
            // which is why electrical CAD (EPLAN, SEE) keeps device tags
            // neutral while the conductors carry the voltage/potential
            // colours. A wire label is a phase designation (L1/L2/L3/N/PE),
            // and phase colour-coding is the canonical reason to colour a
            // conductor at all: here the text IS what the colour is saying,
            // so a black "L1" beside a brown conductor reads as a mistake.
            className={[inkClass(r.color), 'ole-annotation-text']
              .filter(Boolean)
              .join(' ')}
          >
            {placed.lines.length === 1
              ? placed.lines[0]
              : placed.lines.map((line, i) => (
                  <tspan
                    key={i}
                    x={placed.world[0]}
                    y={placed.world[1] + i * placed.lineHeight}
                  >
                    {line}
                  </tspan>
                ))}
          </text>
        );
      })}
    </>
  );
}
