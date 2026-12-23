/** Longer labels find room; the ones that were there stay. */
import { expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { elementLabelBoxes, LABEL_FONT_SIZE, labelTextWidth } from '../../src/lib/element-labels';
import { placeWireLabels, placeWireTexts, wireTextBox } from '../../src/lib/wire-labels';
import { CIRCUIT_DIAGRAM } from '../../src/demo/circuit-diagram';
import { SAMPLE_DIAGRAM } from '../../src/demo/sample-diagram';
import { busNameBox, placeBusNames } from '../../src/lib/circuit-marks';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

/** The drawing with `next` entered into it. */
const entered = (from: DiagramFile, next: DiagramFile) => {
  const s = useEditorStore.getState;
  s().setDiagram(from);
  s().dispatch(() => next);
  return s();
};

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
  const m = entered(doc(false), doc(true)).internal;
  const boxes = [...elementLabelBoxes(m)].map(([id, b]) => ({ id, ...b }));
  for (const p of placeWireTexts(m.wireRenders)) boxes.push({ id: p.wireId, ...wireTextBox(p, LABEL_FONT_SIZE, labelTextWidth) });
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

it('nothing gets a place without them, nor what the user has placed', () => {
  const places = (from: DiagramFile, next: DiagramFile) => entered(from, next).diagram.elements.filter((e) => e.labelPlace).map((e) => e.id);
  expect(places({ version: '1', elements: [] }, doc(false))).toEqual([]);
  expect(places(doc(false), doc(true))).toContain('T1');
  const d = doc(true);
  for (const e of d.elements) e.labelOffset = [3, 4];
  expect(places(doc(false), d)).toEqual([]);
});

/** Whether the cable text of every wire is nearer to its own wire than to any other conductor. One that
 *  runs along its wire may be crossed by another. */
function strays(d: DiagramFile, m = compile(d)): string[] {
  const out: string[] = [];
  for (const t of placeWireTexts(m.wireRenders, d.meta?.labelFontSize)) {
    if (t.part !== 'cable') continue;
    const b = wireTextBox(t, d.meta?.labelFontSize ?? LABEL_FONT_SIZE, labelTextWidth);
    const along = t.upward ? 1 : t.textAnchor === 'middle' ? 0 : undefined;
    const from = (id: string) =>
      Math.min(...m.wireRenders.get(id)!.path.slice(1).map(([x, y], i) => {
        const [px, py] = m.wireRenders.get(id)!.path[i];
        const axis = Math.abs(x - px) >= Math.abs(y - py) ? 0 : 1;
        if (id !== t.wireId && along !== undefined && axis !== along) return Infinity;
        const dx = Math.max(0, b.x1 - Math.max(x, px), Math.min(x, px) - b.x2);
        return Math.hypot(dx, Math.max(0, b.y1 - Math.max(y, py), Math.min(y, py) - b.y2));
      }));
    const own = from(t.wireId);
    const node = (id: string) => m.terminalToNode.get(d.wires!.find((w) => w.id === id)!.ends[0]);
    for (const id of m.wireRenders.keys()) if (node(id) !== node(t.wireId) && from(id) <= own) out.push(`${t.wireId} (${own}) by ${id} (${from(id)})`);
  }
  return out;
}

const cabled = (d: DiagramFile, cable: string, size: string): DiagramFile => ({
  ...d,
  wires: d.wires!.map((w) => ({ ...w, params: { cable, size }, labelParams: ['cable', 'size'] })),
});

const CABLES = [['', '2.5 mm²'], ['H07V-K', '2.5 mm²'], ['YJV22-0.6/1kV', '4×95 mm²']] as const;

it.each(CABLES)('on parallel conductors "%s %s" reads as that of its own', (cable, size) => {
  for (const pitch of [20, 30, 40, 60, 80, 90, 120]) {
    for (const upright of [true, false]) {
      const at = (i: number, end: number): [number, number] => (upright ? [i * pitch, end] : [end, i * pitch]);
      const names = ['L1', 'L2', 'L3', 'N', 'PE'];
      const d: DiagramFile = {
        version: '1',
        elements: [],
        junctions: names.flatMap((n, i) => [{ id: `${n}a`, layout: { at: at(i, 0) } }, { id: `${n}b`, layout: { at: at(i, 120) } }]),
        wires: names.map((n) => ({ id: n, ends: [`${n}a`, `${n}b`], label: n })),
      };
      const full = cabled(d, cable, size);
      expect(strays(full), `${pitch} ${upright}`).toEqual([]);
      const typed = entered(d, full);
      expect(strays(typed.diagram, typed.internal), `${pitch} ${upright} typed`).toEqual([]);
      // The name is where it is without a cable.
      expect(placeWireLabels(compile(full).wireRenders)).toEqual(placeWireLabels(compile(d).wireRenders));
    }
  }
});

it.each(CABLES)('and "%s %s" on the demo drawings', (cable, size) => {
  for (const d of [CIRCUIT_DIAGRAM, SAMPLE_DIAGRAM]) expect(strays(cabled(d, cable, size))).toEqual([]);
});

it('the cable of a short bus tie is clear of the names of the busbars', () => {
  const d: DiagramFile = {
    version: '1',
    elements: [{ id: 'QT', kind: 'breaker', name: 'Bus Tie' }],
    buses: [
      { id: 'A', name: '0.4 kV Bus A', showName: true, layout: { at: [-200, 0], span: 320 } },
      { id: 'B', name: '0.4 kV Bus B', showName: true, layout: { at: [200, 0], span: 320 } },
    ],
    layout: { QT: { at: [0, 0], rot: 90 } },
    wires: [
      { id: 'a', ends: ['A', 'QT.t2'], params: { cable: 'YJV22-0.6/1kV', size: '4×95 mm²' }, labelParams: ['cable', 'size'] },
      { id: 'b', ends: ['QT.t1', 'B'], params: { cable: 'YJV22-0.6/1kV', size: '4×95 mm²' }, labelParams: ['cable', 'size'] },
    ],
  };
  const m = entered({ ...d, wires: d.wires!.map(({ id, ends }) => ({ id, ends })) }, d).internal;
  const names = placeBusNames(m, LABEL_FONT_SIZE).map((n) => busNameBox(n, LABEL_FONT_SIZE));
  expect(names).toHaveLength(2);
  for (const t of placeWireTexts(m.wireRenders)) {
    const b = wireTextBox(t, LABEL_FONT_SIZE, labelTextWidth);
    for (const n of names) expect(b.x1 < n.x1 && b.x2 > n.x0 && b.y1 < n.y1 && b.y2 > n.y0).toBe(false);
  }
});
