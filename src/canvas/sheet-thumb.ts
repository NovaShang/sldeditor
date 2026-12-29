/**
 * Small pictures of the sheets, for the column at the side.
 *
 * Drawing them must not be felt: they wait until the hand has stopped, come one
 * by one when the browser has nothing to do, and a sheet that looks as before
 * is not touched. Names and values are left out, at this size they are dust.
 */

import { useEffect } from 'react';
import { create } from 'zustand';
import type { InternalModel } from '../compiler/internal-model';
import { annotationBBox } from '../lib/annotation-geom';
import { buildExportSvg } from '../lib/export-image';
import type { DiagramFile, Sheet } from '../model';
import { sheetFrame, sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { targetBox } from '../health/present';
import { isPressed } from './gesture';

/** The hand has stopped. */
const PAUSE_MS = 700;
/** Width of the picture on the screen, and the thinnest line in it, px. */
export const THUMB_W = 100;
const LINE = 0.55;

type Box = { minX: number; minY: number; maxX: number; maxY: number };

const filtered = <K, V>(of: ReadonlyMap<K, V>, keep: (v: V, k: K) => boolean): Map<K, V> => new Map([...of].filter(([k, v]) => keep(v, k)));

/** One sheet with what lies on it, as an SVG. */
export function sheetSvg(d: DiagramFile, m: InternalModel, sheet: Sheet): string {
  const r = sheetRect(sheet);
  const on = (b: Box | null | undefined) => !!b && b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h;
  const point = ([x, y]: readonly number[]) => on({ minX: x, maxX: x, minY: y, maxY: y });
  const model: InternalModel = {
    ...m,
    elements: filtered(m.elements, (_, id) => on(targetBox(m, id))),
    buses: filtered(m.buses, (_, id) => on(targetBox(m, id))),
    junctions: filtered(m.junctions, (j) => point(j.world)),
    terminals: filtered(m.terminals, (t) => point(t.world)),
    wireRenders: filtered(m.wireRenders, ({ path }) => {
      if (!path.length) return false;
      const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
      return on({ minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) });
    }),
  };
  const line = (LINE * r.w) / THUMB_W;
  const svg = buildExportSvg(model, {
    background: 'transparent',
    labelMode: 'off',
    region: r,
    minStrokeWidth: line,
    annotations: d.annotations?.filter((a) => on(annotationBBox(a))),
  });
  // Of the title block its outline: rows and words run into one grey.
  const box = (b: { x: number; y: number; w: number; h: number }) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/>`;
  const { frame, title } = sheetFrame(sheet);
  return svg.replace('</svg>', `<g fill="none" stroke="black" stroke-width="${line}">${box(frame)}${box(title)}</g></svg>`);
}

/** By sheet id: the picture as drawn, and where the browser has it. */
const useThumbs = create<{ of: Readonly<Record<string, { svg: string; url: string }>> }>(() => ({ of: {} }));

export const useSheetThumb = (id: string): string | undefined => useThumbs((s) => s.of[id]?.url);

function put(id: string, svg: string | null): void {
  const { of } = useThumbs.getState();
  const old = of[id];
  if (old?.svg === svg || (!old && svg === null)) return;
  const next = { ...of };
  delete next[id];
  if (svg !== null) next[id] = { svg, url: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) };
  useThumbs.setState({ of: next });
  if (old) URL.revokeObjectURL(old.url);
}

const idle = (run: () => void): (() => void) => {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 4000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 50);
  return () => clearTimeout(id);
};

/** Keeps the pictures as the drawing is, while the column shows them. */
export function useSheetThumbs(on: boolean): void {
  const diagram = useEditorStore((s) => s.diagram);
  useEffect(() => {
    if (!on || typeof URL.createObjectURL !== 'function') return;
    const sheets = diagram.sheets ?? [];
    const there = new Set(sheets.map((s) => s.id));
    for (const id of Object.keys(useThumbs.getState().of)) if (!there.has(id)) put(id, null);
    let stop = () => {};
    const next = (i: number) => {
      if (i >= sheets.length) return;
      stop = idle(() => {
        // A drag begun meanwhile: after it there is a new drawing to do, or
        // the same one still.
        if (isPressed()) return wait(i);
        const { diagram: d, internal } = useEditorStore.getState();
        if (d !== diagram) return;
        put(sheets[i].id, sheetSvg(d, internal, sheets[i]));
        next(i + 1);
      });
    };
    const wait = (i: number) => {
      const timer = setTimeout(() => next(i), PAUSE_MS);
      stop = () => clearTimeout(timer);
    };
    // The first time there is nothing to look at yet.
    if (sheets.some((s) => !useThumbs.getState().of[s.id])) next(0);
    else wait(0);
    return () => stop();
  }, [on, diagram]);
}
