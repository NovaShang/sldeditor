/** Six large sheets: two transformers, sixteen feeders, five boards on sheets
 *  of their own. P7 feeds a board that draws 221.6 A over a 200 A breaker. */
import type { DiagramFile, Element, ParamValue } from '../../src/model';

type Params = Record<string, ParamValue>;
type Way = [id: string, name: string, kw: number, In: number, kind?: 'load' | 'async-motor', size?: string, length?: number];

export function sixSheets(): DiagramFile {
  const [W, H] = [1120, 860];
  const d = {
    version: '1',
    meta: { title: 'Centre', titleBlock: { project: 'Centre' }, labelFontSize: 10 },
    elements: [] as Element[],
    buses: [] as NonNullable<DiagramFile['buses']>,
    wires: [] as NonNullable<DiagramFile['wires']>,
    layout: {} as NonNullable<DiagramFile['layout']>,
    sheets: ['Main board', 'Board AP1', 'Board AP2', 'Board AP4', 'Board AP5', 'Chiller plant'].map((title, i) => ({
      id: `s${i + 1}`, paper: 'a3' as const, orientation: 'landscape' as const, at: [(i % 3) * W, Math.floor(i / 3) * H] as [number, number], scale: 0.66, title, number: `E-0${i + 1}`,
    })),
  };
  const at = (s: number, x: number, y: number): [number, number] => [(s % 3) * W + x, Math.floor(s / 3) * H + y];
  const put = (s: number, id: string, kind: string, name: string, x: number, y: number, params: Params, more: Partial<Element> = {}, rot?: 90) => {
    d.elements.push({ id, kind, name, params, ...more } as Element);
    d.layout[id] = { at: at(s, x, y), ...(rot ? { rot } : {}) };
  };
  const wire = (a: string, b: string, params?: Params) => d.wires.push({ id: `${a}>${b}`, ends: [a, b], ...(params ? { params } : {}) });
  const bus = (s: number, id: string, x0: number, x1: number, y: number) => d.buses.push({ id, params: { Un: 0.4 }, layout: { at: at(s, (x0 + x1) / 2, y), span: x1 - x0, rot: 0 } });
  const feeder = (s: number, on: string, x: number, y: number, [id, name, kw, In, kind = 'load', size, length]: Way) => {
    const motor = kind === 'async-motor';
    put(s, id, 'breaker', id, x, y + 70, { In, poles: '3' });
    wire(on, `${id}.t1`);
    put(s, `L-${id}`, kind, name, x + (motor ? 30 : 0), y + 190 + (motor ? 80 : 20), { ...(kw ? { P: motor ? kw : kw / 1000 } : {}), cosphi: 0.85 });
    wire(`${id}.t2`, `L-${id}.${motor ? 't3' : 't_top'}`, size ? { size, length: length! } : undefined);
  };
  bus(0, 'B1', 50, 500, 400);
  bus(0, 'B2', 560, 1010, 400);
  for (const [n, x] of [[1, 230], [2, 780]]) {
    put(0, `G${n}`, 'grid-source', `10 kV ${n}`, x, 70, { Un: 10, Ik: 20 });
    put(0, `AH${n}`, 'breaker', `AH${n}`, x, 120, { In: 630 });
    put(0, `T${n}`, 'transformer-2w', `T${n}`, x + 30, 295, { S: 1.6, ratio: '10/0.4' });
    put(0, `QF${n}`, 'breaker', `QF${n}`, x, 335, { In: 2500, poles: '3' });
    wire(`G${n}.t_bottom`, `AH${n}.t1`);
    wire(`AH${n}.t2`, `T${n}.t1`);
    wire(`T${n}.t2`, `QF${n}.t1`);
    wire(`QF${n}.t2`, `B${n}`);
  }
  put(0, 'QF3', 'breaker', 'QF3', 530, 400, { In: 2000 }, { state: { open: true } }, 90);
  wire('B1', 'QF3.t2');
  wire('QF3.t1', 'B2');
  const ways: Way[] = [
    ['P1', 'Common', 85, 200], ['P2', 'Shops 1', 0, 315], ['P3', 'Shops 2', 0, 250], ['P4', 'Shops 3', 118, 250], ['P5', 'Shops 4', 0, 250], ['P6', 'Garage', 45, 100], ['P7', 'Offices 5', 0, 200, 'load', '4x185+95', 60], ['P8', 'Lifts', 40, 100],
    ['P9', 'Offices 6', 118, 250], ['P10', 'Cinema', 150, 400], ['P11', 'Market', 165, 400], ['P12', 'Food', 160, 400], ['P13', 'Chillers', 0, 250], ['P14', 'Escalators', 45, 100], ['P15', 'Fire pump', 37, 200], ['P16', 'Outside', 20, 63],
  ];
  ways.forEach((w, i) => feeder(0, i < 8 ? 'B1' : 'B2', (i < 8 ? 75 : 590) + 56 * (i % 8), 400, w));
  const board = (s: number, n: number, from: string, span: number, list: Way[]) => {
    put(s, `Q0-${n}`, 'breaker', 'Q0', 160, 150, { In: 250, poles: '3' }, { fedFrom: from });
    bus(s, `C${n}`, 120, 120 + span, 230);
    wire(`Q0-${n}.t2`, `C${n}`);
    list.forEach((w, i) => feeder(s, `C${n}`, 165 + 80 * i, 230, w));
  };
  const plain = (n: number, k: number): Way[] => Array.from({ length: k }, (_, i) => [`A${n}-${i + 1}`, `Light ${i + 1}`, 3 + (i % 3), 16]);
  board(1, 1, 'P2', 760, plain(1, 9));
  board(2, 2, 'P3', 760, plain(2, 9));
  board(3, 4, 'P5', 690, plain(4, 8));
  board(4, 5, 'P7', 830, [
    ['W1', 'Sockets 1', 14, 40], ['W2', 'Sockets 2', 14, 40], ['W3', 'Light', 9, 25], ['W4', 'Meeting', 12, 32], ['W5', 'Fan', 7.5, 25, 'async-motor'], ['W6', 'Air unit', 30, 63, 'async-motor', '4x25+1x16', 35], ['W7', 'Pump', 11, 32, 'async-motor'], ['W8', 'Servers', 18.7, 50], ['W9', 'Boiler', 15, 40],
  ]);
  d.elements.find((e) => e.id === 'L-W6')!.params!.cosphi = 0.87;
  board(5, 6, 'P13', 690, plain(6, 8));
  return d as DiagramFile;
}
