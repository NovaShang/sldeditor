/** Fifty ways a drawing can have more than one supply, or seem to: ties, rings,
 *  changeovers, UPSs, inverters, feeders without loads. Each with the things to
 *  open, for `switching.test.ts`. */
import type { DiagramFile, Element } from '../../src/model';
import { Drawing } from './supply-drawings';
const nu = () => {
  const g = new Drawing();
  g.d.sheets = undefined;
  return g;
};
type St = 'o' | undefined;
const sw = (id: string, o?: St, kind = 'breaker', In = 400): Element => ({
  id,
  kind,
  name: id,
  params: { In, poles: 3 },
  ...(o ? { state: { open: true } } : {}),
});
const src = (id: string, Un = 0.4, kind = 'grid-source'): Element => ({
  id,
  kind,
  name: id,
  params: { Un, ...(kind === 'generator' ? { S: 500 } : {}) },
});
const T = (id: string, S = 0.63): Element => ({
  id,
  kind: 'transformer-2w',
  name: id,
  params: { S, ratio: '10/0.4' },
});
const F = (id: string, kw = 20) => ({ id, In: 63, kw });
/** chain of parts, wired top to bottom; ends may be buses */
export function chain(g: Drawing, x: number, y: number, parts: (string | Element)[]) {
  let prev: string | undefined;
  const pin: Record<string, [string, string]> = {
    'grid-source': ['', 't_bottom'],
    generator: ['', 't_bottom'],
    ups: ['t_in', 't_out'],
    vfd: ['t_in', 't_out'],
    inverter: ['t_ac', 't_dc'],
    pv: ['t_dc', ''],
    battery: ['t_left', ''],
    load: ['t_top', ''],
    'async-motor': ['t1', ''],
    busduct: ['t_left', 't_right'],
  };
  for (const p of parts) {
    if (typeof p === 'string') {
      if (prev) g.wire(prev, p);
      prev = p;
      continue;
    }
    g.put(p, 0, x, y);
    y += 70;
    const [a, b] = pin[p.kind] ?? ['t1', 't2'];
    if (prev) g.wire(prev, `${p.id}.${a}`);
    prev = b ? `${p.id}.${b}` : undefined;
  }
  return g;
}
const D: Record<string, [DiagramFile, string[]]> = {};
const add = (n: string, g: Drawing | DiagramFile, cuts: string[]) => {
  D[n] = [(g as Drawing).d ?? (g as DiagramFile), cuts];
};
{
  // 1 main-tie-main LV direct incomers with upstream feeder switch and cable
  const mk = (tie?: St) => {
    const g = nu();
    g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 800, 300, 300);
    chain(g, 150, 20, [src('G1'), sw('H1'), sw('Q1'), 'B1']);
    chain(g, 750, 20, [src('G2'), sw('H2'), sw('Q2'), 'B2']);
    g.put(sw('QC', tie), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
    g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 700, 300, [F('F2')]);
    return g;
  };
  add('01 main-tie-main, remote H1, tie open', mk('o'), [
    'H1',
    'Q1',
    'G1',
    'QC',
    'B1',
    'G1.t_bottom>H1.t1',
    'H1.t2>Q1.t1',
  ]);
  add('02 same, tie closed (no state set)', mk(), ['Q1', 'H1', 'QC', 'B1']);
}
{
  // 3 coupler with isolators both sides, all open
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 900, 300, 300);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 850, 20, [src('G2'), sw('Q2'), 'B2']);
  g.put(sw('QS1', 'o', 'disconnector'), 0, 450, 300)
    .put(sw('QC', 'o'), 0, 520, 300)
    .put(sw('QS2', 'o', 'disconnector'), 0, 590, 300)
    .wire('B1', 'QS1.t1')
    .wire('QS1.t2', 'QC.t1')
    .wire('QC.t2', 'QS2.t1')
    .wire('QS2.t2', 'B2');
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 800, 300, [F('F2')]);
  add('03 coupler QS1-QC-QS2 all open', g, ['Q1', 'Q2']);
}
{
  // 4 open isolator in series with a CLOSED breaker
  const g = nu();
  g.bus('MB', 0, 300, 300, 500);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 400, 20, [src('G2'), sw('QS2', 'o', 'disconnector'), sw('Q2'), 'MB']);
  g.feeders('MB', 0, 150, 300, [F('N1')]);
  add('04 standby line: QS2 open, Q2 closed in series', g, ['Q1', 'QS2', 'Q2']);
}
{
  // 5 standby transformer isolated on both sides
  const g = nu();
  g.bus('HV', 0, 400, 100, 800, { Un: 10 }).bus('LV', 0, 400, 500, 800);
  chain(g, 100, -60, [src('G', 10), sw('H0'), 'HV']);
  chain(g, 150, 150, ['HV', sw('H1'), T('T1'), sw('Q1'), 'LV']);
  chain(g, 550, 150, ['HV', sw('H2', 'o'), T('T2'), sw('Q2', 'o'), 'LV']);
  g.feeders('LV', 0, 150, 500, [F('F1', 100)]);
  add('05 cold standby transformer H2,Q2 open', g, ['Q1', 'T1', 'H1', 'H0', 'LV']);
}
{
  // 6 parallel transformers one HV bus
  const g = nu();
  g.bus('HV', 0, 400, 100, 800, { Un: 10 }).bus('LV', 0, 400, 500, 800);
  chain(g, 100, -60, [src('G', 10), sw('H0'), 'HV']);
  chain(g, 150, 150, ['HV', sw('H1'), T('T1'), sw('Q1'), 'LV']);
  chain(g, 550, 150, ['HV', sw('H2'), T('T2'), sw('Q2'), 'LV']);
  g.feeders('LV', 0, 150, 500, [F('F1', 100)]);
  add('06 parallel transformers', g, ['H1', 'Q1', 'T1', 'H0', 'HV']);
}
{
  // 7 sub-board fed from two main sections, NO tie between the sections
  const mk = (tie: boolean) => {
    const g = nu();
    g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 900, 300, 300).bus('SB', 0, 500, 650, 300);
    chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
    chain(g, 850, 20, [src('G2'), sw('Q2'), 'B2']);
    chain(g, 300, 350, ['B1', sw('P1'), sw('I1'), 'SB']);
    chain(g, 800, 350, ['B2', sw('P2'), sw('I2', 'o'), 'SB']);
    if (tie) g.put(sw('QC', 'o'), 0, 550, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
    g.feeders('B1', 0, 100, 300, [F('N1', 150)])
      .feeders('B2', 0, 900, 300, [F('N2')])
      .feeders('SB', 0, 450, 650, [F('S1', 10)]);
    return g;
  };
  add('07 sub-board double fed, no tie', mk(false), ['Q1', 'P1', 'I1', 'G1', 'B1', 'P1.t2>I1.t1']);
  add('08 sub-board double fed, tie open', mk(true), ['Q1', 'P1']);
}
{
  // 9 open ring with RMUs, switch at each cable end, NOP at S23a
  const g = nu();
  const xs = [0, 500, 1000, 1500];
  xs.forEach((x, i) => g.bus(`R${i}`, 0, x, 300, 300, { Un: 10 }));
  chain(g, 0, 20, [src('G', 10), sw('Q0'), 'R0']);
  const link = (a: number, b: number, y: number, o?: St) => {
    g.put(sw(`S${a}${b}`, undefined, 'load-switch'), 0, xs[a] + 100, y)
      .put(sw(`S${b}${a}`, o, 'load-switch'), 0, xs[b] - 100, y)
      .wire(`R${a}`, `S${a}${b}.t1`)
      .wire(`S${a}${b}.t2`, `S${b}${a}.t2`)
      .wire(`S${b}${a}.t1`, `R${b}`);
  };
  link(0, 1, 340);
  link(1, 2, 340);
  link(2, 3, 340, 'o');
  link(0, 3, 420);
  xs.forEach((x, i) => {
    if (i)
      chain(g, x, 450, [
        `R${i}`,
        sw(`FT${i}`, undefined, 'fuse-switch-disconnector'),
        T(`T${i}`),
        { id: `L${i}`, kind: 'load', name: `L${i}`, params: { P: 0.1 } },
      ]);
  });
  add('09 open ring RMU, NOP S32', g, [
    'S01',
    'S10',
    'S01.t2>S10.t2',
    'R1',
    'S12',
    'Q0',
    'S32',
    'T2',
  ]);
}
{
  // 10 ATS, generator breaker open
  const mk = (qg: St, pos?: string) => {
    const g = nu();
    g.bus('MB', 0, 200, 200, 400).bus('EB', 0, 500, 560, 300);
    chain(g, 100, 20, [src('G'), sw('Q1'), 'MB']);
    g.put(
      {
        id: 'ATS',
        kind: 'transfer-switch',
        name: 'ATS',
        params: { In: 200 },
        ...(pos ? { state: { position: pos } } : {}),
      },
      0,
      500,
      460,
    ).wire('ATS.t_load', 'EB');
    chain(g, 400, 260, ['MB', sw('QA'), 'ATS.t_normal']);
    chain(g, 650, 200, [src('GEN', 0.4, 'generator'), sw('QG', qg), 'ATS.t_emergency']);
    g.feeders('MB', 0, 50, 200, [F('N1')]).feeders('EB', 0, 450, 560, [F('E1')]);
    return g;
  };
  add('10 ATS, QG open', mk('o'), ['Q1', 'QA', 'QG']);
  add('11 ATS, QG closed', mk(undefined), ['Q1', 'QA', 'EB', 'ATS']);
}
{
  // 12 manual changeover by two breakers, no state set
  const mk = (o: St) => {
    const g = nu();
    g.bus('EB', 0, 300, 300, 500);
    chain(g, 100, 20, [src('G'), sw('QN'), 'EB']);
    chain(g, 500, 20, [src('GEN', 0.4, 'generator'), sw('QE', o), 'EB']);
    g.feeders('EB', 0, 200, 300, [F('E1')]);
    return g;
  };
  add('12 manual changeover QN/QE, QE open', mk('o'), ['QN', 'G', 'EB']);
  add('13 manual changeover, no state drawn', mk(undefined), ['QN', 'G']);
}
{
  // 14 changeover by two contactors
  const mk = (st: boolean) => {
    const g = nu();
    g.bus('EB', 0, 300, 300, 500);
    chain(g, 100, 20, [
      src('G'),
      sw('QN'),
      { ...sw('KM1', undefined, 'contactor'), ...(st ? { state: { open: false } } : {}) },
      'EB',
    ]);
    chain(g, 500, 20, [
      src('GEN', 0.4, 'generator'),
      sw('QE'),
      { ...sw('KM2', undefined, 'contactor'), ...(st ? { state: { open: true } } : {}) },
      'EB',
    ]);
    g.feeders('EB', 0, 200, 300, [F('E1')]);
    return g;
  };
  add('14 changeover contactors KM1 closed KM2 open (states set)', mk(1), [
    'QN',
    'KM1',
    'KM2',
    'EB',
  ]);
  add('15 changeover contactors, no state', mk(0), ['QN']);
}
{
  // 16 drive with bypass contactor
  const g = nu();
  g.bus('MB', 0, 200, 200, 500);
  chain(g, 100, 20, [src('G'), sw('Q1'), 'MB']);
  chain(g, 150, 260, [
    'MB',
    sw('QV'),
    { ...sw('KMV', undefined, 'contactor'), state: { open: false } },
    { id: 'VFD', kind: 'vfd', name: 'VFD', params: {} },
    sw('KMO', undefined, 'contactor'),
    'J',
  ]);
  chain(g, 350, 260, [
    'MB',
    sw('QB'),
    { ...sw('KMB', undefined, 'contactor'), state: { open: true } },
    'J',
  ]);
  g.d.junctions!.push({ id: 'J', layout: { at: [150, 640] } });
  g.d.layout!['J'] = { at: [150, 640] };
  g.put({ id: 'M', kind: 'async-motor', name: 'M', params: { P: 37 } }, 0, 150, 720).wire(
    'J',
    'M.t1',
  );
  add('16 VFD with bypass contactor KMB open', g, ['QV', 'VFD', 'QB', 'Q1', 'KMB']);
}
{
  // 17/18 UPS with maintenance bypass
  const mk = (qo: boolean) => {
    const g = nu();
    g.bus('MB', 0, 200, 200, 500).bus('UB', 0, 400, 650, 500);
    chain(g, 100, 20, [src('G'), sw('Q1'), 'MB']);
    chain(g, 200, 260, [
      'MB',
      sw('QU'),
      { id: 'UPS', kind: 'ups', name: 'UPS', params: { S: 60 } },
      ...(qo ? [sw('QO')] : []),
      'UB',
    ]);
    chain(g, 500, 260, ['MB', sw('QBP', 'o'), 'UB']);
    g.feeders('UB', 0, 300, 650, [F('U1')]).feeders('MB', 0, 50, 200, [F('N1')]);
    return g;
  };
  add('17 UPS, maint. bypass QBP open, output switch QO', mk(true), [
    'QU',
    'UPS',
    'QO',
    'Q1',
    'QBP',
    'UB',
  ]);
  add('18 UPS, bypass open, no output switch', mk(false), ['QU', 'UPS']);
  const g = mk(true);
  g.d.elements = g.d.elements.map((e) => (e.id === 'QU' ? { ...e, state: { open: true } } : e));
  add('19 UPS with input already open', g, ['UB', 'QO', 'UPS', 'U1']);
}
{
  // 20 PV + battery + grid
  const g = nu();
  g.bus('MB', 0, 300, 200, 700);
  chain(g, 100, 20, [src('G'), sw('Q1'), 'MB']);
  chain(g, 300, 260, [
    'MB',
    sw('QPV'),
    { id: 'INV', kind: 'inverter', name: 'INV' },
    { id: 'PV', kind: 'pv', name: 'PV' },
  ]);
  chain(g, 450, 260, ['MB', sw('QB'), { id: 'PCS', kind: 'converter-bidir', name: 'PCS' }]);
  g.put({ id: 'BAT', kind: 'battery', name: 'BAT' }, 0, 450, 480).wire('PCS.t_dc', 'BAT.t_left');
  g.d.wires = g.d.wires!.filter((w) => w.id !== 'QB.t2>PCS.t1');
  g.wire('QB.t2', 'PCS.t_ac');
  g.feeders('MB', 0, 100, 200, [F('N1')]);
  add('20 PV+battery+grid', g, ['Q1', 'G', 'QPV', 'MB']);
}
{
  // 21 genset islands: two generators no grid
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 800, 300, 300);
  chain(g, 150, 20, [src('GA', 0.4, 'generator'), sw('QA'), 'B1']);
  chain(g, 750, 20, [src('GB', 0.4, 'generator'), sw('QB'), 'B2']);
  g.put(sw('QC', 'o'), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 700, 300, [F('F2')]);
  add('21 two generator islands', g, ['QA', 'GA']);
}
{
  // 22 earthed standby line
  const g = nu();
  g.bus('MB', 0, 300, 400, 500);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 500, 20, [src('G2'), sw('QS2', 'o', 'disconnector'), 'J']);
  g.d.junctions!.push({ id: 'J' });
  g.d.layout!['J'] = { at: [500, 200] };
  g.put(
    { id: 'ES', kind: 'earthing-switch', name: 'ES', state: { open: false } },
    0,
    600,
    220,
  ).wire('J', 'ES.t_top');
  chain(g, 500, 260, ['J', sw('Q2', 'o'), 'MB']);
  g.feeders('MB', 0, 150, 400, [F('N1')]);
  add('22 standby line with earthing switch CLOSED', g, ['Q1']);
}
{
  // 23 blown fuse in the alternative feed
  const g = nu();
  g.bus('MB', 0, 300, 300, 500);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 500, 20, [
    src('G2'),
    { id: 'FU2', kind: 'fuse', name: 'FU2', params: { In: 100 }, state: { blown: true } },
    'MB',
  ]);
  g.feeders('MB', 0, 150, 300, [F('N1')]);
  add('23 alternative through a blown fuse', g, ['Q1']);
}
{
  // 24 feeders without load symbols
  const g = nu();
  g.bus('MB', 0, 300, 300, 500);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  g.feeders('MB', 0, 150, 300, [
    { id: 'P-Pump', In: 63, load: null },
    { id: 'P-Lift', In: 63, load: null },
  ]);
  add('24 feeders drawn without load symbols', g, ['Q1', 'P-Pump']);
  const h = nu();
  h.bus('MB', 0, 300, 300, 500);
  chain(h, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  h.feeders('MB', 0, 150, 300, [F('N1'), { id: 'P-Lift', In: 63, load: null }]);
  add('25 one feeder with, one without load symbol', h, ['Q1']);
}
{
  // 26-28 two incomers, supplies not drawn
  const mk = (tie: St) => {
    const g = nu();
    g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 800, 300, 300);
    chain(g, 150, 150, [sw('QF1'), 'B1']);
    chain(g, 750, 150, [sw('QF2'), 'B2']);
    g.put(sw('QC', tie), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
    g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 700, 300, [F('F2')]);
    return g;
  };
  add('26 two incomers no source drawn, tie open', mk('o'), ['QF1', 'QF2', 'F2', 'B2']);
  add('27 same, tie closed', mk(undefined), ['QF1', 'QF2', 'QC']);
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 900, 300, 300);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 850, 150, [sw('QF2'), 'B2']);
  g.put(sw('QC'), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 800, 300, [F('F2')]);
  add('28 one source drawn, second incomer without, tie closed', g, ['Q1', 'QF2']);
}
{
  // 29 board on another sheet, link unknown
  const mk = (link: number, loads = true) => {
    const g = new Drawing();
    const a = g.sheet('Main'),
      b = g.sheet('Sub');
    g.put(src('G'), a, 100, 40)
      .put(sw('Q1'), a, 100, 120)
      .wire('G.t_bottom', 'Q1.t1')
      .bus('MB', a, 300, 200, 500)
      .wire('Q1.t2', 'MB');
    g.feeders('MB', a, 100, 200, [
      F('N1'),
      {
        id: 'P7',
        In: 63,
        ...(link === 2 ? { load: null } : { load: { kind: 'panelboard', name: 'DB7' } }),
      },
    ]);
    g.put({ ...sw('Q0'), ...(link === 1 ? { fedFrom: 'P7' } : {}) }, b, 100, 120)
      .bus('DB', b, 300, 200, 400)
      .wire('Q0.t2', 'DB')
      .feeders(
        'DB',
        b,
        100,
        200,
        loads
          ? [F('D1'), F('D2')]
          : [
              { id: 'D1', In: 16, load: null },
              { id: 'D2', In: 16, load: null },
            ],
      );
    return g;
  };
  add('29 sub-board on sheet 2, upstream unknown, panel drawn', mk(0), ['Q1', 'P7', 'Q0']);
  add('30 same, no panel symbol (breaker end)', mk(2), ['Q1', 'P7']);
  add('31 linked, sub-board has feeders without load symbols', mk(1, false), ['Q1', 'P7']);
}
{
  // 32 double feed over sheets by fedFrom + arrow
  const g = new Drawing();
  const a = g.sheet('Main A'),
    b = g.sheet('Main B'),
    c = g.sheet('Sub');
  for (const [n, s] of [
    ['1', a],
    ['2', b],
  ] as const)
    g.put(src('G' + n), s, 100, 40)
      .put(sw('Q' + n), s, 100, 120)
      .wire(`G${n}.t_bottom`, `Q${n}.t1`)
      .bus('B' + n, s, 300, 200, 500)
      .wire(`Q${n}.t2`, 'B' + n)
      .feeders('B' + n, s, 100, 200, [
        F('N' + n),
        { id: 'P' + n, In: 100, load: { kind: 'panelboard', name: 'DB' + n } },
      ]);
  g.put({ ...sw('I1'), fedFrom: 'P1' }, c, 100, 120)
    .put({ ...sw('I2', 'o'), fedFrom: 'P2' }, c, 400, 120)
    .bus('SB', c, 300, 200, 500)
    .wire('I1.t2', 'SB')
    .wire('I2.t2', 'SB')
    .feeders('SB', c, 100, 200, [F('S1')]);
  add('32 sub-board double fed over sheets', g, ['Q1', 'P1', 'P2', 'I1']);
}
{
  // 33 loads directly on coupler segment + direct load
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('BM', 0, 600, 300, 150).bus('B2', 0, 1000, 300, 300);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 950, 20, [src('G2'), sw('Q2'), 'B2']);
  g.put(sw('QC1'), 0, 430, 300)
    .put(sw('QC2', 'o'), 0, 780, 300)
    .wire('B1', 'QC1.t1')
    .wire('QC1.t2', 'BM')
    .wire('BM', 'QC2.t1')
    .wire('QC2.t2', 'B2');
  g.put({ id: 'LX', kind: 'load', name: 'LX', params: { P: 0.05 } }, 0, 600, 400).wire(
    'BM',
    'LX.t_top',
  );
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 900, 300, [F('F2')]);
  add('33 section switches with direct load between', g, ['Q1', 'QC1', 'QC2', 'Q2', 'BM']);
}
{
  // 34 isolator above a closed breaker as the cut
  const g = nu();
  g.bus('MB', 0, 300, 400, 500);
  chain(g, 100, 20, [src('G1'), sw('QS1', undefined, 'disconnector'), sw('Q1'), 'MB']);
  g.feeders('MB', 0, 150, 400, [F('N1')]);
  add('34 opening an isolator under load', g, ['QS1']);
}
{
  // 35 STS with bypass
  const g = nu();
  g.bus('CB', 0, 400, 600, 400);
  g.put({ id: 'STS', kind: 'transfer-switch', name: 'STS', params: { In: 100 } }, 0, 400, 450);
  chain(g, 250, 20, [src('G1'), sw('Q1'), 'JA']);
  chain(g, 550, 20, [src('G2'), sw('Q2'), 'STS.t_emergency']);
  g.d.junctions!.push({ id: 'JA' });
  g.d.layout!['JA'] = { at: [250, 250] };
  g.wire('JA', 'STS.t_normal');
  chain(g, 400, 520, ['STS.t_load', sw('QO'), 'CB']);
  chain(g, 100, 300, ['JA', sw('QMB', 'o'), 'CB']);
  g.feeders('CB', 0, 300, 600, [F('C1')]);
  add('35 STS with maintenance bypass', g, ['Q1', 'STS', 'QO', 'JA']);
}
{
  // 36 two feeders, one HV, LV standby lines: PV on the sub-board after a transfer
  const g = nu();
  g.bus('B1', 0, 200, 300, 300);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 200, 350, [
    'B1',
    sw('P1'),
    { id: 'INV', kind: 'inverter', name: 'INV' },
    { id: 'PV', kind: 'pv', name: 'PV' },
  ]);
  g.d.elements = g.d.elements.map((e) => (e.id === 'P1' ? { ...e, state: { open: true } } : e));
  g.feeders('B1', 0, 50, 300, [F('F1')]);
  add('36 PV breaker already open', g, ['Q1', 'P1', 'INV', 'PV']);
}
{
  // 37 both HV incomers with HV tie open, three switches in standby route
  const g = nu();
  g.bus('H1', 0, 200, 200, 300, { Un: 10 })
    .bus('H2', 0, 900, 200, 300, { Un: 10 })
    .bus('L1', 0, 200, 600, 300)
    .bus('L2', 0, 900, 600, 300);
  chain(g, 100, 20, [src('G1', 10), sw('A1'), 'H1']);
  chain(g, 800, 20, [src('G2', 10), sw('A2'), 'H2']);
  g.put(sw('HC', 'o'), 0, 550, 200)
    .wire('H1', 'HC.t1')
    .wire('HC.t2', 'H2')
    .put(sw('LC', 'o'), 0, 550, 600)
    .wire('L1', 'LC.t1')
    .wire('LC.t2', 'L2');
  chain(g, 150, 250, ['H1', sw('HT1'), T('T1'), sw('Q1'), 'L1']);
  chain(g, 850, 250, ['H2', sw('HT2'), T('T2'), sw('Q2'), 'L2']);
  g.feeders('L1', 0, 100, 600, [F('F1', 300)]).feeders('L2', 0, 800, 600, [F('F2', 300)]);
  add(
    '37 HV and LV ties both open',
    g,
    ['A1', 'HT1', 'T1', 'Q1', 'H1', 'HV-none'].filter((x) => x !== 'HV-none'),
  );
}
{
  // 38 opening the tie when Q2 is off: L2 fed over the tie
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 800, 300, 300);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 750, 20, [src('G2'), sw('Q2', 'o'), 'B2']);
  g.put(sw('QC'), 0, 500, 300).wire('B1', 'QC.t1').wire('QC.t2', 'B2');
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 700, 300, [F('F2')]);
  add('38 Q2 out, both sections over the tie', g, ['QC', 'Q1', 'G1']);
}
{
  // 39 custom / non-load end devices
  const g = nu();
  g.bus('MB', 0, 300, 300, 500);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 200, 350, ['MB', sw('F1'), { id: 'VFD', kind: 'vfd', name: 'VFD', params: { P: 37 } }]);
  g.put(sw('F2'), 0, 300, 350)
    .put({ id: 'PS', kind: 'power-supply', name: 'PS' }, 0, 300, 420)
    .wire('MB', 'F2.t1')
    .wire('F2.t2', 'PS.t_ac');
  g.put(sw('F3'), 0, 400, 350)
    .put({ id: 'U', kind: 'ups', name: 'U' }, 0, 400, 420)
    .wire('MB', 'F3.t1')
    .wire('F3.t2', 'U.t_in');
  add('39 feeders ending in a drive, a DC supply, a UPS', g, ['Q1']);
}

