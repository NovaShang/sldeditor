/**
 * Touch box select on the pan tool: hold still on empty canvas, then drag.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { MARQUEE_HOLD_MS, PanTool } from '../../src/canvas/tools/PanTool';
import type { ToolContext } from '../../src/canvas/tools/types';
import { getMarquee, getMarqueeAnchor } from '../../src/canvas/marquee-bus';

const S = () => useEditorStore.getState();

let vp = { tx: 0, ty: 0, scale: 1 };
function ctx(): ToolContext {
  return {
    viewport: {
      screenToSvg: (cx: number, cy: number) => [(cx - vp.tx) / vp.scale, (cy - vp.ty) / vp.scale],
      getViewport: () => ({ ...vp }),
      setViewport: (p: Partial<typeof vp>) => {
        vp = { ...vp, ...p };
      },
      subscribe: () => () => {},
    },
    hostEl: Object.assign(document.createElement('div'), {
      setPointerCapture() {},
      releasePointerCapture() {},
      hasPointerCapture: () => false,
    }),
  } as unknown as ToolContext;
}

const empty = document.createElement('div');

function pe(x: number, y: number, pointerType: 'touch' | 'mouse' = 'touch'): PointerEvent {
  return new PointerEvent('pointermove', {
    pointerId: 1,
    pointerType,
    button: 0,
    clientX: x,
    clientY: y,
  });
}
const withTarget = (e: PointerEvent, target: EventTarget) => {
  Object.defineProperty(e, 'target', { value: target });
  return e;
};

beforeEach(() => {
  vi.useFakeTimers();
  vp = { tx: 0, ty: 0, scale: 1 };
  S().setDiagram({
    version: '1',
    elements: [
      { id: 'Q1', kind: 'breaker' },
      { id: 'Q2', kind: 'breaker' },
      { id: 'Q3', kind: 'breaker' },
    ],
    layout: { Q1: { at: [100, 100] }, Q2: { at: [200, 100] }, Q3: { at: [800, 800] } },
    wires: [],
  });
  S().clearSelection();
});

afterEach(() => {
  PanTool.onDeactivate?.(ctx());
  vi.useRealTimers();
});

describe('PanTool touch box select', () => {
  it('hold still, then drag → selects what the box covers', () => {
    const c = ctx();
    PanTool.onPointerDown?.(withTarget(pe(0, 0), empty), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS);
    expect(getMarqueeAnchor()).toEqual([0, 0]);
    PanTool.onPointerMove?.(pe(150, 150), c);
    PanTool.onPointerMove?.(pe(300, 300), c);
    expect(getMarquee()).toEqual({ x: 0, y: 0, w: 300, h: 300 });
    expect(getMarqueeAnchor()).toBeNull();
    PanTool.onPointerUp?.(pe(300, 300), c);
    expect([...S().selection].sort()).toEqual(['Q1', 'Q2']);
    expect(getMarquee()).toBeNull();
    // The view did not pan while the box was drawn.
    expect(vp).toEqual({ tx: 0, ty: 0, scale: 1 });
  });

  it('dragging straight away still pans', () => {
    const c = ctx();
    PanTool.onPointerDown?.(withTarget(pe(0, 0), empty), c);
    PanTool.onPointerMove?.(pe(50, 20), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS * 2);
    expect(getMarqueeAnchor()).toBeNull();
    PanTool.onPointerMove?.(pe(80, 40), c);
    PanTool.onPointerUp?.(pe(80, 40), c);
    // From where the finger was when it began to pan: no jump over the slop.
    expect(vp).toEqual({ tx: 30, ty: 20, scale: 1 });
    expect(S().selection).toEqual([]);
  });

  it('a mouse never arms the box (desktop pan unchanged)', () => {
    const c = ctx();
    PanTool.onPointerDown?.(withTarget(pe(0, 0, 'mouse'), empty), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS * 2);
    expect(getMarqueeAnchor()).toBeNull();
    PanTool.onPointerMove?.(pe(100, 0, 'mouse'), c);
    PanTool.onPointerUp?.(pe(100, 0, 'mouse'), c);
    expect(vp.tx).toBe(100);
    expect(getMarquee()).toBeNull();
  });

  it('a cancel (long-press menu, second finger) drops the armed box', () => {
    const c = ctx();
    PanTool.onPointerDown?.(withTarget(pe(0, 0), empty), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS);
    expect(getMarqueeAnchor()).not.toBeNull();
    PanTool.onPointerCancel?.(pe(0, 0), c);
    expect(getMarqueeAnchor()).toBeNull();
    expect(getMarquee()).toBeNull();
  });

  it('pressing on a device does not arm the box', () => {
    const c = ctx();
    const dev = document.createElement('div');
    dev.setAttribute('data-element-id', 'Q1');
    PanTool.onPointerDown?.(withTarget(pe(100, 100), dev), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS * 2);
    expect(getMarqueeAnchor()).toBeNull();
    PanTool.onPointerUp?.(pe(100, 100), c);
  });

  it('read-only never arms the box', () => {
    S().setReadOnly(true);
    const c = ctx();
    PanTool.onPointerDown?.(withTarget(pe(0, 0), empty), c);
    vi.advanceTimersByTime(MARQUEE_HOLD_MS * 2);
    expect(getMarqueeAnchor()).toBeNull();
    PanTool.onPointerUp?.(pe(0, 0), c);
    S().setReadOnly(false);
  });
});
