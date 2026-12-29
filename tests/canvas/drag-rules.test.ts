/**
 * What a mouse drag does depends on what is under the pointer, not on what is
 * selected: a pin pulls a wire, the rest of a device moves it, a rail of a
 * circuit diagram gives a branch and its grip moves it.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { placeWireOnly, usePull } from '../../src/canvas/pull-part';
import { SelectTool } from '../../src/canvas/tools/SelectTool';
import type { ToolContext } from '../../src/canvas/tools/types';
import { pinUnder, resolveDragTarget } from '../../src/canvas/wire-drag';
import { getWireTarget } from '../../src/canvas/wire-target-bus';
import { targetBox } from '../../src/health/present';
import type { DiagramFile, WireEnd } from '../../src/model';
import { useEditorStore } from '../../src/store';

type Pt = [number, number];
const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => w.ends.join('>'));
let scale = 1;
let host: HTMLDivElement;
let ctx: ToolContext;

const tagged = (attrs: Record<string, string>, cls = '') => {
  const el = document.createElement('i');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.className = cls;
  host.append(el);
  return el;
};
const body = (id: string) => tagged({ 'data-element-id': id });
const dot = (ref: string) => tagged({ 'data-element-id': ref.split('.')[0], 'data-terminal-id': ref });
const pin = (ref: string) => S().internal.terminals.get(ref as `${string}.${string}`)!.world as Pt;

function send(type: 'Down' | 'Move' | 'Up' | 'Cancel', p: Pt, target: Element = host, shiftKey = false): void {
  const e = new PointerEvent('x', { pointerId: 1, pointerType: 'mouse', clientX: p[0] * scale, clientY: p[1] * scale, shiftKey });
  Object.defineProperty(e, 'target', { value: target });
  SelectTool[`onPointer${type}`]?.(e, ctx);
}
function drag(from: Pt, by: Pt, target: Element): void {
  const to: Pt = [from[0] + by[0], from[1] + by[1]];
  send('Down', from, target);
  send('Move', [from[0] + by[0] / 2, from[1] + by[1] / 2]);
  send('Move', to);
  send('Up', to);
}

const doc = (extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: [
    { id: 'A', kind: 'breaker' },
    { id: 'T', kind: 'terminal' },
  ],
  layout: { A: { at: [100, 300] }, T: { at: [400, 300] } },
  ...extra,
});

beforeEach(() => {
  scale = 1;
  document.elementFromPoint = () => null;
  host = document.createElement('div');
  Object.assign(host, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false });
  ctx = {
    viewport: {
      screenToSvg: (x: number, y: number) => [x / scale, y / scale],
      getViewport: () => ({ tx: 0, ty: 0, scale }),
    },
    hostEl: host,
  } as unknown as ToolContext;
  S().setDiagram(doc());
});

describe.each([['not selected', []], ['selected', ['A']]])('a device that is %s', (_, selection) => {
  beforeEach(() => S().setSelection(selection));

  it('gives a wire from its pin', () => {
    drag(pin('A.t2'), [80, 60], dot('A.t2'));
    expect(wires()).toEqual(['A.t2>J1']);
    expect(S().diagram.layout!.A.at).toEqual([100, 300]);
    expect(S().past).toHaveLength(1);
  });
  it('also from just beside the dot', () => {
    const [x, y] = pin('A.t2');
    drag([x + 3, y - 5], [80, 60], body('A'));
    expect(wires()).toEqual(['A.t2>J1']);
  });
  it('moves by its body', () => {
    drag([100, 300], [80, 60], body('A'));
    expect(wires()).toEqual([]);
    expect(S().diagram.layout!.A.at).toEqual([180, 360]);
  });
  it('is selected by a click on its pin, and no wire flashes up', () => {
    const p = pin('A.t2');
    send('Down', p, dot('A.t2'));
    send('Move', [p[0] + 1, p[1] + 1]);
    expect(S().wireDragFrom).toBeNull();
    send('Up', [p[0] + 1, p[1] + 1]);
    expect(S().selection).toEqual(['A']);
    expect(wires()).toEqual([]);
  });
});

it('shift-click on a pin adds the device to the selection', () => {
  S().setSelection(['T']);
  send('Down', pin('A.t1'), dot('A.t1'), true);
  send('Up', pin('A.t1'), host, true);
  expect(S().selection).toEqual(['T', 'A']);
});

it('a cancelled pull leaves nothing', () => {
  const p = pin('A.t2');
  send('Down', p, dot('A.t2'));
  send('Move', [p[0] + 50, p[1] + 50]);
  expect(S().wireDragFrom).not.toBeNull();
  send('Cancel', p);
  expect(S().wireDragFrom).toBeNull();
  expect(wires()).toEqual([]);
});

it('every symbol keeps a middle to move it by, at any zoom', () => {
  for (scale of [0.2, 1, 6]) {
    for (const [kind, lib] of S().internal.library) {
      if (lib.stretchable) continue;
      const [x, y, w, h] = lib.viewBox.split(/\s+/).map(Number);
      S().setDiagram({ version: '1', elements: [{ id: 'X', kind }], layout: { X: { at: [0, 0] } } });
      let moves = 0;
      for (let i = 0; i < 20; i++) {
        for (let j = 0; j < 20; j++) {
          const p: Pt = [(x + (w * (i + 0.5)) / 20) * scale, (y + (h * (j + 0.5)) / 20) * scale];
          if (!pinUnder(body('X'), p, ctx.viewport)) moves++;
        }
      }
      expect(moves, kind).toBeGreaterThan(150);
    }
  }
});

describe('a rail of a circuit diagram', () => {
  beforeEach(() =>
    S().setDiagram(
      doc({ meta: { diagramType: 'circuit' }, buses: [{ id: 'L', layout: { at: [200, 0], span: 400 } }] }),
    ),
  );
  it.each([['not selected', []], ['selected', ['L']]])('gives a branch when %s', (_, selection) => {
    S().setSelection(selection);
    drag([300, 0], [0, 100], tagged({ 'data-element-id': 'L', 'data-bus-id': 'L' }));
    // Let go in the open it asks what goes there; the wire alone is an answer.
    expect(wires()).toEqual([]);
    placeWireOnly(usePull.getState().pull!);
    expect(wires()).toEqual(['L>J1']);
    expect(S().diagram.buses![0].layout!.at).toEqual([200, 0]);
  });
  it('is moved by its grip, with all that is selected', () => {
    S().setSelection(['L', 'A']);
    drag([200, 0], [0, 100], tagged({ 'data-element-id': 'L' }, 'ole-bus-move'));
    expect(S().diagram.buses![0].layout!.at).toEqual([200, 100]);
    expect(S().diagram.layout!.A.at).toEqual([100, 400]);
    expect(wires()).toEqual([]);
  });
});

describe('a wire let go on a device beside its pins', () => {
  const three = (w: [string, string][] = []) =>
    doc({
      elements: ['A', 'B', 'C'].map((id) => ({ id, kind: 'breaker' })),
      layout: { A: { at: [100, 300] }, B: { at: [400, 300] }, C: { at: [700, 300] } },
      wires: w.map((ends, i) => ({ id: `w${i}`, ends: ends as [WireEnd, WireEnd] })),
    });
  // Off the reach of its pins; the lower pin is nearer.
  const inB: Pt = [400, 304];
  const pull = (from: string, to: Pt) => {
    const p = pin(from);
    drag(p, [to[0] - p[0], to[1] - p[1]], dot(from));
  };
  beforeEach(() => {
    scale = 4;
  });

  it('goes to the nearest pin, and says so before', () => {
    S().setDiagram(three());
    send('Down', pin('A.t2'), dot('A.t2'));
    send('Move', inB);
    expect(getWireTarget()).toMatchObject({ ref: 'B.t2', world: pin('B.t2') });
    send('Up', inB);
    expect(wires()).toEqual(['A.t2>B.t2']);
  });
  it('prefers a free pin', () => {
    S().setDiagram(three([['C.t2', 'B.t2']]));
    pull('A.t2', inB);
    expect(wires()).toContain('A.t2>B.t1');
  });
  it('with none free goes to the nearest, and draws nothing to a device it feeds already', () => {
    S().setDiagram(three([['C.t2', 'B.t2'], ['C.t1', 'B.t1']]));
    pull('A.t2', inB);
    expect(wires()).toContain('A.t2>B.t2');
    pull('A.t2', inB);
    expect(S().past).toHaveLength(1);
  });
  it('does not grab from outside', () => {
    S().setDiagram(three());
    const { maxX } = targetBox(S().internal, 'B')!;
    pull('A.t2', [maxX + 1, 300]);
    expect(wires()).toEqual(['A.t2>J1']);
  });
  it('draws nothing on the device it comes from', () => {
    S().setDiagram(three());
    pull('A.t2', [100, 300]);
    expect(wires()).toEqual([]);
    expect(S().past).toHaveLength(0);
  });
  it('the same for a loose end', () => {
    S().setDiagram({ ...three([['A.t2', 'J1']]), junctions: [{ id: 'J1', layout: { at: [500, 500] } }] });
    drag([500, 500], [inB[0] - 500, inB[1] - 500], tagged({ 'data-element-id': 'J1', 'data-junction-id': 'J1' }));
    expect(wires()).toEqual(['A.t2>B.t2']);
  });
});

/** What lies under a point, as the browser has it: the symbols let the pointer
 *  through while a wire is pulled, and only then their pins do not. */
