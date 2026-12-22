/**
 * How a wire leaves its own devices, for every pin of every symbol: never
 * back into the symbol, and sideways only where no stroke of it is in the
 * way. The judge here is written on its own, not borrowed from the router.
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { LIBRARY } from '../../src/compiler/library-index';
import { buildScene, findMisreadWires, pinExit, type Rect } from '../../src/compiler/wire-clearance';
import type { DiagramFile, WireEnd } from '../../src/model';
import { allTerminals } from '../../src/model/library';

type Pt = [number, number];
const WAY = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

function inside(a: Pt, b: Pt, r: Rect): number {
  const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
  let n = 0;
  for (let k = 0; k <= len; k++) {
    const [x, y] = [a[0] + ((b[0] - a[0]) * k) / len, a[1] + ((b[1] - a[1]) * k) / len];
    if (x > r.x1 && x < r.x2 && y > r.y1 && y < r.y2) n++;
  }
  return n;
}

/** What is wrong with wire `w`, or null. */
function fault(d: DiagramFile): string | null {
  const m = compile(d);
  const scene = buildScene(m);
  const path = m.wireRenders.get('w')!.path as Pt[];
  for (const end of d.wires![0].ends) {
    const pin = m.terminals.get(end as `${string}.${string}`);
    if (!pin) continue;
    const mine = Math.hypot(path[0][0] - pin.world[0], path[0][1] - pin.world[1]) < 1 ? path : [...path].reverse();
    const [ex, ey] = WAY[pinExit(scene, end)!];
    const out = Math.sign(mine[1][0] - mine[0][0]) * ex + Math.sign(mine[1][1] - mine[0][1]) * ey;
    if (out < 0) return `${end} backwards ${JSON.stringify(path)}`;
    const body = scene.bodyOf.get(pin.elementId)!.rect;
    for (let i = 1; i + 1 < mine.length; i++) {
      if (inside(mine[i], mine[i + 1], body) > 2) return `${end} through its symbol ${JSON.stringify(path)}`;
    }
  }
  const left = findMisreadWires(d.wires, m);
  return left.length ? `reported ${left[0].elementId} ${JSON.stringify(path)}` : null;
}

const apart = (a: Rect, b: Rect) => a.x1 - 3 >= b.x2 || a.x2 + 3 <= b.x1 || a.y1 - 3 >= b.y2 || a.y2 + 3 <= b.y1;

describe.each(['sld', 'circuit'] as const)('%s', (diagramType) => {
  it.each([[0, false], [90, true], [180, false], [270, true]] as const)('turned %i, mirrored %s', (rot, mirror) => {
    const faults: string[] = [];
    const doc = (rest: Partial<DiagramFile>): DiagramFile => ({
      version: '1', elements: [], meta: { diagramType, wireRouting: 'around' }, ...rest,
    });
    const check = (what: string, d: DiagramFile) => {
      const f = fault(d);
      if (f) faults.push(`${what}: ${f}`);
    };
    for (const lib of LIBRARY.values()) {
      const A = { id: 'A', kind: lib.id };
      const place = { at: [0, 0] as Pt, rot, mirror };
      const alone = compile(doc({ elements: [A], layout: { A: place } }));
      const body = buildScene(alone).bodyOf.get('A')!.rect;
      for (const t of allTerminals(lib)) {
        const pin: WireEnd = `A.${t.id}`;
        const [px, py] = alone.terminals.get(pin as `${string}.${string}`)!.world;
        // Every 10 units close by; the whole neighbourhood over all symbols.
        for (let i = -4; i <= 4; i++) {
          for (let k = -4; k <= 4; k++) {
            const at: Pt = [px + i * 10, py + k * 10];
            const spot = { x1: at[0], y1: at[1], x2: at[0], y2: at[1] };
            if ((i || k) && apart(spot, body)) {
              check(`${pin} to ${i * 10},${k * 10}`, doc({
                elements: [A], layout: { A: place }, junctions: [{ id: 'J', layout: { at } }],
                wires: [{ id: 'w', ends: [pin, 'J'] }],
              }));
            }
            // A breaker's top pin, 80 to the side and at every level.
            if (i !== 4) continue;
            const b: Pt = [px + 80, py + k * 10 + 20];
            if (!apart({ x1: b[0] - 7, y1: b[1] - 22, x2: b[0] + 8, y2: b[1] + 24 }, body)) continue;
            check(`${pin} to a breaker ${k * 10}`, doc({
              elements: [A, { id: 'B', kind: 'breaker' }], layout: { A: place, B: { at: b } },
              wires: [{ id: 'w', ends: [pin, 'B.t1'] }],
            }));
          }
        }
      }
    }
    expect(faults).toEqual([]);
  }, 60_000);
});

it('a transformer neutral leaves its winding before it turns to the bus', () => {
  const m = compile({
    version: '1',
    meta: { wireRouting: 'around' },
    elements: [{ id: 'T', kind: 'transformer-2w' }],
    layout: { T: { at: [0, 0] } },
    buses: [{ id: 'B', layout: { at: [0, -150], span: 200 } }],
    wires: [{ id: 'w', ends: ['T.t_n', 'B'] }],
  });
  const [a, b, c] = m.wireRenders.get('w')!.path;
  expect(b[1]).toBe(a[1]);
  expect(b[0] - a[0]).toBeGreaterThanOrEqual(10);
  expect(c[0]).toBe(b[0]);
});

it('a wire that would brush past a symbol keeps a visible distance', () => {
  const m = compile({
    version: '1',
    meta: { wireRouting: 'around' },
    elements: [{ id: 'KM1', kind: 'contactor' }, { id: 'M1', kind: 'motor-3ph' }],
    layout: { KM1: { at: [30, 0] }, M1: { at: [0, 130] } },
    buses: [{ id: 'B', layout: { at: [100, -120], span: 400 } }],
    wires: [{ id: 'w', ends: ['M1.t_w', 'B'] }],
  });
  const path = m.wireRenders.get('w')!.path;
  expect(path.at(-1)![0]).toBeLessThanOrEqual(10);
});
