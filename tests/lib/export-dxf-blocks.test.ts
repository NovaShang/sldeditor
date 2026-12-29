/**
 * DXF with symbols as blocks: one BLOCK per kind, one INSERT per device, name
 * and ratings as attributes, and the same drawing as the loose lines give.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { compile, LIBRARY } from '../../src/compiler';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import type { DiagramFile } from '../../src/model';

type Entity = { type: string; codes: [number, string][] };
function section(dxf: string, name: string): Entity[] {
  const lines = dxf.split('\n');
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i]), lines[i + 1]]);
  const from = pairs.findIndex(([c, v], i) => c === 2 && v === name && pairs[i - 1][1] === 'SECTION');
  const out: Entity[] = [];
  for (const [c, v] of pairs.slice(from + 1)) {
    if (c === 0 && v === 'ENDSEC') break;
    if (c === 0) out.push({ type: v, codes: [] });
    else out.at(-1)?.codes.push([c, v]);
  }
  return out;
}
const get = (e: Entity, code: number) => e.codes.find(([c]) => c === code)?.[1];
const num = (e: Entity, code: number) => Number(get(e, code) ?? 0);

/** Every point of the symbols where it lands in the drawing, sorted. */
function points(dxf: string): string[] {
  const blocks = new Map<string, [number, number][]>();
  let current: [number, number][] = [];
  const own = (e: Entity): [number, number][] => {
    if (e.type === 'LINE') return [[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]];
    // A dot is two half circles: which way it is cut does not matter.
    if (get(e, 42) !== undefined) return [];
    if (e.type === 'SOLID') return [10, 11, 12].map((c) => [num(e, c), num(e, c + 10)]);
    if (e.type === 'VERTEX' || e.type === 'CIRCLE') return [[num(e, 10), num(e, 20)]];
    return [];
  };
  for (const e of section(dxf, 'BLOCKS')) {
    if (e.type === 'BLOCK') blocks.set(get(e, 2)!, (current = []));
    else current.push(...own(e));
  }
  const out: [number, number][] = [];
  for (const e of section(dxf, 'ENTITIES')) {
    if (e.type !== 'INSERT') {
      out.push(...own(e));
      continue;
    }
    const a = (num(e, 50) * Math.PI) / 180;
    for (const [x, y] of blocks.get(get(e, 2)!)!) {
      const [sx, sy] = [x * num(e, 41), y * num(e, 42)];
      out.push([num(e, 10) + sx * Math.cos(a) - sy * Math.sin(a), num(e, 20) + sx * Math.sin(a) + sy * Math.cos(a)]);
    }
  }
  return out.map((p) => p.map((v) => (Math.round(v * 1000) / 1000 + 0).toFixed(2)).join(' ')).sort();
}

const board: DiagramFile = {
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker', name: 'Main\nincomer', params: { In: 630 }, color: 'red' },
    { id: 'QF2', kind: 'breaker', labelHidden: true },
    { id: 'M1', kind: 'async-motor' },
    { id: 'M2', kind: 'async-motor' },
  ],
  layout: {
    QF1: { at: [0, 0] }, QF2: { at: [200, 0], rot: 90, mirror: true, scale: 2 }, M1: { at: [400, 0] }, M2: { at: [600, 0], mirror: true },
  },
};
const blocksOf = (d: DiagramFile, over = {}) => buildExportDxf(compile(d), { ...over, blocks: true });