function browser(): void {
  const els = new Map<string, Element>();
  const el = (attrs: Record<string, string>) => {
    const key = JSON.stringify(attrs);
    if (!els.has(key)) els.set(key, tagged(attrs));
    return els.get(key)!;
  };
  document.elementFromPoint = (cx, cy) => {
    const [x, y] = [cx / scale, cy / scale];
    const m = S().internal;
    const pulling = host.classList.contains('tool-wire');
    if (pulling) {
      for (const t of m.terminals.values()) {
        if (Math.hypot(t.world[0] - x, t.world[1] - y) <= 3) {
          return el({ 'data-element-id': t.elementId, 'data-terminal-id': t.ref });
        }
      }
    }
    for (const [id, j] of m.junctions) {
      if (Math.hypot(j.world[0] - x, j.world[1] - y) <= 5) return el({ 'data-junction-id': id });
    }
    for (const r of m.wireRenders.values()) {
      for (let i = 1; i < r.path.length; i++) {
        const [[ax, ay], [bx, by]] = [r.path[i - 1], r.path[i]];
        if (x >= Math.min(ax, bx) - 6 && x <= Math.max(ax, bx) + 6 && y >= Math.min(ay, by) - 6 && y <= Math.max(ay, by) + 6) {
          return el({ 'data-wire-id': r.wireId });
        }
      }
    }
    if (!pulling) {
      for (const id of m.elements.keys()) {
        const b = targetBox(m, id)!;
        if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) return el({ 'data-element-id': id });
      }
    }
    for (const id of m.buses.keys()) {
      const b = targetBox(m, id)!;
      if (x >= b.minX && x <= b.maxX && Math.abs(y - b.minY) <= 6) return el({ 'data-element-id': id, 'data-bus-id': id });
    }
    return host;
  };
}

