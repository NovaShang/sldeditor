// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AnnotationHandles } from '../../src/canvas/AnnotationHandles';
import { JunctionPreview } from '../../src/canvas/JunctionPreview';
import { TOOLS } from '../../src/canvas/tools';
import type { ToolContext } from '../../src/canvas/tools/types';
import { exitDrawingState } from '../../src/canvas/useKeyboardShortcuts';
import { useEditorStore } from '../../src/store';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const S = () => useEditorStore.getState();
const host = document.createElement('div');
const ctx = { viewport: { screenToSvg: (x: number, y: number) => [x, y], getViewport: () => ({ scale: 1 }) }, hostEl: host } as unknown as ToolContext;
const ev = (x: number, y: number) =>
  ({ button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, target: host, preventDefault() {}, stopPropagation() {} }) as unknown as PointerEvent;
const drag = (tool: keyof typeof TOOLS, a: [number, number], b: [number, number]) => {
  TOOLS[tool].onPointerDown!(ev(...a), ctx);
  TOOLS[tool].onPointerMove?.(ev(...b), ctx);
  TOOLS[tool].onPointerUp?.(ev(...b), ctx);
};

beforeEach(() => {
  document.elementFromPoint ??= () => null;
  S().setDiagram({ version: '1', elements: [] });
});

describe('every drawing tool stays until one Esc', () => {
  for (const tool of ['rect', 'ellipse', 'enclosure', 'line', 'table'] as const) {
    it(tool, () => {
      S().setActiveTool(tool);
      drag(tool, [0, 0], [100, 80]);
      drag(tool, [200, 0], [300, 80]);
      expect(S().diagram.annotations).toHaveLength(2);
      expect(S().activeTool).toBe(tool);
      exitDrawingState();
      expect(S().activeTool).toBe('select');
      // What was drawn last is still selected.
      expect(S().selectedAnnotations).toHaveLength(1);
    });
  }

  it('placing: one Esc, not two', () => {
    S().setActiveTool('place', { placeKind: 'breaker' });
    exitDrawingState();
    expect(S().activeTool).toBe('select');
  });
});

it('a rectangle is solid and an enclosure dashed, so the two tell apart', () => {
  S().setActiveTool('rect');
  drag('rect', [0, 0], [100, 80]);
  S().setActiveTool('enclosure');
  drag('enclosure', [0, 0], [100, 80]);
  const [rect, frame] = S().diagram.annotations!;
  expect(rect).toMatchObject({ type: 'rect', stroke: 'solid' });
  expect(frame).toMatchObject({ type: 'enclosure' });
  expect(frame).not.toHaveProperty('stroke');
});

describe('on screen', () => {
  let root: Root;
  let box: HTMLDivElement;
  const show = async (ui: React.ReactNode) => {
    box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    await act(async () => root.render(<svg>{ui}</svg>));
  };
  afterEach(async () => {
    await act(async () => root.unmount());
    box.remove();
  });

  it('the grips of the last shape wait for the pointer tool', async () => {
    S().setActiveTool('rect');
    drag('rect', [0, 0], [100, 80]);
    await show(<AnnotationHandles />);
    expect(box.querySelector('.ole-annotation-handle')).toBeNull();
    await act(async () => exitDrawingState());
    expect(box.querySelector('.ole-annotation-handle')).not.toBeNull();
  });

  it('the junction tool shows where the junction will go', async () => {
    S().setActiveTool('junction');
    await show(<JunctionPreview />);
    await act(async () => TOOLS.junction.onPointerMove!(ev(103, 98), ctx));
    const ring = box.querySelector('circle')!;
    expect([ring.getAttribute('cx'), ring.getAttribute('cy')]).toEqual(['100', '100']);
    await act(async () => TOOLS.junction.onPointerLeave!(ev(0, 0), ctx));
    expect(box.querySelector('circle')).toBeNull();
  });
});

describe('junction tool', () => {
  const click = (x: number, y: number) => TOOLS.junction.onPointerDown!(ev(x, y), ctx);

  it('two clicks on one spot make one junction, and select it', () => {
    click(100, 100);
    click(101, 99);
    expect(S().diagram.junctions).toHaveLength(1);
    expect(S().selection).toEqual([S().diagram.junctions![0].id]);
  });

  it('on a wire it joins the wire, in one undo step', () => {
    S().setDiagram({
      version: '1',
      elements: [],
      junctions: [{ id: 'J1', layout: { at: [0, 0] } }, { id: 'J2', layout: { at: [200, 0] } }],
      wires: [{ id: 'w1', ends: ['J1', 'J2'], label: 'L1' }],
    });
    click(100, 3);
    expect(S().diagram.junctions).toHaveLength(3);
    const id = S().selection[0];
    expect(S().diagram.wires!.filter((w) => w.ends.includes(id))).toHaveLength(2);
    S().undo();
    expect(S().diagram.wires).toHaveLength(1);
  });
});
