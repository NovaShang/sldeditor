/**
 * "Fit drawing to sheet" — the frame is sized so the drawing fills the sheet's
 * drawing area, in either direction, and the drawing itself never moves.
 *
 * The complaints this answers: a wide one-line framed on A4 prints tiny
 * because the frame was rounded up to the next "nice" enlargement or left in
 * the wrong orientation, and a small drawing sits in one corner of the page
 * because a frame could never be smaller than the paper.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    get length() {
      return mem.size;
    },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
    removeItem: (k: string) => {
      mem.delete(k);
    },
    clear: () => {
      mem.clear();
    },
  } as Storage;
});

import { useEditorStore } from '../../src/store';
import { sheetContentArea, type DiagramFile, type Sheet } from '../../src/model';

/** A row of breakers `n` wide, 150 units apart. */
function row(n: number, sheets: Sheet[]): DiagramFile {
  const elements = Array.from({ length: n }, (_, i) => ({ id: `QF${i + 1}`, kind: 'breaker' }));
  const layout = Object.fromEntries(elements.map((e, i) => [e.id, { at: [i * 150, 0] as [number, number] }]));
  return { version: '1', elements, layout, sheets };
}

const store = () => useEditorStore.getState();
const sheet = (id = 'S1') => store().diagram.sheets!.find((s) => s.id === id)!;

/** Every device's box sits inside the sheet's drawing area. */
function allInside(id = 'S1') {
  const a = sheetContentArea(sheet(id));
  const internal = store().internal;
  for (const elId of internal.elements.keys()) {
    const at = internal.layout.get(elId)!.at;
    expect(at[0]).toBeGreaterThanOrEqual(a.x - 1);
    expect(at[0]).toBeLessThanOrEqual(a.x + a.w + 1);
    expect(at[1]).toBeGreaterThanOrEqual(a.y - 1);
    expect(at[1]).toBeLessThanOrEqual(a.y + a.h + 1);
  }
}

const A4L: Sheet = { id: 'S1', paper: 'a4', orientation: 'landscape', at: [0, 0] };

describe('fitDrawingToSheet', () => {
  beforeEach(() => store().setDiagram(row(30, [{ ...A4L, at: [5000, 5000] }])));

  it('frames a single sheet around the whole drawing, at the exact enlargement', () => {
    const r = store().fitDrawingToSheet('S1');
    expect(r).not.toBeNull();
    // Not a nice step: 30 breakers over 4350+ units on A4 needs ~4.4×.
    expect(sheet().scale).toBe(r!.scale);
    expect(Math.round(r!.scale * 100)).toBe(r!.scale * 100);
    expect(r!.scale).toBeGreaterThan(4);
    expect(r!.scale).toBeLessThan(5);
    allInside();
  });

  it('never moves the drawing, and is one undo entry', () => {
    const before = JSON.stringify(store().diagram.layout);
    const depth = store().past.length;
    store().fitDrawingToSheet('S1', { labels: true });
    expect(JSON.stringify(store().diagram.layout)).toBe(before);
    expect(store().past.length).toBe(depth + 1);
  });

  it("picks the orientation the drawing prints larger on with 'auto'", () => {
    store().setDiagram(row(30, [{ ...A4L, orientation: 'portrait' }]));
    const keep = store().fitDrawingToSheet('S1');
    expect(keep!.orientation).toBe('portrait');
    const auto = store().fitDrawingToSheet('S1', { orientation: 'auto' });
    expect(auto!.orientation).toBe('landscape');
    expect(auto!.scale).toBeLessThan(keep!.scale);
    expect(sheet().orientation).toBe('landscape');
  });

  it('switches paper when asked', () => {
    const a4 = store().fitDrawingToSheet('S1')!.scale;
    const a3 = store().fitDrawingToSheet('S1', { paper: 'a3' })!;
    expect(sheet().paper).toBe('a3');
    expect(a3.scale).toBeLessThan(a4);
  });

  it('shrinks the frame below paper size for a small drawing, so it prints larger', () => {
    store().setDiagram(row(2, [A4L]));
    const r = store().fitDrawingToSheet('S1')!;
    expect(r.scale).toBeLessThan(1);
    expect(sheet().scale).toBe(r.scale);
    allInside();
  });

  it('raises the label size only when labels would print too small, and only when asked', () => {
    store().fitDrawingToSheet('S1');
    expect(store().diagram.meta?.labelFontSize).toBeUndefined();
    const r = store().fitDrawingToSheet('S1', { labels: true })!;
    expect(r.labelFontSize).toBeGreaterThan(7);
    expect(store().diagram.meta?.labelFontSize).toBe(r.labelFontSize);
    // A small drawing: labels already print large — left alone.
    store().setDiagram(row(2, [A4L]));
    expect(store().fitDrawingToSheet('S1', { labels: true })!.labelFontSize).toBeUndefined();
    expect(store().diagram.meta?.labelFontSize).toBeUndefined();
  });

  it('with several sheets, fits only what this sheet holds', () => {
    const d = row(4, [A4L, { id: 'S2', paper: 'a4', orientation: 'landscape', at: [4000, 0] }]);
    // QF4 far away on sheet 2.
    d.layout!.QF4 = { at: [4400, 300] };
    store().setDiagram(d);
    const r = store().fitDrawingToSheet('S1')!;
    // Three breakers 300 apart fit A4 at well under 1×.
    expect(r.scale).toBeLessThan(1);
    expect(sheet('S2').at).toEqual([4000, 0]);
  });

  it('returns null for a missing or empty sheet', () => {
    expect(store().fitDrawingToSheet('nope')).toBeNull();
    store().setDiagram({ version: '1', elements: [], sheets: [A4L] });
    expect(store().fitDrawingToSheet('S1')).toBeNull();
  });
});
