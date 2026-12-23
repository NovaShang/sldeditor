/**
 * Drawing with a finger: wire after wire, symbol after symbol, and a drag from
 * a pin that never moves the device.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../../src/store';
import { PanTool } from '../../src/canvas/tools/PanTool';
import { PlaceTool } from '../../src/canvas/tools/PlaceTool';
import { SelectTool } from '../../src/canvas/tools/SelectTool';
import { WireTool } from '../../src/canvas/tools/WireTool';
import type { Tool, ToolContext } from '../../src/canvas/tools/types';
import { finishDrawingOnPhone } from '../../src/canvas/touch';
import { tapTarget, touchGrab } from '../../src/canvas/touch-grab';
import { touchRunner } from '../../src/canvas/touch-runner';

const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => w.ends.join('>'));
const at = (id: string) => S().diagram.layout?.[id]?.at;

let scale = 1;
let view = { tx: 0, ty: 0, scale: 1 };
let host: HTMLDivElement;
let ctx: ToolContext;
let dots: Map<string, Element>;
let bodies: Map<string, Element>;

function send(
  tool: Tool,
  type: 'Down' | 'Move' | 'Up' | 'Cancel',
  p: readonly [number, number],
  target: Element = host,
  pointerType: 'touch' | 'mouse' = 'touch',
): void {
  const e = new PointerEvent('pointermove', {
    pointerId: 1,
    pointerType,
    button: 0,
    clientX: p[0] * scale,
    clientY: p[1] * scale,
  });
  Object.defineProperty(e, 'target', { value: target });
  tool[`onPointer${type}`]?.(e, ctx);
}

function drag(
  tool: Tool,
  from: readonly [number, number],
  to: readonly [number, number],
  target?: Element,
  pointerType?: 'touch' | 'mouse',
): void {
  send(tool, 'Down', from, target, pointerType);
  send(tool, 'Move', [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], host, pointerType);
  send(tool, 'Move', to, host, pointerType);
  send(tool, 'Up', to, host, pointerType);
}

const pin = (ref: string) => S().internal.terminals.get(ref as `${string}.${string}`)!.world;

beforeEach(() => {
  scale = 1;
  view = { tx: 0, ty: 0, scale: 1 };
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 844);
  window.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  // Nothing under the finger: ends resolve by geometry, as for a near miss.
  document.elementFromPoint = () => null;
  host = document.createElement('div');
  Object.assign(host, {
    setPointerCapture() {},
    releasePointerCapture() {},
    hasPointerCapture: () => false,
  });
  ctx = {
    viewport: {
      screenToSvg: (x: number, y: number) => [x / scale, y / scale],
      getViewport: () => ({ ...view, scale }),
      setViewport: (v: Partial<typeof view>) => {
        view = { ...view, ...v };
      },
      subscribe: () => () => {},
    },
    hostEl: host,
  } as unknown as ToolContext;
  S().setDiagram({
    version: '1',
    elements: [
      { id: 'A', kind: 'breaker' },
      { id: 'B', kind: 'breaker' },
      { id: 'C', kind: 'breaker' },
    ],
    layout: { A: { at: [100, 300] }, B: { at: [200, 300] }, C: { at: [300, 300] } },
    wires: [],
  });
  S().clearSelection();
  dots = new Map();
  bodies = new Map();
  for (const t of S().internal.terminals.values()) {
    const dot = document.createElement('i');
    dot.setAttribute('data-element-id', t.elementId);
    dot.setAttribute('data-terminal-id', t.ref);
    host.append(dot);
    dots.set(t.ref, dot);
  }
  for (const id of ['A', 'B', 'C']) {
    const body = document.createElement('b');
    body.setAttribute('data-element-id', id);
    const [x, y] = [(pin(`${id}.t1`)[0] + pin(`${id}.t2`)[0]) / 2, (pin(`${id}.t1`)[1] + pin(`${id}.t2`)[1]) / 2];
    body.getBoundingClientRect = () =>
      ({ left: (x - 10) * scale, top: (y - 20) * scale, width: 20 * scale, height: 40 * scale }) as DOMRect;
    host.append(body);
    bodies.set(id, body);
  }
});

afterEach(() => {
  for (const t of [PanTool, PlaceTool, SelectTool, WireTool]) t.onDeactivate?.(ctx);
  vi.unstubAllGlobals();
});

describe('wire tool on a phone', () => {
  it('stays in hand for the next wire', () => {
    S().setActiveTool('wire');
    drag(WireTool, pin('A.t1'), pin('B.t1'));
    expect(S().activeTool).toBe('wire');
    drag(WireTool, pin('B.t1'), pin('C.t1'));
    expect(wires()).toEqual(['A.t1>B.t1', 'B.t1>C.t1']);
  });

  it('draws nothing when a second finger takes over', () => {
    S().setActiveTool('wire');
    const before = S().diagram;
    send(WireTool, 'Down', pin('A.t1'));
    // The synthetic cancel carries no position.
    send(WireTool, 'Cancel', [0, 0]);
    expect(S().diagram).toBe(before);
    expect(S().wireDragFrom).toBeNull();
  });
});

describe('place tool on touch', () => {
  beforeEach(() => S().setActiveTool('place', { placeKind: 'fuse' }));

  it('places one after another, on release, and stays armed', () => {
    send(PlaceTool, 'Down', [100, 500]);
    expect(S().diagram.elements).toHaveLength(3);
    send(PlaceTool, 'Up', [100, 500]);
    drag(PlaceTool, [150, 500], [200, 520]);
    expect(S().diagram.elements).toHaveLength(5);
    expect(S()).toMatchObject({ activeTool: 'place', placeKind: 'fuse', cursorSvg: null });
  });

  it('a pinch leaves no symbol behind', () => {
    send(PlaceTool, 'Down', [100, 500]);
    send(PlaceTool, 'Cancel', [0, 0]);
    send(PlaceTool, 'Up', [100, 500]);
    expect(S().diagram.elements).toHaveLength(3);
  });

  it('a mouse still places on press', () => {
    send(PlaceTool, 'Down', [100, 500], host, 'mouse');
    expect(S().diagram.elements).toHaveLength(4);
  });

  it('Done goes to Pan with nothing selected, so no sheet covers the drawing', () => {
    send(PlaceTool, 'Down', [100, 500]);
    send(PlaceTool, 'Up', [100, 500]);
    expect(S().selection).toHaveLength(1);
    finishDrawingOnPhone();
    expect(S()).toMatchObject({ activeTool: 'pan', selection: [] });
  });
});

/** A finger, as `useTools` sends it: whoever the thing under it calls for. */
function finger(
  name: 'pan' | 'select',
  from: readonly [number, number],
  to: readonly [number, number],
  target: Element = host,
): void {
  const client = [from[0] * scale, from[1] * scale] as const;
  drag(touchRunner(name, target, client, ctx.viewport)!, from, to, target);
}
const middle = (id: string): [number, number] => {
  const [a, b] = [pin(`${id}.t1`), pin(`${id}.t2`)];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
};

