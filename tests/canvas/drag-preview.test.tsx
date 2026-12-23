/**
 * While something is dragged the canvas shows the drawing the release leaves
 * behind: the same wires, and everything that belongs to the moved things in
 * the same frame.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropMoved, planMoved } from '../../src/canvas/join-feedback';
import { endPull, previewDrop, previewNewWire, previewPulled, useLiveModel } from '../../src/canvas/live-routes';
import { compile, type InternalModel } from '../../src/compiler';
import { elementLabelBoxes } from '../../src/lib/element-labels';
import { placeWireTexts } from '../../src/lib/wire-labels';
import type { DiagramFile, WireEnd } from '../../src/model';
import { useEditorStore, type WireEndSpec } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;
let shown: InternalModel;
const st = () => useEditorStore.getState();
function Probe() {
  shown = useLiveModel();
  return null;
}
const routes = (m: InternalModel) =>
  Object.fromEntries([...m.wireRenders].map(([id, r]) => [id, r.path.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6))]));
const drag = (ids: string[], by: [number, number]) =>
  act(() => previewDrop(host, planMoved(ids, by).drop));
const drop = (ids: string[], by: [number, number]) =>
  act(() => {
    previewDrop(host, null);
    dropMoved(new Map(ids.map((id) => [id, by])));
  });

beforeEach(() => {
  // Never in a hurry, however busy the machine.
  vi.spyOn(performance, 'now').mockReturnValue(0);
  host = document.createElement('div');
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => previewDrop(host, null));
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A tangle: devices on a grid, some a little off, some pins meeting. */
function tangle(seed: number): DiagramFile {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const kinds = ['breaker', 'fuse', 'contactor-3p', 'disconnector', 'load'];
  const ids = Array.from({ length: 30 }, (_, i) => `E${i}`);
  const pick = (): WireEnd => (rnd() < 0.15 ? 'B' : rnd() < 0.15 ? 'J1' : `${ids[Math.floor(rnd() * 30)]}.t${rnd() < 0.5 ? 1 : 2}`);
  const ends = Array.from({ length: 34 }, () => [pick(), pick()] as [WireEnd, WireEnd]).filter(([a, b]) => a !== b);
  return {
    version: '1',
    ...(rnd() < 0.5 ? { meta: { wireRouting: 'around' } } : {}),
    elements: ids.map((id) => ({ id, kind: kinds[Math.floor(rnd() * 5)] })),
    buses: [{ id: 'B', layout: { at: [300, -80], span: 600 } }],
    junctions: [
      { id: 'J1', layout: { at: [250, 250] } },
      { id: 'J2', layout: { at: [430, 130] } },
    ],
    layout: Object.fromEntries(ids.map((id, i) => [id, { at: [(i % 6) * 80 + (rnd() < 0.2 ? 4 : 0), Math.floor(i / 6) * 100] }])),
    wires: [
      ...ends.map((e, i) => ({
        id: `w${i}`,
        ends: e,
        ...(i % 9 === 0 ? { path: [[0, 0], [50, 0], [50, 330], [90, 330]] as [number, number][] } : {}),
      })),
      { id: 'loose', ends: ['E3.t1', 'J2'] },
    ],
  };
}

