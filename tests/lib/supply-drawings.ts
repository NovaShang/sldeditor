/** Drawings to follow a supply through: boards on sheets side by side. */
import type { DiagramFile, Element, Wire } from '../../src/model';

const SHEET = 1300;

export interface Feeder {
  /** Device; its load is `L-<id>` unless `load` is null. */
  id: string;
  In?: number;
  kw?: number;
  load?: Partial<Element> | null;
  device?: Partial<Element>;
  cable?: Record<string, string | number>;
}

/** Collects parts; every board goes on a sheet of its own. */
export class Drawing {
  d: DiagramFile = { version: '1', elements: [], buses: [], junctions: [], wires: [], layout: {}, sheets: [] };
  sheet(title: string): number {
    const i = this.d.sheets!.length;
    this.d.sheets!.push({ id: `s${i + 1}`, paper: 'a4', orientation: 'landscape', at: [i * SHEET, 0], title });
    return i;
  }
  put(e: Element, sheet: number, x: number, y: number): this {
    this.d.elements.push(e);
    this.d.layout![e.id] = { at: [sheet * SHEET + x, y] };
    return this;
  }
  bus(id: string, sheet: number, x: number, y: number, span: number, params: Record<string, number> = { Un: 0.4 }): this {
    this.d.buses!.push({ id, params, layout: { at: [sheet * SHEET + x, y], span } });
    return this;
  }
  wire(a: string, b: string, params?: Record<string, string | number>): this {
    this.d.wires!.push({ id: `${a}>${b}`, ends: [a, b], ...(params ? { params } : {}) } as Wire);
    return this;
  }
  feeders(bus: string, sheet: number, x: number, y: number, list: readonly Feeder[]): this {
    list.forEach((f, i) => {
      const at = x + i * 60;
      this.put({ id: f.id, kind: 'breaker', name: f.id, ...f.device, params: { ...(f.In ? { In: f.In } : {}), poles: 3, ...f.device?.params } }, sheet, at, y + 60);
      this.wire(bus, `${f.id}.t1`);
      if (f.load === null) return;
      this.put({ id: `L-${f.id}`, kind: 'load', name: `load ${f.id}`, ...(f.kw ? { params: { P: f.kw / 1000, cosphi: 1 } } : {}), ...f.load }, sheet, at, y + 160);
      const pin = f.load?.kind === 'panelboard' ? 't_in' : f.load?.kind === 'async-motor' ? 't1' : 't_top';
      this.wire(`${f.id}.t2`, `L-${f.id}.${pin}`, f.cable);
    });
    return this;
  }
}

/** Grid, 10/0.4 kV transformer, main board; a floor board on sheet 2; a kitchen
 *  board on sheet 3. Joined by arrows of one name, or by `fedFrom`. */
export function threeLevels(by: 'arrows' | 'fedFrom' | 'nothing'): DiagramFile {
  const g = new Drawing();
  const main = g.sheet('Main board');
  const floor = g.sheet('Floor 5 offices');
  const kitchen = g.sheet('Kitchen board');
  g.put({ id: 'G', kind: 'grid-source', name: 'Utility', params: { Un: 10 } }, main, 200, 40)
    .put({ id: 'QH', kind: 'breaker', name: 'QH', params: { In: 630 } }, main, 200, 100)
    .put({ id: 'T1', kind: 'transformer-2w', name: 'T1', params: { S: 0.4, ratio: '10/0.4' } }, main, 230, 220)
    .put({ id: 'QF1', kind: 'breaker', name: 'QF1', params: { In: 630 } }, main, 200, 330)
    .wire('G.t_bottom', 'QH.t1').wire('QH.t2', 'T1.t1').wire('T1.t2', 'QF1.t1').wire('QF1.t2', 'B1')
    .bus('B1', main, 400, 400, 500);
  const panel = { kind: 'panelboard', name: 'Floor 5' };
  g.feeders('B1', main, 200, 400, [
    { id: 'P1', In: 100, kw: 40 },
    by === 'arrows' ? { id: 'P7', In: 63, load: null } : { id: 'P7', In: 63, load: panel, cable: { size: '5G25 mm²', length: 50 } },
  ]);
  g.put({ id: 'Q0', kind: 'breaker', name: 'Q0', params: { In: 100, poles: 3 }, ...(by === 'fedFrom' ? { fedFrom: 'P7' } : {}) }, floor, 200, 200)
    .bus('B2', floor, 400, 300, 500, {})
    .wire('Q0.t2', 'B2')
    .feeders('B2', floor, 200, 300, [
      { id: 'W1', In: 32, kw: 15, cable: { size: '5G6 mm²', length: 20 } },
      { id: 'W2', In: 40, kw: 20 },
      by === 'arrows' ? { id: 'W3', In: 25, load: null } : { id: 'W3', In: 25, load: { kind: 'panelboard', name: 'Kitchen' } },
    ]);
  g.put({ id: 'K0', kind: 'breaker', name: 'K0', params: { In: 25, poles: 3 }, ...(by === 'fedFrom' ? { fedFrom: 'W3' } : {}) }, kitchen, 200, 200)
    .bus('B3', kitchen, 400, 300, 500, {})
    .wire('K0.t2', 'B3')
    .feeders('B3', kitchen, 200, 300, [{ id: 'K1', In: 16, kw: 6 }, { id: 'K2', In: 16, kw: 4 }]);
  if (by === 'arrows') {
    const arrows = (out: string, sheet: number, x: number, y: number, inc: string, to: number, name: string, cable?: Record<string, string | number>) =>
      g.put({ id: `${name}-out`, kind: 'continuation-out', name }, sheet, x, y)
        .put({ id: `${name}-in`, kind: 'continuation-in', name }, to, 200, 120)
        .wire(`${out}.t2`, `${name}-out.t1`, cable)
        .wire(`${name}-in.t1`, `${inc}.t1`);
    arrows('P7', main, 260, 560, 'Q0', floor, 'AP5', { size: '5G25 mm²', length: 50 });
    arrows('W3', floor, 320, 460, 'K0', kitchen, 'AP9');
  }
  return g.d;
}

