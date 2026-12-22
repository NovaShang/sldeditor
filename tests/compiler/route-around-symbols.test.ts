import { describe, expect, it } from 'vitest';
import { compile, wiresWhenMoved } from '../../src/compiler';
import { routeWire } from '../../src/compiler/auto-route';
import { findMisreadWires } from '../../src/compiler/wire-clearance';
import { checkHealth } from '../../src/health';
import { buildExportSvg } from '../../src/lib/export-image';
import type { DiagramFile, WireEnd } from '../../src/model';
import { previewNewWire } from '../../src/canvas/live-routes';
import { applyMoves } from '../../src/store/store';
import { withNewWire } from '../../src/store/connect-wire';

type Pt = [number, number];
type El = [id: string, kind: string, at: Pt, rot?: 0 | 90 | 180 | 270];

const drawing = (els: El[], wires: [WireEnd, WireEnd, Pt[]?][] = [], extra: Partial<DiagramFile> = {}): DiagramFile => ({
  version: '1',
  elements: els.map(([id, kind]) => ({ id, kind })),
  layout: Object.fromEntries(els.map(([id, , at, rot]) => [id, { at, ...(rot ? { rot } : {}) }])),
  wires: wires.map(([a, b, path], i) => ({ id: `w${i}`, ends: [a, b], ...(path ? { path } : {}) })),
  ...extra,
});
const pathOf = (d: DiagramFile, i = 0) => compile(d).wireRenders.get(`w${i}`)!.path;
const misread = (d: DiagramFile) => findMisreadWires(d.wires, compile(d));

const PAIR: El[] = [
  ['QF1', 'breaker', [0, 0]],
  ['QF2', 'breaker', [100, 160]],
];

describe('a wire that is clear keeps its plain route', () => {
  it.each([
    ['straight', [['QF1', 'breaker', [0, 0]], ['QF2', 'breaker', [0, 160]]] as El[]],
    ['one corner', PAIR],
  ])('%s', (_n, els) => {
    const d = drawing(els, [['QF1.t2', 'QF2.t1']]);
    const m = compile(d);
    expect(m.wireRenders.get('w0')!.path).toEqual(routeWire(d.wires![0], m)!.path);
  });

  it('a route drawn by hand is never touched, even through a symbol', () => {
    const path: Pt[] = [[0, -20], [0, 140], [100, 140]];
    const d = drawing(PAIR, [['QF1.t1', 'QF2.t1', path]]);
    expect(pathOf(d)).toEqual(path);
    expect(misread(d)).toMatchObject([{ elementId: 'QF1', own: true, pins: ['QF1.t2'] }]);
  });
});