describe('labels that found a place of their own', () => {
  /** Four feeders with the frame rating and a cable each. */
  const feeders = (): DiagramFile => ({
    version: '1',
    elements: [0, 1, 2, 3].flatMap((i) => [
      { id: `QF${i}`, kind: 'breaker' },
      { id: `M${i}`, kind: 'async-motor' },
    ]),
    buses: [{ id: 'B', name: 'LV', showName: true, layout: { at: [150, 0], span: 600 } }],
    layout: Object.fromEntries([0, 1, 2, 3].flatMap((i) => [[`QF${i}`, { at: [i * 100, 100] }], [`M${i}`, { at: [i * 100, 240] }]])),
    wires: [0, 1, 2, 3].flatMap((i) => [
      { id: `a${i}`, ends: ['B', `QF${i}.t1`] as [WireEnd, WireEnd] },
      { id: `b${i}`, ends: [`QF${i}.t2`, `M${i}.t1`] as [WireEnd, WireEnd] },
    ]),
  });
  const fill = (): void =>
    st().dispatch((d) => ({
      ...d,
      elements: d.elements.map((e, i) => (e.kind === 'breaker' ? { ...e, params: { In: 100 + i, tripCurve: 'C', poles: 3, Icu: 32, frame: 160 } } : { ...e, params: { P: 11 } })),
      wires: d.wires!.map((w, i) => ({ ...w, ...(i % 2 ? { params: { cable: 'YJV22', size: '4×25 mm²' } } : {}) })),
    }));
  type Spot = [number, number];
  /** Where every device label is beside its device, and every cable's text. */
  const seen = (m: InternalModel) => ({
    labels: Object.fromEntries([...elementLabelBoxes(m)].map(([id, b]) => {
      const at = m.layout.get(id)!.at;
      return [id, [b.x1 - at[0], b.y1 - at[1]].map(Math.round)];
    })),
    cables: Object.fromEntries(placeWireTexts(m.wireRenders).map((t) => [t.wireId, [...t.world, t.textAnchor, !!t.upward, t.lines.length].join()])),
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('stay beside their devices, and drop where they are shown (%i)', (seed) => {
    act(() => st().setDiagram(feeders()));
    act(fill);
    expect(st().diagram.wires!.filter((w) => w.cablePlace)).toHaveLength(4);
    let r = seed;
    const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 12; n++) {
      const id = `${rnd() < 0.7 ? 'QF' : 'M'}${Math.floor(rnd() * 4)}`;
      const by: Spot = [Math.round(rnd() * 14 - 7) * 10, Math.round(rnd() * 8 - 4) * 10];
      const before = seen(st().internal);
      const mine = new Set(st().diagram.wires!.filter((w) => w.ends.some((e) => e.startsWith(`${id}.`))).map((w) => w.id));
      const side = new Map<string, string>();
      const turns = new Map([...mine].map((w) => [w, 0]));
      for (let k = 1; k <= 10; k++) {
        drag([id], [Math.round((by[0] * k) / 100) * 10, Math.round((by[1] * k) / 100) * 10]);
        const now = seen(shown);
        expect(now.labels).toEqual(before.labels);
        for (const w of mine) {
          const next = now.cables[w]?.split(',').slice(2).join() ?? '';
          if (side.has(w) && next !== side.get(w)) turns.set(w, turns.get(w)! + 1);
          side.set(w, next);
        }
      }
      // It gives way to another conductor, and may come back once past it.
      expect(Math.max(...turns.values())).toBeLessThanOrEqual(2);
      drag([id], by);
      const last = seen(shown);
      drop([id], by);
      expect(seen(st().internal)).toEqual(last);
      // And the file opens as it was left.
      expect(seen(compile(st().diagram))).toEqual(last);
    }
  });
});

describe('the wires seen are the wires got', () => {
  it.each([1, 2, 3, 4, 5, 6])('drawing %i', (seed) => {
    st().setDiagram(tangle(seed));
    const all = [...st().diagram.elements.map((e) => e.id), 'B', 'J1'];
    let r = seed;
    const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
    for (let n = 0; n < 12; n++) {
      const ids = [...new Set(Array.from({ length: n % 3 === 0 ? 5 : 1 }, () => all[Math.floor(rnd() * all.length)]))];
      const by: [number, number] = [Math.round(rnd() * 24 - 12) * 10, Math.round(rnd() * 24 - 12) * 10];
      drag(ids, [by[0] / 2, 0]);
      drag(ids, by);
      const seen = routes(shown);
      const places = Object.fromEntries(shown.layout);
      drop(ids, by);
      expect(routes(st().internal)).toEqual(seen);
      expect(Object.fromEntries(st().internal.layout)).toEqual(places);
    }
  });

  it.each([1, 2, 3, 4])('for a wire pulled or put elsewhere, drawing %i', (seed) => {
    let r = seed;
    const rnd = (n: number) => Math.floor(((r = (r * 48271) % 2147483647) / 2147483647) * n);
    let compared = 0;
    for (let n = 0; n < 12; n++) {
      st().setDiagram(tangle(seed));
      const { diagram, internal } = st();
      const pins = [...internal.terminals.keys()];
      const wires = diagram.wires!.filter((w) => internal.wireRenders.has(w.id));
      const to: WireEndSpec = [
        { end: pins[rnd(pins.length)] },
        { end: 'B' },
        { junctionAt: [rnd(50) * 10, rnd(50) * 10] as [number, number] },
        (() => {
          const w = wires[rnd(wires.length)];
          const at = internal.wireRenders.get(w.id)!.path[1];
          return { onWire: w.id, at: [at[0], at[1]] as [number, number] };
        })(),
      ][n % 4];
      const w = wires[rnd(wires.length)];
      const moves = n % 2 ? { wireId: w.id, k: 1 as const } : undefined;
      const from = moves ? w.ends[0] : pins[rnd(pins.length)];
      const world = (internal.terminals.get(from as `${string}.${string}`)?.world ?? [0, 0]) as [number, number];
      const seen = previewNewWire(diagram, { spec: { end: from }, world, ref: from, moves }, to);
      if (moves) st().reconnectWire(w.id, 1, to);
      else st().connectWire({ end: from }, to);
      if (!seen) continue;
      compared++;
      const now = routes(st().internal);
      for (const [id, path] of Object.entries(routes({ wireRenders: seen.others } as InternalModel))) {
        if (now[id]) expect(path).toEqual(now[id]);
      }
      const added = Object.entries(now).filter(([id]) => !seen.others.has(id)).map(([, path]) => path);
      const mine = seen.path.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6));
      expect([...added, ...added.map((p) => [...p].reverse())]).toContainEqual(mine);
    }
    expect(compared).toBeGreaterThan(6);
  });

  it('a pulled wire that is too much for a frame runs along alone, and the others follow at rest', () => {
    st().setDiagram(tangle(3));
    const { diagram, internal } = st();
    const from = { spec: { end: 'E1.t1' as WireEnd }, world: internal.terminals.get('E1.t1')!.world as [number, number], ref: 'E1.t1' };
    let clock = 0;
    vi.mocked(performance.now).mockImplementation(() => (clock += 100));
    let same = 0;
    for (let n = 0; n < 40; n++) {
      const to = { junctionAt: [(n % 8) * 60 + 20, n * 12 + 30].map((v) => Math.round(v / 10) * 10) as [number, number] };
      const quick = previewPulled(diagram, from, to, undefined, false);
      const full = previewNewWire(diagram, from, to);
      if (n) {
        expect(quick?.rough).toBe(true);
        for (const [id, r] of quick!.others) expect(r).toBe(internal.wireRenders.get(id));
      }
      expect(previewPulled(diagram, from, to, undefined, true)).toEqual(full);
      if (JSON.stringify(quick?.path) === JSON.stringify(full?.path)) same++;
    }
    endPull();
    // Alone it nearly always runs as it will.
    expect(same).toBeGreaterThan(30);
  });

  it('also when the drop connects pins, and with positions left to auto-layout', () => {
    const d: DiagramFile = {
      version: '1',
      elements: ['A', 'B', 'C'].map((id) => ({ id, kind: 'breaker' })),
      wires: [{ id: 'w', ends: ['A.t2', 'B.t1'] }],
      layout: { A: { at: [0, 0] }, B: { at: [0, 200] }, C: { at: [104, 0] } },
    };
    st().setDiagram(d);
    // C's upper pin ends up 4 units beside B's lower one, and is pulled over.
    drag(['C'], [-100, 240]);
    const seen = routes(shown);
    expect(shown.layout.get('C')!.at).toEqual([0, 240]);
    drop(['C'], [-100, 240]);
    expect(routes(st().internal)).toEqual(seen);
    expect(st().diagram.wires).toHaveLength(2);

    st().setDiagram({ ...d, layout: undefined });
    drag(['B'], [70, 30]);
    const laid = routes(shown);
    drop(['B'], [70, 30]);
    expect(routes(st().internal)).toEqual(laid);
  });
});

