/**
 * Automatic wires that used to be drawn through a symbol or on top of another
 * net's conductor are routed round it since 2026-12, saved drawings included.
 *
 * The snapshots of finished drawings stay as they were written. A drawing
 * with such a wire names it here with its new route: the helper checks the
 * route, checks that no other wire left its old line, then puts the old lines
 * back, so the comparison still proves that nothing else changed.
 */

import { expect } from 'vitest';
import { compile } from '../../src/compiler';
import { routeWire } from '../../src/compiler/auto-route';
import type { DiagramFile } from '../../src/model';

export type CorrectedWires = Record<string, [number, number][]>;

export function compileWithOldLines(file: DiagramFile, corrected: CorrectedWires = {}) {
  const m = compile(file);
  const moved: CorrectedWires = {};
  for (const w of file.wires ?? []) {
    const r = m.wireRenders.get(w.id);
    if (!r || r.userEdited) continue;
    const old = routeWire(w, m)!.path;
    if (JSON.stringify(old) === JSON.stringify(r.path)) continue;
    moved[w.ends.join(' ')] = r.path;
    r.path = old;
  }
  expect(moved).toEqual(corrected);
  return m;
}