describe('a wire that would read wrongly goes round', () => {
  it('leaves the top pin upwards instead of back through its breaker', () => {
    const d = drawing(PAIR, [['QF1.t1', 'QF2.t1']]);
    expect(pathOf(d)).toEqual([[0, -20], [0, -40], [100, -40], [100, 140]]);
    expect(misread(d)).toEqual([]);
  });

  it('is the same line drawn from either end', () => {
    const fwd = pathOf(drawing(PAIR, [['QF1.t1', 'QF2.t2']]));
    expect(fwd.length).toBeGreaterThan(3);
    expect(pathOf(drawing(PAIR, [['QF2.t2', 'QF1.t1']]))).toEqual([...fwd].reverse());
  });

  it('passes beside a device in the way, on the side away from its label', () => {
    const d = drawing(
      [['QF1', 'breaker', [0, 0]], ['X', 'breaker', [0, 100]], ['QF2', 'breaker', [0, 200]]],
      [['QF1.t2', 'QF2.t1']],
    );
    expect(misread(d)).toEqual([]);
    expect(pathOf(d).every(([x]) => x <= 0)).toBe(true);
  });

  it('meets a bus beside the device that hangs in between', () => {
    const d = drawing(
      [['QF1', 'breaker', [0, 100]], ['QF2', 'breaker', [0, 220]]],
      [['QF1.t1', 'B'], ['QF2.t1', 'B']],
      { buses: [{ id: 'B', layout: { at: [0, 0], span: 300 } }] },
    );
    expect(misread(d)).toEqual([]);
    const end = pathOf(d, 1).at(-1)!;
    expect(end[1]).toBe(0);
    expect(end[0]).not.toBe(0);
  });

  it('three phases between two contactors do not share a line', () => {
    const d = drawing(
      [['KM1', 'contactor-3p', [0, 0]], ['KM2', 'contactor-3p', [120, 0]]],
      [['KM1.t1', 'KM2.t1'], ['KM1.t3', 'KM2.t3'], ['KM1.t5', 'KM2.t5']],
      { meta: { diagramType: 'circuit' } },
    );
    expect(misread(d)).toEqual([]);
    const levels = [0, 1, 2].map((i) => Math.min(...pathOf(d, i).map((p) => p[1])));
    expect(new Set(levels).size).toBe(3);
  });

  it('takes the side of a symbol that has no name on it', () => {
    // The name moved to the left: the way round is now on the right.
    const d = drawing(
      [['QF1', 'breaker', [0, 0]], ['X', 'breaker', [0, 100]], ['QF2', 'breaker', [0, 200]]],
      [['QF1.t2', 'QF2.t1']],
    );
    d.elements[1] = { ...d.elements[1], name: 'Incoming', labelOffset: [-60, 0] };
    expect(misread(d)).toEqual([]);
    expect(pathOf(d).every(([x]) => x >= 0)).toBe(true);
  });

  it('a name under a clear wire moves nothing', () => {
    const d = drawing(PAIR, [['QF1.t2', 'QF2.t1']]);
    const before = pathOf(d);
    d.elements = d.elements.map((e) => ({ ...e, name: 'A very long name that reaches far across', labelOffset: [-60, 40] }));
    expect(pathOf(d)).toEqual(before);
  });

  it('exports draw the same route', () => {
    const d = drawing(PAIR, [['QF1.t1', 'QF2.t1']]);
    expect(buildExportSvg(compile(d))).toContain('points="0,-20 0,-40 100,-40 100,140"');
  });
});

describe('a line that still says what is meant stays', () => {
  it('through a device in line whose two pins are wired the wrong way round', () => {
    const d = drawing(
      [['A', 'breaker', [0, 0]], ['X', 'disconnector', [0, 100]], ['Z', 'breaker', [0, 200]]],
      [['A.t2', 'X.t2'], ['X.t1', 'Z.t1']],
    );
    expect([pathOf(d, 0), pathOf(d, 1)]).toEqual([[[0, 20], [0, 120]], [[0, 60], [0, 180]]]);
    // The check still says so.
    expect(misread(d).map((x) => x.elementId)).toEqual(['X', 'X']);
  });

  it('into a two-pin load at the end of its feeder', () => {
    const d = drawing([['QF1', 'breaker', [0, 0]], ['X1', 'socket-outlet', [0, 80]]], [['QF1.t2', 'X1.t2']]);
    expect(pathOf(d)).toHaveLength(2);
    expect(misread(d)).toEqual([]);
  });

  it('on another line that only a tour would avoid', () => {
    // Two nets on one long hand-made busbar; the way off it is a small step
    // for the wire between breakers, and none at all for these.
    const d = drawing([], [['J1', 'J2'], ['J3', 'J4']], {
      junctions: [
        { id: 'J1', layout: { at: [0, 0] } },
        { id: 'J2', layout: { at: [400, 0] } },
        { id: 'J3', layout: { at: [100, 0] } },
        { id: 'J4', layout: { at: [500, 0] } },
      ],
    });
    expect([pathOf(d, 0), pathOf(d, 1)]).toEqual([[[0, 0], [400, 0]], [[100, 0], [500, 0]]]);
  });
});

