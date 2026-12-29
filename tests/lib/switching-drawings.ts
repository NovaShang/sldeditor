/** Small drawings with more than one way to be fed, for `switching.test.ts`. */
import type { DiagramFile, Element } from '../../src/model';
import { Drawing } from './supply-drawings';

const drawing = () => {
  const g = new Drawing();
  g.d.sheets = undefined;
  return g;
};
const breaker = (id: string, open = false, In = 400): Element => ({ id, kind: 'breaker', name: id, params: { In, poles: 3 }, ...(open ? { state: { open: true } } : {}) });

/** G - Q1 - busbar MB with load N1 (20 kW). */
function board(): Drawing {
  return drawing()
    .put({ id: 'G', kind: 'grid-source', name: 'Grid', params: { Un: 0.4 } }, 0, 100, 20)
    .put(breaker('Q1'), 0, 100, 100)
    .wire('G.t_bottom', 'Q1.t1')
    .bus('MB', 0, 250, 160, 400)
    .wire('Q1.t2', 'MB')
    .feeders('MB', 0, 100, 160, [{ id: 'N1', In: 63, kw: 20 }]);
}

/** MB - QA - normal side; GEN - QG - emergency side; busbar EB with E1, E2. */
export function ats(position?: 'normal' | 'emergency' | 'off', grid = true): DiagramFile {
  const g = board()
    .put(breaker('QA'), 0, 300, 220)
    .wire('MB', 'QA.t1')
    .put({ id: 'GEN', kind: 'generator', name: 'Gen', params: { S: 100, Un: 0.4 } }, 0, 600, 100)
    .put(breaker('QG'), 0, 600, 180)
    .wire('GEN.t_bottom', 'QG.t1')
    .put({ id: 'ATS', kind: 'transfer-switch', name: 'ATS', params: { In: 200 }, ...(position ? { state: { position } } : {}) }, 0, 450, 300)
    .wire('QA.t2', 'ATS.t_normal')
    .wire('QG.t2', 'ATS.t_emergency')
    .bus('EB', 0, 450, 380, 400)
    .wire('ATS.t_load', 'EB')
    .feeders('EB', 0, 300, 380, [{ id: 'E1', In: 63, kw: 30 }, { id: 'E2', In: 63, kw: 10 }]);
  if (grid) return g.d;
  return { ...g.d, elements: g.d.elements.filter((e) => e.id !== 'G'), wires: g.d.wires!.filter((w) => w.id !== 'G.t_bottom>Q1.t1') };
}

/** MB - QPV - inverter - solar or battery. */
export function inverter(kind: 'pv' | 'battery'): DiagramFile {
  return board()
    .put(breaker('QPV'), 0, 300, 220)
    .wire('MB', 'QPV.t1')
    .put({ id: 'INV', kind: 'inverter', name: 'INV' }, 0, 300, 300)
    .wire('QPV.t2', 'INV.t_ac')
    .put({ id: 'DC', kind, name: 'DC' }, 0, 300, 400)
    .wire('INV.t_dc', kind === 'pv' ? 'DC.t_dc' : 'DC.t_left').d;
}

/** MB - QU - UPS - busbar UB with U1, U2. */
export function ups(): DiagramFile {
  return board()
    .put(breaker('QU'), 0, 300, 220)
    .wire('MB', 'QU.t1')
    .put({ id: 'UPS', kind: 'ups', name: 'UPS1', params: { S: 60 } }, 0, 300, 300)
    .wire('QU.t2', 'UPS.t_in')
    .bus('UB', 0, 400, 400, 400, {})
    .wire('UPS.t_out', 'UB')
    .feeders('UB', 0, 300, 400, [{ id: 'U1', In: 63, kw: 18 }, { id: 'U2', In: 63, kw: 9 }]).d;
}

/** A generator on MB behind QG. */
export function generatorOnBar(open: boolean): DiagramFile {
  return board()
    .put({ id: 'GEN', kind: 'generator', name: 'Gen', params: { S: 100, Un: 0.4 } }, 0, 400, 20)
    .put(breaker('QG', open), 0, 400, 100)
    .wire('GEN.t_bottom', 'QG.t1')
    .wire('QG.t2', 'MB').d;
}

/**
 * Two 10 kV lines, each G - H - busbar HV - transformer T - Q - busbar LV with
 * load F (50 kW), and QC between LV1 and LV2. HV1 has a second transformer T3
 * with a board of its own, LV3 with F3.
 */