const two = (kind: string, inp: string, outp: string, extra: Element['params'] = {}, Un = 0.4) => {
  const g = nu();
  g.bus('M1', 0, 200, 200, 300).bus('M2', 0, 900, 200, 300).bus('CB', 0, 550, 600, 500, { Un });
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'M1']);
  chain(g, 800, 20, [src('G2'), sw('Q2'), 'M2']);
  for (const [n, x] of [
    ['1', 250],
    ['2', 900],
  ] as const) {
    g.put(sw('R' + n), 0, x, 300)
      .put({ id: 'X' + n, kind, name: 'X' + n, params: extra }, 0, x, 400)
      .put(sw('O' + n), 0, x, 500)
      .wire('M' + n, `R${n}.t1`)
      .wire(`R${n}.t2`, `X${n}.${inp}`)
      .wire(`X${n}.${outp}`, `O${n}.t1`)
      .wire(`O${n}.t2`, 'CB')
      .feeders('M' + n, 0, x - 150, 200, [F('N' + n)]);
  }
  g.feeders('CB', 0, 500, 600, [F('C1', 5)]);
  return g;
};
{
  const g = two('rectifier', 't_ac', 't_dc', {}, 0.22);
  g.put({ id: 'BAT', kind: 'battery', name: 'BAT' }, 0, 700, 750).wire('CB', 'BAT.t_left');
  add('40 station DC system: two chargers + battery', g, ['Q1', 'R1', 'G1']);
}
add('41 two UPS in parallel on one output bar', two('ups', 't_in', 't_out', { S: 60 }), [
  'Q1',
  'R1',
  'X1',
]);
add('42 two 24 V DC supplies, redundant', two('power-supply', 't_ac', 't_dc'), ['Q1']);
add('43 two VFDs/dc-link inverters: PV inverters on one DC bar', two('inverter', 't_ac', 't_dc'), [
  'Q1',
]);
{
  const g = two('soft-starter', 't_in', 't_out');
  add('44 soft starters', g, ['Q1']);
}
{
  // dead middle section
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('BM', 0, 600, 300, 150).bus('B2', 0, 1000, 300, 300);
  chain(g, 150, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 950, 20, [src('G2'), sw('Q2'), 'B2']);
  g.put(sw('QC1', 'o'), 0, 430, 300)
    .put(sw('QC2', 'o'), 0, 780, 300)
    .wire('B1', 'QC1.t1')
    .wire('QC1.t2', 'BM')
    .wire('BM', 'QC2.t1')
    .wire('QC2.t2', 'B2');
  g.put({ id: 'LX', kind: 'load', name: 'LX', params: { P: 0.05 } }, 0, 600, 400).wire(
    'BM',
    'LX.t_top',
  );
  g.feeders('B1', 0, 100, 300, [F('F1')]).feeders('B2', 0, 900, 300, [F('F2')]);
  add('45 dead middle section between two open switches', g, ['Q1']);
}
{
  // UB with second source
  const g = nu();
  g.bus('MB', 0, 200, 200, 400).bus('UB', 0, 500, 600, 400);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 300, 260, [
    'MB',
    sw('QU'),
    { id: 'UPS', kind: 'ups', name: 'UPS', params: { S: 60 } },
    'UB',
  ]);
  chain(g, 650, 20, [src('G2'), sw('Q2'), 'UB']);
  g.feeders('MB', 0, 50, 200, [F('N1')]).feeders('UB', 0, 450, 600, [F('U1')]);
  add('46 UPS bar with a second closed supply', g, ['Q1', 'QU']);
}
{
  // ups with static bypass from second incomer closed
  const g = nu();
  g.bus('MB', 0, 200, 200, 400).bus('UB', 0, 500, 600, 400);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 200, 260, [
    'MB',
    sw('QU'),
    { id: 'UPS', kind: 'ups', name: 'UPS', params: { S: 60 } },
    'UB',
  ]);
  chain(g, 400, 260, ['MB', sw('QBP'), 'UB']);
  g.feeders('UB', 0, 450, 600, [F('U1')]);
  add('47 UPS, bypass drawn without state', g, ['QU', 'QBP', 'UPS']);
}
{
  // PT between
  const g = nu();
  g.bus('B1', 0, 200, 300, 300).bus('B2', 0, 900, 300, 300);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'B1']);
  chain(g, 850, 20, [src('G2'), sw('Q2'), 'B2']);
  g.put({ id: 'PT1', kind: 'pt', name: 'PT1' }, 0, 300, 400)
    .put({ id: 'PT2', kind: 'pt', name: 'PT2' }, 0, 700, 400)
    .wire('B1', 'PT1.t1')
    .wire('PT1.t2', 'PT2.t2')
    .wire('PT2.t1', 'B2');
  g.feeders('B1', 0, 50, 300, [F('F1')]);
  add('48 two PTs joined on the secondary', g, ['Q1']);
}
{
  // direct load, junction tee, no breaker
  const g = nu();
  chain(g, 100, 20, [
    src('G1'),
    sw('Q1'),
    { id: 'LD', kind: 'load', name: 'LD', params: { P: 0.01 } },
  ]);
  add('49 load straight on the switch', g, ['Q1', 'LD', 'G1']);
}
{
  // three pole devices + earthing on far side
  const g = nu();
  g.bus('MB', 0, 300, 300, 500);
  chain(g, 100, 20, [src('G1'), sw('Q1'), 'MB']);
  chain(g, 450, 20, [src('G2'), sw('Q2', 'o'), 'MB']);
  chain(g, 700, 20, [src('GEN', 0.4, 'generator'), sw('QG', 'o'), 'MB']);
  g.feeders('MB', 0, 150, 300, [F('N1')]);
  add('50 three supplies, two standby', g, ['Q1']);
}
export { D as fifty };