for (const name of ['pan', 'select'] as const) {
  describe(`a finger with the ${name} tool`, () => {
    beforeEach(() => S().setActiveTool(name));

    it('pans from a device that is not selected, its pins too', () => {
      const before = S().diagram;
      const [x, y] = middle('A');
      finger(name, [x, y], [x, y + 50], bodies.get('A'));
      finger(name, pin('A.t1'), pin('B.t1'), dots.get('A.t1'));
      expect(S().diagram).toBe(before);
      expect(S().selection).toEqual([]);
      expect(view).toMatchObject({ scale: 1 });
      expect(view.tx).toBeGreaterThan(0);
    });

    it('moves the selected device', () => {
      S().setSelection(['A']);
      const [x, y] = middle('A');
      finger(name, [x, y], [x, y + 50], bodies.get('A'));
      expect(at('A')).toEqual([100, 350]);
      expect(wires()).toEqual([]);
      expect(view).toEqual({ tx: 0, ty: 0, scale: 1 });
    });

    it('pans from another device while one is selected', () => {
      S().setSelection(['A']);
      const before = S().diagram;
      const [x, y] = middle('B');
      finger(name, [x, y], [x, y + 50], bodies.get('B'));
      expect(S().diagram).toBe(before);
      expect(S().selection).toEqual(['A']);
    });

    it('pulls a wire from a pin of the selected device, or right beside it', () => {
      S().setSelection(['A']);
      const [x, y] = pin('A.t1');
      finger(name, [x, y], pin('B.t1'), dots.get('A.t1'));
      expect(wires()).toEqual(['A.t1>B.t1']);
      S().undo();
      S().setSelection(['A']);
      finger(name, [x + 3, y - 5], pin('B.t1'), bodies.get('A'));
      expect(wires()).toEqual(['A.t1>B.t1']);
      expect(at('A')).toEqual([100, 300]);
    });

    it('a second finger takes a move back', () => {
      S().setSelection(['A']);
      const before = S().diagram;
      const [x, y] = middle('A');
      const tool = touchRunner(name, bodies.get('A')!, [x, y], ctx.viewport)!;
      send(tool, 'Down', [x, y], bodies.get('A'));
      send(tool, 'Move', [x + 40, y + 30]);
      send(tool, 'Cancel', [0, 0]);
      expect(S().diagram).toBe(before);
      expect(S().selection).toEqual(['A']);
      expect(S().past).toHaveLength(0);
    });

    it('a tap selects, on the device, its pin or just beside it', () => {
      const tap = (p: readonly [number, number], target: Element = host) => {
        S().clearSelection();
        const tool = touchRunner(name, target, p, ctx.viewport)!;
        send(tool, 'Down', p, target);
        send(tool, 'Up', p, target);
        return S().selection;
      };
      expect(tap(middle('A'), bodies.get('A'))).toEqual(['A']);
      expect(tap(pin('A.t1'), dots.get('A.t1'))).toEqual(['A']);
      const [x, y] = pin('B.t1');
      expect(tapTarget(host, [x, y - 10], ctx.viewport)).toEqual({ id: 'B' });
      expect(tapTarget(host, [x, y - 60], ctx.viewport)).toBeNull();
    });
  });
}