describe('what belongs to a device moves with it', () => {
  it('keeps every node’s own transform and gives it back', () => {
    st().setDiagram(tangle(1));
    host.innerHTML =
      '<svg><g data-element-id="E0" transform="translate(1 2)"></g><circle data-element-id="E0"></circle>' +
      '<g data-element-label="E0" transform="translate(5 5)"></g><rect data-follows="E0"></rect>' +
      '<g data-element-id="E1" transform="translate(9 9)"></g></svg>';
    const seen = () => [...host.querySelectorAll('svg > *')].map((e) => e.getAttribute('transform'));
    const before = seen();
    drag(['E0'], [30, 10]);
    const t = 'translate(30 10)';
    expect(seen()).toEqual([`${t} translate(1 2)`, t, `${t} translate(5 5)`, t, 'translate(9 9)']);
    act(() => previewDrop(host, null));
    expect(seen()).toEqual(before);
  });
});

describe('a drawing too big to route again in a frame', () => {
  it('routes the wires of the dragged device at once and the rest when the pointer rests', () => {
    vi.useFakeTimers();
    st().setDiagram({
      version: '1',
      meta: { wireRouting: 'around' },
      elements: ['A', 'B', 'C', 'D'].map((id) => ({ id, kind: 'breaker' })),
      wires: [
        { id: 'mine', ends: ['A.t2', 'B.t1'] },
        { id: 'other', ends: ['C.t2', 'D.t1'] },
      ],
      layout: { A: { at: [0, 0] }, B: { at: [0, 200] }, C: { at: [200, 0] }, D: { at: [200, 300] } },
    });
    const other = () => routes(shown).other.length;
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 30));
    drag(['B'], [100, 0]);
    // B now stands in the other wire's way.
    drag(['B'], [200, -50]);
    expect(routes(shown).mine.at(-1)).toEqual([200, 130]);
    expect(other()).toBe(2);
    act(() => vi.advanceTimersByTime(100));
    expect(other()).toBeGreaterThan(2);
    const seen = routes(shown);
    drop(['B'], [200, -50]);
    expect(routes(st().internal)).toEqual(seen);
  });

  it('takes turns when even those are too many, and every wire still ends on its pin', () => {
    vi.useFakeTimers();
    const n = 12;
    st().setDiagram({
      version: '1',
      meta: { wireRouting: 'around' },
      elements: ['HUB', ...Array.from({ length: n }, (_, i) => `E${i}`)].map((id) => ({ id, kind: 'breaker' })),
      wires: Array.from({ length: n }, (_, i) => ({ id: `w${i}`, ends: ['HUB.t1', `E${i}.t1`] })),
      layout: {
        HUB: { at: [300, 400] },
        ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`E${i}`, { at: [i * 60, (i % 3) * 90] }])),
      },
    });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 30));
    for (let k = 1; k <= 20; k++) {
      drag(['HUB'], [k * 10, -k * 10]);
      for (const p of Object.values(routes(shown))) {
        expect([p[0], p.at(-1)]).toContainEqual([300 + k * 10, 380 - k * 10]);
        // Drawn out by one corner at most, not one more at every step.
        expect(p.length).toBeLessThan(10);
        p.forEach((q, i) => i && expect(q[0] === p[i - 1][0] || q[1] === p[i - 1][1]).toBe(true));
      }
    }
    act(() => vi.advanceTimersByTime(100));
    const seen = routes(shown);
    drop(['HUB'], [200, -200]);
    expect(routes(st().internal)).toEqual(seen);
  });
});
