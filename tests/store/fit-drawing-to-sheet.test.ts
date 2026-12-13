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
import { FIT_MARGIN_MM, UNITS_PER_MM, sheetContentArea, type DiagramFile, type Sheet } from '../../src/model';
import { elementLabelBoxes } from '../../src/lib/element-labels';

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

/**
 * A one-line: an incomer on a busbar and `n` named feeders below it, 150
 * units apart. The feeder names reach well past their symbols, so the
 * right-most label sticks out beyond everything else.
 */
function oneLine(n: number, sheets: Sheet[]): DiagramFile {
  const span = (n - 1) * 150 + 100;
  const cx = ((n - 1) * 150) / 2;
  const feeders = Array.from({ length: n }, (_, i) => ({
    id: `QF${i + 1}`,
    kind: 'breaker',
    name: `Feeder ${i + 1} pump`,
  }));
  return {
    version: '1',
    elements: [{ id: 'QF0', kind: 'breaker', name: 'Incomer main' }, ...feeders],
    buses: [{ id: 'B1', name: 'MAIN BUS', layout: { at: [cx, 200], span } }],
    layout: {
      QF0: { at: [cx, 60] },
      ...Object.fromEntries(feeders.map((e, i) => [e.id, { at: [i * 150, 340] as [number, number] }])),
    },
    wires: [
      { id: 'w0', ends: ['QF0.t2', 'B1'] },
      ...feeders.map((e) => ({ id: `w_${e.id}`, ends: ['B1', `${e.id}.t1`] as [string, string] })),
    ],
    sheets,
  };
}

/** Clear paper (mm) between the drawing's labels / bus and each edge of the drawing area. */
function clearanceMm(id = 'S1') {
  const sh = sheet(id);
  const a = sheetContentArea(sh);
  const { internal, diagram } = store();
  const k = UNITS_PER_MM * (sh.scale ?? 1);
  const labels = elementLabelBoxes(internal, {
    labelMode: diagram.meta?.labelMode,
    labelFontSize: diagram.meta?.labelFontSize,
    sheets: diagram.sheets,
  });
  let left = Infinity;
  let right = Infinity;
  let top = Infinity;
  let bottom = Infinity;
  const take = (x1: number, y1: number, x2: number, y2: number) => {
    left = Math.min(left, (x1 - a.x) / k);
    right = Math.min(right, (a.x + a.w - x2) / k);
    top = Math.min(top, (y1 - a.y) / k);
    bottom = Math.min(bottom, (a.y + a.h - y2) / k);
  };
  for (const l of labels.values()) take(l.x1, l.y1, l.x2, l.y2);
  const bus = internal.buses.get('B1')!.geometry;
  take(bus.at[0] - bus.span / 2, bus.at[1], bus.at[0] + bus.span / 2, bus.at[1]);
  const rightLabel = Math.max(...[...labels.values()].map((l) => l.x2));
  return {
    sides: [left, right, top, bottom],
    rightLabelMm: (a.x + a.w - rightLabel) / k,
    busEndMm: (a.x + a.w - (bus.at[0] + bus.span / 2)) / k,
  };
}

describe('fitDrawingToSheet keeps a paper margin around the ink', () => {
  const eps = 1e-6;

  it('a wide 60-feeder one-line: right-most label and bus end stay 3 mm inside', () => {
    expect(FIT_MARGIN_MM).toBe(3);
    store().setDiagram(oneLine(60, [A4L]));
    const r = store().fitDrawingToSheet('S1', { labels: true })!;
    // The label is wider than the bus overhang — the case that crossed the frame.
    expect(r.labelFontSize).toBeGreaterThan(7);
    expect(store().diagram.meta?.labelFontSize).toBe(r.labelFontSize);
    const c = clearanceMm();
    expect(c.rightLabelMm).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    expect(c.busEndMm).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    for (const side of c.sides) expect(side).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    // Still a fill, not a loose fit: the binding side is close to 3 mm.
    expect(Math.min(...c.sides)).toBeLessThan(FIT_MARGIN_MM + 1);
  });

  it('a small drawing that prints enlarged: still 3 mm on paper', () => {
    store().setDiagram(oneLine(5, [A4L]));
    const r = store().fitDrawingToSheet('S1')!;
    expect(r.scale).toBeLessThan(1);
    const c = clearanceMm();
    expect(c.rightLabelMm).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    expect(c.busEndMm).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    for (const side of c.sides) expect(side).toBeGreaterThanOrEqual(FIT_MARGIN_MM - eps);
    // Rounding the scale up to 1/100 is a coarser step below 1× (~1.2 % here,
    // ~1.7 mm a side on A4), so allow that much slack.
    expect(Math.min(...c.sides)).toBeLessThan(FIT_MARGIN_MM + 2.5);
  });
});