export function highAndLow(tieOpen: boolean): DiagramFile {
  const g = drawing();
  for (const [n, x] of [[1, 100], [2, 900]] as const) {
    g.put({ id: `G${n}`, kind: 'grid-source', name: `G${n}`, params: { Un: 10 } }, 0, x, 20)
      .put(breaker(`H${n}`), 0, x, 80)
      .wire(`G${n}.t_bottom`, `H${n}.t1`)
      .bus(`HV${n}`, 0, x + 100, 140, 400, { Un: 10 })
      .wire(`H${n}.t2`, `HV${n}`)
      .put({ id: `T${n}`, kind: 'transformer-2w', name: `T${n}`, params: { S: 0.63, ratio: '10/0.4' } }, 0, x + 30, 240)
      .wire(`HV${n}`, `T${n}.t1`)
      .put(breaker(`Q${n}`), 0, x, 330)
      .wire(`T${n}.t2`, `Q${n}.t1`)
      .bus(`LV${n}`, 0, x + 100, 400, 260)
      .wire(`Q${n}.t2`, `LV${n}`)
      .feeders(`LV${n}`, 0, x, 400, [{ id: `F${n}`, In: 100, kw: 50 }]);
  }
  return g
    .put({ id: 'T3', kind: 'transformer-2w', name: 'T3', params: { S: 0.4, ratio: '10/0.4' } }, 0, 400, 240)
    .wire('HV1', 'T3.t1')
    .bus('LV3', 0, 500, 400, 200)
    .wire('T3.t2', 'LV3')
    .feeders('LV3', 0, 420, 400, [{ id: 'F3', In: 100, kw: 40 }])
    .put(breaker('QC', tieOpen), 0, 650, 400)
    .wire('LV1', 'QC.t1')
    .wire('QC.t2', 'LV2').d;
}

/** The same without Q1: T1 lies straight on LV1. */
export function withoutSwitch(d: DiagramFile, id: string): DiagramFile {
  const [a, b] = ['t1', 't2'].map((p) => d.wires!.find((w) => w.ends.includes(`${id}.${p}`))!);
  const far = (w: typeof a, p: string) => w.ends.find((e) => e !== `${id}.${p}`)!;
  return {
    ...d,
    elements: d.elements.filter((e) => e.id !== id),
    wires: [...d.wires!.filter((w) => w !== a && w !== b), { id: `no-${id}`, ends: [far(a, 't1'), far(b, 't2')] }],
  };
}

/** One board SB with loads S1 and S2, fed twice from MB: P1 - I1 and P2 - I2. */
export function doubleFeed(second: 'open' | 'closed'): DiagramFile {
  return board()
    .put(breaker('P1'), 0, 200, 220)
    .put(breaker('I1'), 0, 200, 320)
    .put(breaker('P2'), 0, 300, 220)
    .put(breaker('I2', second === 'open'), 0, 300, 320)
    .bus('SB', 0, 300, 400, 400, {})
    .wire('MB', 'P1.t1').wire('P1.t2', 'I1.t1').wire('I1.t2', 'SB')
    .wire('MB', 'P2.t1').wire('P2.t2', 'I2.t1').wire('I2.t2', 'SB')
    .feeders('SB', 0, 200, 400, [{ id: 'S1', In: 32, kw: 5 }, { id: 'S2', In: 32, kw: 6 }]).d;
}

/** 110/35/10 kV, a busbar with a load on each lower side. */
export function threeWindings(): DiagramFile {
  return drawing()
    .put({ id: 'G', kind: 'grid-source', name: 'G', params: { Un: 110 } }, 0, 100, 20)
    .put({ id: 'T', kind: 'transformer-3w', name: 'T', params: { S: 40, ratio: '110/35/10' } }, 0, 130, 140)
    .wire('G.t_bottom', 'T.t1')
    .bus('M', 0, 0, 240, 200, { Un: 35 })
    .bus('L', 0, 300, 240, 200, { Un: 10 })
    .wire('T.t_low_left', 'M')
    .wire('T.t_low_right', 'L')
    .feeders('M', 0, 0, 240, [{ id: 'F35', In: 630, kw: 5000 }])
    .feeders('L', 0, 300, 240, [{ id: 'F10', In: 630, kw: 3000 }]).d;
}

/** Two cables one after the other: 100 m of 16 mm², then 60 m of 10 mm². */
export function twoCables(second: Record<string, string | number> = { size: '4x10', length: 60 }): DiagramFile {
  return board()
    .put(breaker('F'), 0, 200, 220)
    .wire('MB', 'F.t1')
    .put({ id: 'S', kind: 'disconnector', name: 'S' }, 0, 200, 300)
    .wire('F.t2', 'S.t1', { size: '4x16', length: 100 })
    .put({ id: 'L', kind: 'load', name: 'L', params: { P: 0.03, cosphi: 0.85 } }, 0, 200, 400)
    .wire('S.t2', 'L.t_top', second).d;
}

/** A 10 kV busbar on the grid with load F, and a generator that steps up to it
 *  through a transformer of its own. */
export function stepUp(): DiagramFile {
  return drawing()
    .put({ id: 'G', kind: 'grid-source', name: 'Grid', params: { Un: 10 } }, 0, 100, 20)
    .put(breaker('H1'), 0, 100, 100)
    .wire('G.t_bottom', 'H1.t1')
    .bus('HV', 0, 250, 160, 600, { Un: 10 })
    .wire('H1.t2', 'HV')
    .put({ id: 'GEN', kind: 'generator', name: 'Gen', params: { S: 2000, Un: 0.4 } }, 0, 400, 400)
    .put({ id: 'TG', kind: 'transformer-2w', name: 'TG', params: { S: 2, ratio: '10/0.4' } }, 0, 400, 280)
    .wire('HV', 'TG.t1')
    .wire('TG.t2', 'GEN.t_bottom')
    .feeders('HV', 0, 100, 160, [{ id: 'F', In: 630, kw: 900 }]).d;
}