/** Two transformers of 630 and 400 kVA on a bar each, and the switch between. */
export function twoTransformers(coupler: 'open' | 'closed', grids: 1 | 2 = 2): DiagramFile {
  const g = new Drawing();
  g.d.sheets = undefined;
  const side = (n: 1 | 2, x: number, S: number, kw: number) => {
    g.put({ id: `T${n}`, kind: 'transformer-2w', name: `T${n}`, params: { S, ratio: '10/0.4' } }, 0, x + 30, 220)
      .put({ id: `Q${n}`, kind: 'breaker', name: `Q${n}`, params: { In: 1000 } }, 0, x, 330)
      .wire(`T${n}.t2`, `Q${n}.t1`)
      .wire(`Q${n}.t2`, `B${n}`)
      .bus(`B${n}`, 0, x + 100, 400, 260)
      .feeders(`B${n}`, 0, x, 400, [{ id: `F${n}`, In: 400, kw }]);
  };
  g.d.layout = {};
  side(1, 200, 0.63, 200);
  side(2, 700, 0.4, 100);
  if (grids === 2) {
    for (const [n, x] of [[1, 200], [2, 700]]) g.put({ id: `G${n}`, kind: 'grid-source', name: `Grid ${n}` }, 0, x, 60).wire(`G${n}.t_bottom`, `T${n}.t1`);
  } else {
    g.put({ id: 'G1', kind: 'grid-source' }, 0, 400, 20).bus('HV', 0, 450, 100, 700, { Un: 10 }).wire('G1.t_bottom', 'HV').wire('HV', 'T1.t1').wire('HV', 'T2.t1');
  }
  g.put({ id: 'QC', kind: 'breaker', name: 'QC', params: { In: 630 }, ...(coupler === 'open' ? { state: { open: true } } : {}) }, 0, 500, 400);
  g.d.layout.QC = { at: [500, 400], rot: 90 };
  g.wire('B1', 'QC.t1').wire('QC.t2', 'B2');
  return g.d;
}

/** Four boards in a ring of cables, fed at one of them. */
export function ring(): DiagramFile {
  const g = new Drawing();
  g.d.sheets = undefined;
  g.put({ id: 'G', kind: 'grid-source', name: 'Grid' }, 0, 100, 20).put({ id: 'Q0', kind: 'breaker', name: 'Q0', params: { In: 400 } }, 0, 100, 80);
  for (let i = 0; i < 4; i++) {
    g.bus(`R${i}`, 0, 150 + (i % 2) * 500, 150 + (i >> 1) * 400, 260).feeders(`R${i}`, 0, 100 + (i % 2) * 500, 150 + (i >> 1) * 400, [{ id: `F${i}`, In: 63, kw: 20 }]);
  }
  g.wire('G.t_bottom', 'Q0.t1').wire('Q0.t2', 'R0');
  for (const [a, b] of [[0, 1], [1, 3], [3, 2], [2, 0]]) {
    g.put({ id: `S${a}${b}`, kind: 'load-switch', name: `S${a}${b}`, params: { In: 200 } }, 0, 1200 + a * 80, 200 + b * 50).wire(`R${a}`, `S${a}${b}.t1`).wire(`S${a}${b}.t2`, `R${b}`);
  }
  return g.d;
}

/** A main board and sub-boards on sheets, about `n` elements. */
export function large(n: number): DiagramFile {
  const g = new Drawing();
  const main = g.sheet('Main');
  g.put({ id: 'G', kind: 'grid-source' }, main, 200, 40).put({ id: 'Q0', kind: 'breaker', params: { In: 2500 } }, main, 200, 100)
    .bus('B', main, 500, 200, 900).wire('G.t_bottom', 'Q0.t1').wire('Q0.t2', 'B');
  const per = 20;
  const boards = Math.floor(n / (2 * per + 3));
  g.feeders('B', main, 60, 200, Array.from({ length: boards }, (_, i) => ({ id: `P${i}`, In: 160, load: { kind: 'panelboard', name: `Board ${i}` } })));
  for (let i = 0; i < boards; i++) {
    const s = g.sheet(`Board ${i}`);
    g.put({ id: `M${i}`, kind: 'breaker', params: { In: 160 }, fedFrom: `P${i}` }, s, 100, 100).bus(`B${i}`, s, 550, 200, 1000, {}).wire(`M${i}.t2`, `B${i}`)
      .feeders(`B${i}`, s, 60, 200, Array.from({ length: per }, (_, k) => ({ id: `F${i}-${k}`, In: 16, kw: 4 })));
  }
  return g.d;
}
