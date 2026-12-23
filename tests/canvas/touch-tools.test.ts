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

const S = () => useEditorStore.getState();
const wires = () => (S().diagram.wires ?? []).map((w) => w.ends.join('>'));
const at = (id: string) => S().diagram.layout?.[id]?.at;

let scale = 1;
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
      getViewport: () => ({ tx: 0, ty: 0, scale }),
      setViewport() {},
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

for (const [name, tool] of [
  ['pan', PanTool],
  ['select', SelectTool],
] as const) {
  describe(`${name} tool, drag from a pin with a finger`, () => {
    beforeEach(() => S().setActiveTool(name));

    it('draws a wire and leaves the device alone', () => {
      drag(tool, pin('A.t1'), pin('B.t1'), dots.get('A.t1'));
      expect(wires()).toEqual(['A.t1>B.t1']);
      expect(at('A')).toEqual([100, 300]);
    });

    it('counts a press on the device right beside the pin', () => {
      const [x, y] = pin('A.t1');
      drag(tool, [x + 3, y + 5], pin('B.t1'), bodies.get('A'));
      expect(wires()).toEqual(['A.t1>B.t1']);
    });

    it('moves the device from its middle', () => {
      const y = (pin('A.t1')[1] + pin('A.t2')[1]) / 2;
      drag(tool, [100, y], [100, y + 50], bodies.get('A'));
      expect(wires()).toEqual([]);
      expect(at('A')).toEqual([100, 350]);
    });

    it('a tap on the pin selects the device', () => {
      send(tool, 'Down', pin('A.t1'), dots.get('A.t1'));
      send(tool, 'Up', pin('A.t1'), dots.get('A.t1'));
      expect(S().selection).toEqual(['A']);
      expect(wires()).toEqual([]);
    });

    it('a tap or a short slip beside a busbar draws nothing the drawing already has', () => {
      const [x, y] = pin('A.t1');
      const d = S().diagram;
      // The wire has an id of its own, as in files a host wrote.
      S().setDiagram({
        ...d,
        buses: [{ id: 'B1', layout: { at: [x, y], span: 400, axis: 'x' } }],
        wires: [{ id: 'w1', ends: ['B1', 'A.t1'] }],
      });
      const before = S().diagram;
      const press: [number, number] = [x - 5, y + 8];
      send(tool, 'Down', press, bodies.get('A'));
      send(tool, 'Up', press, bodies.get('A'));
      expect(S().selection).toEqual(['A']);
      drag(tool, press, [x - 11, y + 8], bodies.get('A'));
      expect(S().diagram).toBe(before);
    });

    it('with the mouse only the select tool does the same', () => {
      drag(tool, pin('A.t1'), pin('B.t1'), dots.get('A.t1'), 'mouse');
      expect(wires()).toEqual(tool === SelectTool ? ['A.t1>B.t1'] : []);
      expect(at('A')).toEqual([tool === SelectTool ? 100 : 200, 300]);
    });
  });
}

it('on an overview, where the pins are hidden, a press beside one is not a wire', () => {
  scale = 0.3;
  S().setActiveTool('pan');
  const [x, y] = pin('A.t1');
  drag(PanTool, [x + 3, y + 5], pin('B.t1'), bodies.get('A'));
  expect(wires()).toEqual([]);
});