describe('with the mouse nothing changes', () => {
  it('select pulls a wire from any pin and moves any device, pan pulls none', () => {
    S().setActiveTool('select');
    drag(SelectTool, pin('A.t1'), pin('B.t1'), dots.get('A.t1'), 'mouse');
    expect(wires()).toEqual(['A.t1>B.t1']);
    const [x, y] = middle('C');
    drag(SelectTool, [x, y], [x, y + 50], bodies.get('C'), 'mouse');
    expect(at('C')).toEqual([300, 350]);
  });

  it('pan moves the device under it', () => {
    S().setActiveTool('pan');
    drag(PanTool, pin('A.t1'), pin('B.t1'), dots.get('A.t1'), 'mouse');
    expect(wires()).toEqual([]);
    expect(at('A')).toEqual([200, 300]);
  });
});

describe('what a finger has hold of', () => {
  const grab = (p: readonly [number, number], target: Element = host) =>
    touchGrab(target, [p[0] * scale, p[1] * scale], ctx.viewport);

  it('a small symbol can be grabbed as wide as a fingertip', () => {
    scale = 0.3;
    S().setSelection(['A']);
    const [x, y] = middle('A');
    expect(grab([x + 18 / scale, y])).toEqual({ id: 'A' });
    expect(grab([x + 40 / scale, y])).toBeNull();
  });

  it('a small symbol still moves from its middle and wires from beyond its ends', () => {
    scale = 0.5;
    S().setSelection(['A']);
    const [x, y] = middle('A');
    const p = pin('A.t1');
    expect(grab([x, y], bodies.get('A'))).toEqual({ id: 'A' });
    expect(grab([p[0], p[1] + (p[1] < y ? -8 : 8) / scale])).toEqual({ pin: 'A.t1' });
  });

  it('nothing while nothing is selected, and never a neighbour', () => {
    expect(grab(middle('A'), bodies.get('A'))).toBeNull();
    S().setSelection(['A']);
    expect(grab(middle('A'), bodies.get('B'))).toBeNull();
  });
});

it('on an overview, where the pins are hidden, a press beside one is not a wire', () => {
  scale = 0.3;
  S().setActiveTool('pan');
  const [x, y] = pin('A.t1');
  finger('pan', [x + 3, y + 5], pin('B.t1'), bodies.get('A'));
  expect(wires()).toEqual([]);
});

describe('a rail of a circuit diagram', () => {
  const rail = () => S().diagram.buses![0].layout!.at;
  beforeEach(() => {
    S().setDiagram({
      version: '1',
      meta: { diagramType: 'circuit' },
      elements: [],
      buses: [{ id: 'L', name: 'L1', layout: { at: [0, 0], span: 400 } }],
      wires: [],
    } as never);
  });
  const bar = () => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('data-element-id', 'L');
    return g;
  };
  it.each([0, 90])('selected, it moves with the finger, %i beside its middle', (x) => {
    S().setSelection(['L']);
    drag(SelectTool, [x, 0], [x, 60], bar());
    expect(rail()).toEqual([0, 60]);
    expect(S().diagram.wires ?? []).toEqual([]);
  });
  it('gives a branch to the mouse', () => {
    S().setSelection(['L']);
    drag(SelectTool, [90, 0], [90, 60], bar(), 'mouse');
    expect(rail()).toEqual([0, 0]);
  });
});