describe('what is drawn wins over the symbol around it', () => {
  // A bus across the box of a transformer.
  const cross = () =>
    doc({
      elements: [{ id: 'T', kind: 'transformer-2w' }, { id: 'S', kind: 'fuse' }, { id: 'M', kind: 'fuse' }],
      layout: { T: { at: [200, 60] }, S: { at: [-140, 150] }, M: { at: [0, 300] } },
      buses: [{ id: 'B', layout: { at: [100, -60], span: 300 } }],
      wires: [{ id: 'w', ends: ['S.t2', 'M.t1'] }],
    });
  beforeEach(() => {
    scale = 2;
    browser();
    S().setDiagram(cross());
  });
  it('a bus inside the box of a transformer', () => {
    const p = pin('S.t1');
    drag(p, [200 - p[0], -60 - p[1]], dot('S.t1'));
    expect(wires()).toContain('S.t1>B');
  });
  it('and for one that comes from that transformer', () => {
    const p = pin('T.t1');
    drag(p, [200 - p[0], -60 - p[1]], dot('T.t1'));
    expect(wires()).toContain('T.t1>B');
  });
  it('a bus beside the pin of a breaker that stands on it', () => {
    S().setDiagram({
      ...cross(),
      elements: [{ id: 'Q', kind: 'breaker' }, { id: 'S', kind: 'fuse' }],
      layout: { Q: { at: [100, -40] }, S: { at: [-140, 150] } },
      wires: [],
    });
    const p = pin('S.t1');
    drag(p, [106 - p[0], -60 - p[1]], dot('S.t1'));
    expect(wires()).toEqual(['S.t1>B']);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('the release does what the preview showed, drawing %i', (seed) => {
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const kinds = ['transformer-2w', 'breaker', 'contactor-3p', 'motor-3ph', 'inverter', 'transformer-3w', 'load'];
    for (let n = 0; n < 40; n++) {
      scale = [0.4, 1, 2, 4][rnd(4)];
      const ids = Array.from({ length: 7 }, (_, i) => `E${i}`);
      const at = (): Pt => [rnd(30) * 10, rnd(30) * 10];
      S().setDiagram({
        version: '1',
        elements: ids.map((id) => ({ id, kind: kinds[rnd(kinds.length)] })),
        layout: Object.fromEntries(ids.map((id) => [id, { at: at() }])),
        buses: [{ id: 'B', layout: { at: at(), span: 300 } }],
      });
      const pins = [...S().internal.terminals.keys()];
      const some = () => pins[rnd(pins.length)];
      for (let i = 0; i < 4; i++) S().connectWire({ end: some() }, { end: i ? some() : 'B' });
      const from = some();
      const b = S().internal.buses.get('B')!.geometry.at;
      const p = pin(from);
      const to: Pt = n % 2 ? at() : [b[0] - 140 + rnd(280), b[1] + rnd(5) - 2];
      const before = S().diagram;
      browser();
      SelectTool.onActivate?.(ctx);
      S().clearSelection();
      const direct = dot(from);
      send('Down', p, direct);
      // Pins may lie on each other: the press decides which one it is.
      send('Move', [p[0] + 40, p[1] + 40]);
      send('Move', to);
      const seen = getWireTarget();
      const source = S().wireDragFrom?.ref;
      send('Up', to);
      const known = new Set(before.wires?.map((w) => w.id));
      const added = (S().diagram.wires ?? []).filter((w) => !known.has(w.id));
      if (!seen || !source) {
        expect(added).toEqual([]);
        continue;
      }
      const mine = added.find((w) => w.ends.includes(source));
      const joint = S().diagram.junctions?.at(-1);
      if (seen.ref) {
        const were = before.wires?.some((w) => w.ends.includes(source) && w.ends.includes(seen.ref!));
        if (!were) expect(mine?.ends).toContain(seen.ref);
        else expect(added).toEqual([]);
      } else if (mine) expect(joint?.layout?.at).toEqual(seen.world);
      // On the bus, with no wire or pin there: the bus.
      const free = [...S().internal.terminals.values()].every((t) => Math.hypot(t.world[0] - to[0], t.world[1] - to[1]) > 28);
      const under = before.wires?.length && document.elementFromPoint(to[0] * scale, to[1] * scale)?.hasAttribute('data-wire-id');
      if (!(n % 2) && scale >= 1 && free && !under) expect(seen.ref).toBe('B');
    }
  });
});

describe('a wire let go on a symbol goes to a main pin', () => {
  const onto = (kind: string, at: (b: { minX: number; minY: number; maxX: number; maxY: number }) => Pt, from = 'S.t2', extra: Partial<DiagramFile> = {}) => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'X', kind }, { id: 'S', kind: 'fuse' }, { id: 'G', kind: 'supply-3ph' }, { id: 'P', kind: 'pv' }],
      layout: { X: { at: [0, 0] }, S: { at: [2000, 0] }, G: { at: [3000, 0] }, P: { at: [4000, 0] } },
      ...extra,
    });
    const p = at(targetBox(S().internal, 'X')!);
    return resolveDragTarget(null, p, 0.01, { from: from as WireEnd }).ref;
  };
  const middle = (b: { minX: number; minY: number; maxX: number; maxY: number }): Pt => [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];

  it('never to PE, N or a gate, anywhere on any symbol', () => {
    for (const [kind, lib] of S().internal.library) {
      if (lib.stretchable) continue;
      for (const fx of [0.1, 0.25, 0.5, 0.75, 0.9]) {
        for (const fy of [0.1, 0.25, 0.5, 0.75, 0.9]) {
          const ref = onto(kind, (b) => [b.minX + (b.maxX - b.minX) * fx + 0.03, b.minY + (b.maxY - b.minY) * fy + 0.03]);
          const pinId = ref?.split('.')[1];
          expect(lib.terminals.map((t) => t.id), kind).toContain(pinId);
          expect(lib.terminals.find((t) => t.id === pinId)?.label ?? '', kind).not.toMatch(/^(N|PE)$/);
          expect(pinId, kind).not.toBe('t_g');
        }
      }
    }
  });
  it('from a PE or N pin to its own kind', () => {
    expect(onto('motor-3ph', middle, 'G.t_pe')).toBe('X.t_pe');
    expect(onto('transformer-2w', middle, 'G.t_n')).toBe('X.t_n');
    expect(onto('relay-coil', middle, 'G.t_n')).toMatch(/^X\.t[12]$/);
    expect(onto('earth', middle, 'G.t_pe')).toBe('X.t1');
    // No place for a PE conductor.
    expect(onto('breaker', middle, 'G.t_pe')).toBeNull();
  });
  it('from a PE rail too', () => {
    const buses = [{ id: 'R', name: 'PE', layout: { at: [0, 900] as Pt, span: 100 } }];
    expect(onto('motor-3ph', middle, 'R', { buses })).toBe('X.t_pe');
  });
  it('in the middle to the side the supply comes in', () => {
    expect(onto('breaker', middle)).toBe('X.t1');
    expect(onto('breaker-3p', middle)).toBe('X.t3');
    expect(onto('dc-combiner', middle, 'P.t_dc')).toBe('X.t_s1');
  });
  it('from DC to the DC side', () => {
    expect(onto('inverter', (b) => [b.minX + 10, b.minY + 8], 'P.t_dc')).toBe('X.t_dc');
  });
  it('to a neutral pin when aimed at it', () => {
    const n = 'X.t_n';
    onto('transformer-2w', middle);
    const [x, y] = pin(n);
    expect(resolveDragTarget(null, [x + 5, y], 8, { from: 'S.t2' }).ref).toBe(n);
    // Zoomed out the same radius covers the middle of the symbol.
    expect(resolveDragTarget(null, [x - 15, y - 10], 40, { from: 'S.t2' }).ref).not.toBe(n);
  });
});
