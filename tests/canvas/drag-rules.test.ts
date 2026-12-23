/**
 * What a mouse drag does depends on what is under the pointer, not on what is
 * selected: a pin pulls a wire, the rest of a device moves it, a rail of a
 * circuit diagram gives a branch and its grip moves it.
 *
 * @vitest-environment jsdom
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { SelectTool } from '../../src/canvas/tools/SelectTool';
import type { ToolContext } from '../../src/canvas/tools/types';
import { pinUnder } from '../../src/canvas/wire-drag';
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
  it('with none free goes to the nearest, but not to one it is joined to', () => {
    S().setDiagram(three([['C.t2', 'B.t2'], ['C.t1', 'B.t1']]));
    pull('A.t2', inB);
    expect(wires()).toContain('A.t2>B.t2');
    pull('A.t2', inB);
    expect(wires()).toContain('A.t2>B.t1');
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
