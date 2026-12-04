/**
 * A finger gets a wider pin snap than a mouse (screen px, so it holds at any
 * zoom); the mouse radii are unchanged.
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

import {
  COARSE_SCREEN_PIN_TOL,
  resolveDragTarget,
  SCREEN_PIN_TOL,
  SCREEN_TAP_TOL,
  screenTolerances,
  worldTolAt,
} from '../../src/canvas/wire-drag';
import { useEditorStore } from '../../src/store';

function setCoarse(coarse: boolean) {
  vi.stubGlobal('window', {
    matchMedia: (q: string) => ({ matches: coarse && q.includes('coarse') }),
  });
}

/** A viewport at `scale` (screen px per world unit). */
const at = (scale: number) => ({
  viewport: { screenToSvg: (x: number, y: number) => [x / scale, y / scale] as [number, number] },
});

beforeEach(() => {
  // breaker-3p at (100,100): pin 2 at (80,120).
  useEditorStore.getState().setDiagram({
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [{ id: 'Q1', kind: 'breaker-3p' }],
    layout: { Q1: { at: [100, 100] } },
    wires: [],
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('pin snap radius by pointer', () => {
  it('mouse keeps the desktop radii', () => {
    setCoarse(false);
    expect(screenTolerances()).toEqual({ tap: SCREEN_TAP_TOL, pin: SCREEN_PIN_TOL });
  });

  it('a finger ~19 screen px off a pin at a zoomed-out fit lands on the pin', () => {
    // Scale 0.5: ~37 world units left of pin 2 (the outer pin) ≈ 19 screen px,
    // inside the finger radius, outside the mouse one.
    const scale = 0.5;
    const cursor: [number, number] = [80 - 36, 120 + 10];
    setCoarse(true);
    const finger = resolveDragTarget(null, cursor, worldTolAt(at(scale), 0, 0));
    expect(finger.spec).toEqual({ end: 'Q1.t2' });
    expect(Math.hypot(36, 10) * scale).toBeLessThan(COARSE_SCREEN_PIN_TOL);
    expect(Math.hypot(36, 10) * scale).toBeGreaterThan(SCREEN_PIN_TOL);

    // The same miss with a mouse is too far: a free junction, as before.
    setCoarse(false);
    const mouse = resolveDragTarget(null, cursor, worldTolAt(at(scale), 0, 0));
    expect(mouse.create).toBe(true);
  });
});