describe('DXF blocks', () => {
  it('draws every symbol in every pose where the loose lines are', () => {
    const d: DiagramFile = { version: '1', elements: [], layout: {} };
    [...LIBRARY.keys()].forEach((kind, i) =>
      ([0, 90, 180, 270] as const).forEach((rot, j) =>
        [false, true].forEach((mirror, k) => {
          const id = `E${i}_${j}_${k}`;
          d.elements.push({ id, kind });
          d.layout![id] = { at: [(j * 2 + k) * 300, i * 300], rot, mirror, scale: k ? 1.5 : 1 };
        }),
      ),
    );
    const m = compile(d);
    const loose = points(buildExportDxf(m));
    const blocks = points(buildExportDxf(m, { blocks: true }));
    expect(blocks.length).toBe(loose.length);
    const sum = (list: string[], i: number) => list.reduce((s, p) => s + Number(p.split(' ')[i]), 0);
    expect(sum(blocks, 0) / loose.length).toBeCloseTo(sum(loose, 0) / loose.length, 2);
    const near = new Set(loose.flatMap((p) => {
      const [x, y] = p.split(' ').map(Number);
      return [-0.01, 0, 0.01].flatMap((a) => [-0.01, 0, 0.01].map((b) => `${(x + a + 0).toFixed(2)} ${(y + b + 0).toFixed(2)}`.replace(/-0\.00/g, '0.00')));
    }));
    expect(blocks.filter((p) => !near.has(p.replace(/-0\.00/g, '0.00')))).toEqual([]);
  });

  it('has one block per kind, and one more where text must not be mirrored', () => {
    const names = section(blocksOf(board), 'BLOCKS').filter((e) => e.type === 'BLOCK').map((e) => get(e, 2));
    expect(names).toEqual(['BREAKER', 'ASYNC_MOTOR', 'ASYNC_MOTOR_M']);
    const m2 = section(blocksOf(board), 'ENTITIES').filter((e) => e.type === 'INSERT').at(-1)!;
    expect(num(m2, 41)).toBe(1);
  });

  it('carries name and ratings as attributes, those not on the label invisible', () => {
    const list = section(blocksOf(board), 'ENTITIES');
    const of = (n: number) => {
      const at = list.flatMap((e, i) => (e.type === 'INSERT' ? [i] : []))[n];
      const end = list.findIndex((e, i) => i > at && e.type === 'SEQEND');
      return list.slice(at + 1, end).map((e) => [get(e, 2), get(e, 1), get(e, 70), get(e, 8)]);
    };
    expect(of(0).slice(0, 2)).toEqual([['NAME', 'Main', '0', 'LABELS'], ['NAME_2', 'incomer', '0', 'LABELS']]);
    expect(of(0).find(([tag]) => tag === 'IN')![1]).toMatch(/630/);
    expect(of(1)).toEqual([['NAME', 'QF2', '1', 'LABELS']]);
  });

  it('takes colour and layer from the insert', () => {
    const dxf = blocksOf(board);
    const inside = section(dxf, 'BLOCKS').filter((e) => ['LINE', 'POLYLINE', 'CIRCLE', 'TEXT'].includes(e.type));
    expect(new Set(inside.map((e) => `${get(e, 8)} ${get(e, 62)}`))).toEqual(new Set(['0 0']));
    const inserts = section(dxf, 'ENTITIES').filter((e) => e.type === 'INSERT');
    expect(inserts.map((e) => get(e, 8))).toEqual(Array(4).fill('ELEMENTS'));
    expect(get(inserts[0], 62)).toBeDefined();
    expect(get(inserts[1], 62)).toBeUndefined();
  });

  it('writes names and ratings in the colour of their layer, clear on black and on white', () => {
    const lines = buildExportDxf(compile({ version: '1', elements: [{ id: 'QF1', kind: 'breaker', name: 'Main', params: { In: 63 } }] }), { blocks: true }).split(/\r?\n/);
    const pairs = lines.flatMap((l, i) => (i % 2 ? [] : [[l.trim(), lines[i + 1]] as const]));
    const layer = pairs.findIndex(([c, v], i) => c === '2' && v === 'LABELS' && pairs[i - 1][1] === 'LAYER');
    expect(pairs.slice(layer, layer + 4).find(([c]) => c === '62')?.[1].trim()).toBe('7');
    const texts = pairs.flatMap(([c, v], i) => (c === '0' && /^(ATTRIB|ATTDEF)$/.test(v) ? [i] : []));
    expect(texts.length).toBeGreaterThan(1);
    for (const i of texts) {
      const own = pairs.slice(i + 1, i + 1 + pairs.slice(i + 1).findIndex(([c]) => c === '0'));
      expect(own.some(([c]) => c === '62')).toBe(false);
    }
  });

  it('gives long and foreign kind names a valid, unique block name', () => {
    const svg = '<line x1="0" y1="0" x2="0" y2="20"/>';
    const kind = (id: string) => ({ id, name: id, svg, viewBox: '-5 0 10 20', width: 10, height: 20, terminals: [{ id: 't1', x: 0, y: 0, orientation: 'n' }] });
    const ids = ['custom:a-very-long-symbol-name-that-goes-on-one', 'custom:a-very-long-symbol-name-that-goes-on-two'];
    const d = { version: '1', customKinds: ids.map(kind), elements: ids.map((k, i) => ({ id: `X${i}`, kind: k })), layout: { X0: { at: [0, 0] }, X1: { at: [100, 0] } } } as unknown as DiagramFile;
    const names = section(blocksOf(d), 'BLOCKS').filter((e) => e.type === 'BLOCK').map((e) => get(e, 2)!);
    expect(new Set(names).size).toBe(2);
    for (const n of names) expect(n).toMatch(/^[A-Z0-9_]{1,31}$/);
  });

  it('draws the inverter, whose symbol stands in a transformed group', () => {
    const d: DiagramFile = { version: '1', elements: [{ id: 'U1', kind: 'inverter' }], layout: { U1: { at: [0, 0] } } };
    expect(section(buildExportDxf(compile(d)), 'ENTITIES').filter((e) => e.type === 'POLYLINE').length).toBeGreaterThan(1);
  });

  it('writes text as high as its capitals, everywhere', () => {
    const d: DiagramFile = {
      version: '1',
      elements: [{ id: 'V1', kind: 'voltmeter', name: 'V1' }, { id: 'V2', kind: 'voltmeter', name: '进线' }],
      layout: { V1: { at: [0, 0] }, V2: { at: [100, 0] } },
    };
    const dxf = buildExportDxf(compile(d), {
      blocks: true,
      labelFontSize: 10,
      annotations: [
        { id: 'n', type: 'text', at: [0, 100], text: 'Note', fontSize: 20 },
        { id: 't', type: 'table', at: [0, 200], colWidths: [80], rowHeights: [30], cells: [['Cell']], fontSize: 12 } as never,
      ],
    });
    const heights = Object.fromEntries(
      section(dxf, 'ENTITIES').filter((e) => e.type === 'TEXT' || e.type === 'ATTRIB').map((e) => [get(e, 1), num(e, 40)]),
    );
    expect(heights.V1).toBeCloseTo(7.16, 3);
    // SimSun, whose capitals are lower.
    expect(heights['\\U+8FDB\\U+7EBF']).toBeCloseTo(6.84, 3);
    expect(heights.Note).toBeCloseTo(14.32, 3);
    expect(heights.Cell).toBeCloseTo(8.592, 3);
    const note = section(dxf, 'ENTITIES').find((e) => get(e, 1) === 'Note')!;
    expect(num(note, 20)).toBeCloseTo(-117, 3);
  });

  it('fills what the drawing fills', () => {
    const d: DiagramFile = { version: '1', elements: [{ id: 'L1', kind: 'load' }], layout: { L1: { at: [0, 0] } } };
    const line = { id: 'a', type: 'line', at: [0, 100], points: [[0, 0], [50, 0]], arrow: 'both' } as never;
    const dxf = blocksOf(d, { annotations: [line] });
    expect(section(dxf, 'BLOCKS').filter((e) => e.type === 'SOLID')).toHaveLength(1);
    expect(section(dxf, 'ENTITIES').filter((e) => e.type === 'SOLID')).toHaveLength(2);
    const open: DiagramFile = { version: '1', elements: [{ id: 'D1', kind: 'pv' }], layout: { D1: { at: [0, 0] } } };
    expect(section(blocksOf(open), 'BLOCKS').some((e) => e.type === 'SOLID' && num(e, 10) > 1000)).toBe(false);
  });

  it.each(['sld', 'circuit'] as const)('has the connection dots of the SVG, no more and no fewer: %s', (diagramType) => {
    // J1 joins three wires; at J2 one passes through; w5 crosses w1 unconnected.
    const d = {
      version: '1',
      meta: { diagramType },
      elements: ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => ({ id, kind: 'breaker' })),
      layout: { A: { at: [0, 0] }, B: { at: [0, 300] }, C: { at: [200, 300] }, D: { at: [400, 300] }, E: { at: [100, 0] }, F: { at: [100, 300] } },
      junctions: [{ id: 'J1', layout: { at: [0, 150] } }, { id: 'J2', layout: { at: [300, 150] } }],
      wires: [
        { id: 'w1', ends: ['A.t2', 'J1'] }, { id: 'w2', ends: ['J1', 'B.t1'] }, { id: 'w3', ends: ['J1', 'C.t1'] },
        { id: 'w4', ends: ['J2', 'D.t1'] }, { id: 'w5', ends: ['E.t2', 'F.t1'] }, { id: 'w6', ends: ['C.t1', 'J2'] },
      ],
    } as unknown as DiagramFile;
    const m = compile(d);
    const svg = [...buildExportSvg(m).matchAll(/<circle(?: id="[^"]*")? cx="([^"]+)" cy="([^"]+)" r="3.5" fill="black"/g)].map((x) => `${Number(x[1])} ${Number(x[2])}`);
    const list = section(buildExportDxf(m, { blocks: true }), 'ENTITIES');
    const dxf = list.flatMap((e, i) => {
      if (e.type !== 'POLYLINE' || get(e, 40) === undefined) return [];
      expect(get(e, 8)).toBe('WIRES');
      const [a, b] = [list[i + 1], list[i + 2]];
      // Two half circles as wide as they are far apart: filled, 3.5 in radius.
      expect(num(b, 10) - num(a, 10) + num(e, 40)).toBeCloseTo(7, 6);
      return `${(num(a, 10) + num(b, 10)) / 2} ${-num(a, 20) || 0}`;
    });
    expect(svg).toContain('0 150');
    expect(svg).not.toContain('300 150');
    expect(dxf.sort()).toEqual(svg.sort());
  });
});
