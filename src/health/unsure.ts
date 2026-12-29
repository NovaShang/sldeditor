/** Places that could not be read, by the sheet they stand on. */

import { useMemo } from 'react';
import { compile } from '../compiler';
import type { InternalModel } from '../compiler/internal-model';
import { annotationBBox } from '../lib/annotation-geom';
import { unsureSpots, type DiagramFile, type UnsureSpot } from '../model';
import { sheetIndexAt } from '../model/sheet';
import { useEditorStore } from '../store';
import { useUnsureCard } from '../store/unsure-card';
import { centerPoint } from './present';

const compiled = (d: DiagramFile): InternalModel => {
  const s = useEditorStore.getState();
  return s.diagram === d ? s.internal : compile(d);
};

function placeOf(d: DiagramFile, m: InternalModel, { on, prop }: UnsureSpot): readonly [number, number] | null {
  if (on === undefined) return null;
  if (prop === 'text') {
    const note = d.annotations?.find((a) => a.id === on);
    if (!note) return null;
    const b = annotationBBox(note);
    return [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  }
  const path = m.wireRenders.get(on)?.path;
  return path?.length ? path[Math.floor(path.length / 2)] : centerPoint(m, on);
}

/** Those of one sheet, the settled ones too. What is about nothing on a sheet
 *  goes with the first, so that each is on one. `sheetId` null: a drawing
 *  without sheets, all of them. */
export function unsureOnSheet(d: DiagramFile, sheetId: string | null): UnsureSpot[] {
  const spots = unsureSpots(d);
  if (!spots.length || sheetId === null || !d.sheets?.length) return spots;
  const at = d.sheets.findIndex((s) => s.id === sheetId);
  if (at < 0) return [];
  const m = compiled(d);
  return spots.filter((s) => {
    const p = placeOf(d, m, s);
    return Math.max(0, p ? sheetIndexAt(d.sheets, p) : 0) === at;
  });
}

const NONE: readonly number[] = [];

/** How many are open, sheet by sheet; in a drawing without sheets one number.
 *  None where nobody can settle them. */
export function useUnsureBySheet(): readonly number[] {
  const d = useEditorStore((s) => s.diagram);
  const readOnly = useEditorStore((s) => s.readOnly);
  const host = useUnsureCard((s) => s.open !== null);
  return useMemo(() => {
    if (!host || readOnly || !d.meta?.unsure) return NONE;
    const open = (id: string | null) => unsureOnSheet(d, id).filter((s) => !s.done).length;
    return d.sheets?.length ? d.sheets.map((s) => open(s.id)) : [open(null)];
  }, [d, readOnly, host]);
}

/** Those of all sheets. */
export const useUnsureOpen = (): number => useUnsureBySheet().reduce((a, b) => a + b, 0);
