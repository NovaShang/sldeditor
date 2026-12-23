/**
 * What a drag snaps to, and that the preview is the release.
 *
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getGuides } from '../../src/canvas/align-guides';
import { SelectTool } from '../../src/canvas/tools/SelectTool';
import type { ToolContext } from '../../src/canvas/tools/types';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

let shift = false;
vi.mock('../../src/canvas/gesture', async (load) => ({
  ...(await load<typeof import('../../src/canvas/gesture')>()),
  isShiftHeld: () => shift,
}));

type Pt = [number, number];
const S = () => useEditorStore.getState();
const at = (id: string) => S().diagram.layout![id].at;
let host: HTMLDivElement;
let ctx: ToolContext;

function send(type: 'Down' | 'Move' | 'Up', p: Pt, target: Element = host): void {
  const e = new PointerEvent('x', { pointerId: 1, pointerType: 'mouse', clientX: p[0], clientY: p[1] });
  Object.defineProperty(e, 'target', { value: target });
  SelectTool[`onPointer${type}`]?.(e, ctx);
}
const body = (id: string) => {
  const el = document.createElement('i');
  el.setAttribute('data-element-id', id);
  host.append(el);
  return el;
};
/** Press on `id` and pull it by `by`; not released. */
function pull(id: string, by: Pt): Pt {
  const [x, y] = at(id);
  const to: Pt = [x + by[0], y + by[1]];
  send('Down', [x, y], body(id));
  send('Move', [x + by[0] / 2, y + by[1] / 2]);
  send('Move', to);
  return to;
}

beforeEach(() => {
  shift = false;
  document.elementFromPoint = () => null;
  // Snapping is on while the canvas shows its grid.
  document.body.innerHTML = '<div class="ole-canvas-root"></div>';
  host = document.createElement('div');
  Object.assign(host, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false });
  ctx = {
    viewport: { screenToSvg: (x: number, y: number) => [x, y], getViewport: () => ({ tx: 0, ty: 0, scale: 1 }) },
    hostEl: host,
  } as unknown as ToolContext;
});

describe('guides while dragging', () => {
  it('brings a pin in line with the other end of its wire, off the grid if need be', () => {
    S().setDiagram({
      version: '1',
      elements: [{ id: 'A', kind: 'breaker' }, { id: 'B', kind: 'load' }],
      layout: { A: { at: [103, 0] }, B: { at: [200, 200] } },
      wires: [{ id: 'w', ends: ['A.t2', 'B.t_top'] }],
    } as DiagramFile);
    const to = pull('B', [-95, 0]);
    expect(getGuides().some((g) => g.kind === 'line')).toBe(true);
    send('Up', to);
    expect(at('B')).toEqual([103, 200]);
    expect(getGuides()).toEqual([]);
    expect(S().past).toHaveLength(1);
  });

  it('offers the spacing the neighbours have', () => {
    S().setDiagram({
      version: '1',
      elements: ['A', 'B', 'C'].map((id) => ({ id, kind: 'load' })),
      layout: { A: { at: [0, 0] }, B: { at: [130, 0] }, C: { at: [400, 0] } },
    } as DiagramFile);
    const to = pull('C', [-136, 0]);
    expect(getGuides().some((g) => g.kind === 'gaps')).toBe(true);
    send('Up', to);
    expect(at('C')).toEqual([260, 0]);
  });

  it('keeps to the grid with nothing near', () => {
    S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'load' }], layout: { A: { at: [0, 0] } } } as DiagramFile);
    const to = pull('A', [47, 33]);
    expect(getGuides()).toEqual([]);
    send('Up', to);
    expect(at('A')).toEqual([50, 30]);
  });

  it('goes one way only with Shift held, and follows the key', () => {
    S().setDiagram({ version: '1', elements: [{ id: 'A', kind: 'load' }], layout: { A: { at: [0, 0] } } } as DiagramFile);
    shift = true;
    const to = pull('A', [80, 33]);
    send('Up', to);
    expect(at('A')).toEqual([80, 0]);
    send('Down', [80, 0], body('A'));
    send('Move', [100, 60]);
    shift = false;
    send('Move', [100, 60]);
    send('Up', [100, 60]);
    expect(at('A')).toEqual([100, 60]);
  });
});
