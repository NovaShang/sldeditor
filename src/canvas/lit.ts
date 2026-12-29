/** What the drawing lights up: the highlight that is set, or while a fix is
 *  previewed what that changes. */

import { createContext, useCallback, useContext, useMemo } from 'react';
import type { InternalModel } from '../compiler';
import { targetBox } from '../health/present';
import { annotationBBox, type AnnBBox } from '../lib/annotation-geom';
import { busNameBox, placeBusNames } from '../lib/circuit-marks';
import { elementLabelBoxes, labelBlockWidth, resolveLabelFontSize } from '../lib/element-labels';
import { placeWireTexts, wireTextBox } from '../lib/wire-labels';
import type { DiagramFile } from '../model';
import { sheetFrame } from '../model/sheet';
import type { FixPreview } from '../store/fix-preview';
import { useHighlight, type Highlight } from '../store/highlight';
import type { Surroundings } from './place-tags';

/** The preview these layers draw; null for the drawing itself. */
export const FixPreviewContext = createContext<FixPreview | null>(null);

/** What a preview lights: its targets, on top of what was lit. What it puts
 *  right is not said to be wrong any more, and labels with old values go. */
export function litInPreview(set: Highlight | null, targets: readonly string[]): Highlight {
  const own = new Set(targets);
  return {
    owner: 'fix-preview',
    lit: [...(set?.lit ?? []), ...targets],
    bad: set?.bad?.filter((id) => !own.has(id)),
    maybe: set?.maybe,
    dim: set?.dim,
    dimLess: set?.dimLess,
    clearOfNames: set?.clearOfNames,
    yielding: set?.yielding,
    tags: set?.tags?.filter((t) => !own.has(t.at)),
    links: set?.links,
  };
}

export function useShownHighlight(): Highlight | null {
  const set = useHighlight((s) => s.highlight);
  const preview = useContext(FixPreviewContext);
  return useMemo(() => (preview ? litInPreview(set, preview.targets) : set), [set, preview]);
}

export type Lit = 'on' | 'bad' | 'maybe' | undefined;

/** For `data-lit` on what a layer draws. */
export function useLit(): (id: string) => Lit {
  const shown = useShownHighlight();
  const sets = useMemo(() => shown && { lit: new Set(shown.lit), bad: new Set(shown.bad), maybe: new Set(shown.maybe) }, [shown]);
  return useCallback((id) => (sets?.bad.has(id) ? 'bad' : sets?.lit.has(id) ? 'on' : sets?.maybe.has(id) ? 'maybe' : undefined), [sets]);
}

/** Where something stands, wires included. */
export function boxOf(internal: InternalModel, id: string): AnnBBox | null {
  const box = targetBox(internal, id);
  const path = box ? undefined : internal.wireRenders.get(id)?.path;
  if (!path?.length) return box;
  const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Where a note stands. */
export function noteBox(d: DiagramFile, id: string): AnnBBox | null {
  const note = d.annotations?.find((a) => a.id === id);
  return note ? annotationBBox(note) : null;
}

/** The same with the name and ratings printed beside it. Of a wire only its
 *  text: that is what a label is about, and it stands somewhere along it. */
export function withLabels(internal: InternalModel, d: DiagramFile): (id: string) => AnnBBox | null {
  const labels = elementLabelBoxes(internal, {
    labelMode: d.meta?.labelMode,
    labelFontSize: d.meta?.labelFontSize,
    sheets: d.sheets,
  });
  const fs = resolveLabelFontSize(d.meta?.labelFontSize);
  const texts = new Map<string, AnnBBox>();
  if (d.meta?.labelMode !== 'off') {
    for (const p of placeWireTexts(internal.wireRenders, fs)) {
      const [b, was] = [wireTextBox(p, fs, labelBlockWidth), texts.get(p.wireId)];
      texts.set(p.wireId, {
        minX: Math.min(b.x1, was?.minX ?? Infinity),
        minY: Math.min(b.y1, was?.minY ?? Infinity),
        // The width is an estimate; a little more keeps a tag off the last sign.
        maxX: Math.max(b.x2 + fs * 0.4, was?.maxX ?? -Infinity),
        maxY: Math.max(b.y2, was?.maxY ?? -Infinity),
      });
    }
  }
  return (id) => {
    const text = texts.get(id);
    if (text) return text;
    const [own, l] = [boxOf(internal, id), labels.get(id)];
    if (!own || !l) return own;
    return {
      minX: Math.min(own.minX, l.x1),
      minY: Math.min(own.minY, l.y1),
      maxX: Math.max(own.maxX, l.x2),
      maxY: Math.max(own.maxY, l.y2),
    };
  };
}

/** Everything a number on the drawing keeps off, in drawing units. */
export function surroundings(internal: InternalModel, d: DiagramFile): Surroundings {
  const things: { box: AnnBBox; id?: string }[] = [];
  for (const id of [...internal.elements.keys(), ...internal.buses.keys()]) {
    const box = boxOf(internal, id);
    if (box) things.push({ box, id });
  }
  const fs = resolveLabelFontSize(d.meta?.labelFontSize);
  const labels = elementLabelBoxes(internal, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize, sheets: d.sheets });
  for (const [id, l] of labels) things.push({ id, box: { minX: l.x1, minY: l.y1, maxX: l.x2, maxY: l.y2 } });
  if (d.meta?.labelMode !== 'off') {
    for (const p of placeWireTexts(internal.wireRenders, fs)) {
      const b = wireTextBox(p, fs, labelBlockWidth);
      things.push({ id: p.wireId, box: { minX: b.x1, minY: b.y1, maxX: b.x2, maxY: b.y2 } });
    }
    for (const n of placeBusNames(internal, fs, d.meta?.labelMode)) {
      const b = busNameBox(n, fs);
      things.push({ id: n.busId, box: { minX: b.x0, minY: b.y0, maxX: b.x1, maxY: b.y1 } });
    }
  }
  for (const a of d.annotations ?? []) {
    if (a.type === undefined || a.type === 'text' || a.type === 'table') things.push({ box: annotationBBox(a), id: a.id });
  }
  for (const sheet of d.sheets ?? []) {
    const { x, y, w, h } = sheetFrame(sheet).title;
    things.push({ box: { minX: x, minY: y, maxX: x + w, maxY: y + h } });
  }
  const wires = (d.wires ?? []).flatMap((w) => {
    const path = internal.wireRenders.get(w.id)?.path ?? [];
    const ends = [w.id, ...w.ends.flatMap((e) => [e, e.split('.')[0]])];
    return path.slice(1).map((p, i) => ({
      ends,
      box: { minX: Math.min(p[0], path[i][0]), minY: Math.min(p[1], path[i][1]), maxX: Math.max(p[0], path[i][0]), maxY: Math.max(p[1], path[i][1]) },
    }));
  });
  return { things, wires };
}