describe('the drawing check', () => {
  it('names a hand-drawn wire across a symbol, and where', () => {
    const d = drawing(
      [['QF1', 'breaker', [0, 0]], ['X', 'breaker', [0, 100]], ['QF2', 'breaker', [0, 200]]],
      [['QF1.t2', 'QF2.t1', [[0, 20], [0, 180]]]],
    );
    const hits = checkHealth(d, compile(d)).issues.filter((i) => i.code === 'wire-crosses');
    expect(hits).toMatchObject([{ severity: 'warning', targets: ['X'], wire: { id: 'w0' } }]);
  });

  it('names an automatic wire that has no clear way, and still draws it', () => {
    // A loose end left on the middle of a symbol.
    const d = drawing([['QF1', 'breaker', [0, 0]], ['X', 'fuse', [100, 100]]], [['QF1.t2', 'J']], {
      junctions: [{ id: 'J', layout: { at: [100, 100] } }],
    });
    expect(pathOf(d).at(-1)).toEqual([100, 100]);
    const hits = checkHealth(d, compile(d)).issues.filter((i) => i.code === 'wire-crosses');
    expect(hits.map((i) => i.targets)).toEqual([['X']]);
  });

  it('says nothing once the router found a way', () => {
    const d = drawing(PAIR, [['QF1.t1', 'QF2.t1']]);
    expect(checkHealth(d, compile(d)).issues.filter((i) => i.code === 'wire-crosses')).toEqual([]);
  });
});

describe('the preview is the wire that gets drawn', () => {
  it.each<[string, Parameters<typeof previewNewWire>[1], Parameters<typeof previewNewWire>[2]]>([
    ['pin to pin', { spec: { end: 'QF1.t1' }, world: [0, -20], ref: 'QF1.t1' }, { end: 'QF2.t2' }],
    ['pin to open canvas', { spec: { end: 'QF2.t1' }, world: [100, 140], ref: 'QF2.t1' }, { junctionAt: [100, 260] }],
    ['open canvas to pin', { spec: { junctionAt: [0, 100] }, world: [0, 100], ref: null }, { end: 'QF1.t1' }],
  ])('%s', (_n, from, to) => {
    const d = drawing(PAIR);
    const seen = previewNewWire(d, from, to)!;
    const { diagram, wireId } = withNewWire(d, from.spec, to);
    expect(seen.path).toEqual(compile(diagram).wireRenders.get(wireId!)!.path);
    expect(seen.path[0]).toEqual(from.world);
    expect(seen.misread).toBe(false);
  });
});

describe('wires while devices are dragged', () => {
  const d = drawing(
    [...PAIR, ['X', 'breaker', [200, 80]]],
    [['QF1.t1', 'QF2.t1'], ['QF2.t2', 'J'], ['QF1.t2', 'B'], ['X.t1', 'QF1.t1', [[200, 60], [200, -60], [0, -60], [0, -20]]]],
    {
      buses: [{ id: 'B', layout: { at: [0, 300], span: 200 } }],
      junctions: [{ id: 'J', layout: { at: [300, 200] } }],
      meta: { wireHops: true },
    },
  );
  it.each<[string, [string, Pt][]]>([
    ['one device onto a wire', [['X', [-200, 0]]]],
    ['a device, a bus and a joint together', [['QF2', [50, 30]], ['B', [50, 30]], ['J', [50, 30]]]],
    ['both ends of a hand-drawn wire', [['X', [40, 40]], ['QF1', [40, 40]]]],
  ])('%s: what the drop will draw', (_n, moves) => {
    const deltas = new Map(moves);
    const before = compile(d);
    const after = applyMoves(d, before, deltas);
    expect(wiresWhenMoved(after, before, deltas)).toEqual(compile(after).wireRenders);
  });
  it('leaves it to the whole pipeline when auto-layout has a say', () => {
    const loose = { ...d, layout: { ...d.layout } };
    delete loose.layout.X;
    expect(wiresWhenMoved(loose, compile(loose), new Map([['QF1', [10, 0]]]))).toBeNull();
  });
});
