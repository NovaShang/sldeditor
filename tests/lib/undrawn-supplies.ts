/** Second supplies that a drawing has without a symbol for the source: a loose
 *  switch, an arrow, a terminal, a busbar at the top. For `switching.test.ts`. */
import type { DiagramFile, Element } from '../../src/model';
import { Drawing } from './supply-drawings';

const sw = (id: string, more: Partial<Element> = {}): Element => ({ id, kind: 'breaker', name: id, params: { In: 400, poles: 3 }, ...more });
const source = (id: string): Element => ({ id, kind: 'grid-source', name: id, params: { Un: 0.4 } });
const load = (id: string) => ({ id, In: 63, kw: 20 });

/** One busbar on G1 with F1, and whatever else comes to it. */
function oneBar(more: (g: Drawing) => void): DiagramFile {
  const g = new Drawing();
  g.d.sheets = undefined;
  g.bus('B1', 0, 300, 300, 600).put(source('G1'), 0, 100, 20).put(sw('Q1'), 0, 100, 160);
  g.wire('G1.t_bottom', 'Q1.t1').wire('Q1.t2', 'B1').feeders('B1', 0, 150, 300, [load('F1')]);
  more(g);
  return g.d;
}

/** B1 and B2 with F1 and F2 and a closed tie. `top` draws what feeds each. */
function twoBars(top: (g: Drawing, n: '1' | '2', x: number) => void): DiagramFile {
  const g = new Drawing();
  g.d.sheets = undefined;
  for (const [n, x] of [['1', 150], ['2', 750]] as const) {
    g.bus(`B${n}`, 0, x + 50, 300, 300);
    top(g, n, x);
    g.feeders(`B${n}`, 0, x - 50, 300, [load(`F${n}`)]);
  }
  g.put(sw('QC'), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
  return g.d;
}
/** B1 on G1, and B2 on `end`, the first thing above Q2. */
const second = (end: Element, pin: string) =>
  twoBars((g, n, x) => {
    if (n === '1') g.put(source('G1'), 0, x, 20).put(sw('Q1'), 0, x, 150).wire('G1.t_bottom', 'Q1.t1').wire('Q1.t2', 'B1');
    else g.put(end, 0, x, 60).put(sw('Q2'), 0, x, 150).wire(`${end.id}.${pin}`, 'Q2.t1').wire('Q2.t2', 'B2');
  });

export const undrawn = {
  /** SB on MB through QS, and a switch above SB that nothing is drawn on. */
  subBoard: (() => {
    const g = new Drawing();
    g.d.sheets = undefined;
    g.bus('MB', 0, 300, 200, 500).bus('SB', 0, 600, 600, 400).put(source('G'), 0, 100, 20).put(sw('Q1'), 0, 100, 100);
    g.wire('G.t_bottom', 'Q1.t1').wire('Q1.t2', 'MB').put(sw('QS'), 0, 500, 400).wire('MB', 'QS.t1').wire('QS.t2', 'SB');
    g.put(sw('QX', { name: 'Incoming 2' }), 0, 750, 440).wire('QX.t2', 'SB');
    return g.feeders('MB', 0, 150, 200, [load('N1')]).feeders('SB', 0, 500, 600, [load('S1')]).d;
  })(),
  /** Below the busbar like a feeder, but by its name an incomer. */
  below: (name: string) => oneBar((g) => g.put(sw('QX', { name }), 0, 500, 400).wire('B1', 'QX.t1')),
  /** Q2 and T2 below the busbar: a feeder, or the way in from the other side. */
  transformerBelow: oneBar((g) => g.put(sw('Q2'), 0, 500, 400).put({ id: 'T2', kind: 'transformer-2w', name: 'T2', params: { S: 0.63, ratio: '10/0.4' } }, 0, 500, 520).wire('B1', 'Q2.t1').wire('Q2.t2', 'T2.t2')),
  looseAbove: (n: number) =>
    oneBar((g) => {
      for (let i = 0; i < n; i++) g.put(sw(`U${i}`), 0, 250 + i * 70, 180).wire(`U${i}.t2`, 'B1');
    }),
  /** Feeders H1 and H2 above the busbar, and Q2 with nothing on it. */
  loadsAbove: oneBar((g) => {
    for (const i of [1, 2]) {
      g.put(sw(`H${i}`), 0, 300 + i * 80, 200).put({ id: `LH${i}`, kind: 'load', name: `LH${i}`, params: { P: 0.01 } }, 0, 300 + i * 80, 80);
      g.wire('B1', `H${i}.t2`).wire(`H${i}.t1`, `LH${i}.t_top`);
    }
    g.put(sw('Q2'), 0, 650, 150).wire('Q2.t2', 'B1');
  }),
  /** A symbol somebody drew, filed under "other". */
  ownSymbol: {
    ...oneBar((g) => g.put({ id: 'N2', kind: 'custom:net', name: 'N2' }, 0, 500, 20).put(sw('Q2'), 0, 500, 150).wire('N2.p', 'Q2.t1').wire('Q2.t2', 'B1')),
    customKinds: [{ id: 'custom:net', name: 'Net', category: 'other', viewBox: '-20 -20 40 40', width: 40, height: 40, svg: '<circle r="10"/>', terminals: [{ id: 'p', x: 0, y: 20, orientation: 's' }] }],
  } as DiagramFile,
  threePhase: oneBar((g) => g.put({ id: 'S2', kind: 'supply-3ph', name: 'S2' }, 0, 450, 20).put(sw('Q2'), 0, 450, 150).wire('S2.t_l1', 'Q2.t1').wire('Q2.t2', 'B1')),
  upperBar: oneBar((g) => g.bus('UP', 0, 450, 60, 200).put(sw('Q2'), 0, 450, 180).wire('UP', 'Q2.t1').wire('Q2.t2', 'B1')),
  upperBars: twoBars((g, n, x) =>
    g.bus(`UP${n}`, 0, x, 0, 200, { Un: 10 })
      .put(sw(`H${n}`), 0, x, 60)
      .put({ id: `T${n}`, kind: 'transformer-2w', name: `T${n}`, params: { S: 0.63, ratio: '10/0.4' } }, 0, x, 140)
      .put(sw(`Q${n}`), 0, x, 220)
      .wire(`UP${n}`, `H${n}.t1`).wire(`H${n}.t2`, `T${n}.t1`).wire(`T${n}.t2`, `Q${n}.t1`).wire(`Q${n}.t2`, `B${n}`)),
  namedBelow: twoBars((g, n, x) => g.put(sw(`QI${n}`, { name: `${n}号进线柜` }), 0, x + 60, 360).wire(`B${n}`, `QI${n}.t1`)),
  arrowOut: second({ id: 'AO', kind: 'continuation-out', name: 'from TM2' }, 't1'),
  terminal: second({ id: 'TX', kind: 'terminal', name: 'TX' }, 't_bottom'),
  /** An inverter on the busbar; what is behind it is left out. */
  inverter: oneBar((g) => g.put(sw('QI'), 0, 450, 400).put({ id: 'INV', kind: 'inverter', name: 'INV' }, 0, 450, 500).wire('B1', 'QI.t1').wire('QI.t2', 'INV.t_ac')),
  /** Upright, the loads to the right of it. */
  upright: (() => {
    const g = new Drawing();
    g.d.sheets = undefined;
    g.bus('V', 0, 400, 300, 400);
    g.d.buses![0].layout = { ...g.d.buses![0].layout!, rot: 90 };
    g.put(source('G1'), 0, 100, 0).put(sw('Q1'), 0, 100, 200).wire('G1.t_bottom', 'Q1.t1').wire('Q1.t2', 'V');
    g.put(sw('Q2'), 0, 100, 400).wire('Q2.t2', 'V').put(sw('F1'), 0, 600, 250).wire('V', 'F1.t1');
    return g.put({ id: 'L-F1', kind: 'load', name: 'L', params: { P: 0.02 } }, 0, 600, 400).wire('F1.t2', 'L-F1.t_top').d;
  })(),
};

/** A radial board whose feeders end in arrows, terminals or nothing. */
export function radial(kind: 'arrow' | 'terminal' | 'loose', at: 'below' | 'above'): DiagramFile {
  return oneBar((g) => {
    for (const i of [1, 2, 3, 4, 5]) {
      const [x, y] = [200 + i * 70, at === 'below' ? 400 : 200];
      const [near, far] = at === 'below' ? ['t1', 't2'] : ['t2', 't1'];
      g.put(sw(`P${i}`), 0, x, y).wire('B1', `P${i}.${near}`);
      if (kind === 'loose') continue;
      g.put(kind === 'arrow' ? { id: `A${i}`, kind: 'continuation-out', name: `to DB${i}` } : { id: `A${i}`, kind: 'terminal', name: `X${i}` }, 0, x, at === 'below' ? 500 : 100);
      g.wire(`P${i}.${far}`, `A${i}.${kind === 'arrow' ? 't1' : 't_top'}`);
    }
  });
}
