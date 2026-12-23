/** Longer labels find room; the ones that were there stay. */
import { expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { elementLabelBoxes, LABEL_FONT_SIZE, labelTextWidth } from '../../src/lib/element-labels';
import { placeWireLabels } from '../../src/lib/wire-labels';
import type { DiagramFile } from '../../src/model';

const doc = (filled: boolean): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'G', kind: 'grid-source' },
    { id: 'QF1', kind: 'breaker', params: filled ? { In: 250, tripCurve: 'D', poles: 3, Icu: 50, frame: 400 } : { In: 250 }, ...(filled ? { labelParams: ['frame'] } : {}) },
    { id: 'T1', kind: 'transformer-2w', params: { S: 0.63, ratio: '10/0.4kV', ...(filled ? { uk: 6, vectorGroup: 'Dyn11' } : {}) }, ...(filled ? { labelParams: ['uk', 'vectorGroup'] } : {}) },
    { id: 'E1', kind: 'earth' },
  ],
  layout: { G: { at: [0, 0] }, QF1: { at: [0, 80] }, T1: { at: [0, 180] }, E1: { at: [70, 130], rot: 180 } },
  wires: [
    { id: 'a', ends: ['G.t_bottom', 'QF1.t1'] },
    { id: 'b', ends: ['QF1.t2', 'T1.t1'], ...(filled ? { params: { cable: 'YJV22-8.7/15kV', size: '3×95 mm²' }, labelParams: ['cable', 'size'] } : {}) },
    { id: 'n', ends: ['T1.t_n', 'E1.t1'] },
  ],
});

it('text with new ratings is clear of wires and other text', () => {
  const m = compile(doc(true));
  const boxes = [...elementLabelBoxes(m)].map(([id, b]) => ({ id, ...b }));
  for (const [id, p] of placeWireLabels(m.wireRenders)) {
    boxes.push({ id, x1: p.world[0], x2: p.world[0] + labelTextWidth(p.lines, LABEL_FONT_SIZE), y1: p.world[1] - 5, y2: p.world[1] + (p.lines.length - 1) * p.lineHeight + 1 });
  }
  for (const a of boxes) {
    for (const b of boxes) {
      if (a.id < b.id) expect(a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1, `${a.id} over ${b.id}`).toBe(false);
    }
    for (const r of m.wireRenders.values()) {
      r.path.slice(1).forEach(([x, y], i) => {
        const [px, py] = r.path[i];
        const hit = Math.min(x, px) < a.x2 && Math.max(x, px) > a.x1 && Math.min(y, py) < a.y2 && Math.max(y, py) > a.y1;
        expect(hit, `${a.id} on ${r.wireId}`).toBe(false);
      });
    }
  }
});

it('nothing moves without them, nor what the user has placed', () => {
  expect(compile(doc(false)).labelShift).toBeUndefined();
  const d = doc(true);
  for (const e of d.elements) e.labelOffset = [3, 4];
  expect(compile(d).labelShift).toBeUndefined();
});
