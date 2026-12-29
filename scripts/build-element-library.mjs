#!/usr/bin/env node
// Build the OneLineEditor element library by converting selected QElectroTech
// `.elmt` files into product-shaped SVG fragments + terminal metadata.
//
// Output layout (one file per element — no centralized index):
//   src/element-library/<id>.json   — full record { id, name, category, viewBox, svg, terminals, ... }
//
// Frontend should auto-discover via e.g. `import.meta.glob('./*.json')`.
//
// Run: node scripts/build-element-library.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const QET_ROOT = path.join(ROOT, 'third_party', 'qelectrotech', '10_electric');
const OUT_DIR = path.join(ROOT, 'src', 'element-library');

// ---------------------------------------------------------------------------
// Manifest: every product-facing element references either a `.elmt` source
// (kind:'elmt') or an inline-defined symbol (kind:'inline'). For .elmt sources
// we may post-process via `dropPrimitive` to strip decorative artwork (e.g.
// the "Form 1 / Forme 1" annotations that QET ships) and via `extraTerminals`
// to add connection points the original symbol omits.
// ---------------------------------------------------------------------------

const dropFormLabel = (p) =>
  p.tag === 'text' && /^Form\s*\d+/i.test(p.attrs.text || '');

/**
 * A pure-digit <text> primitive within this distance of a terminal is treated
 * as a QET pin-number glyph and split into `terminalLabelsSvg` (see
 * `buildElement`). 20 units cleanly separates the breaker's pin digits
 * (≤ 9 units from their pins) from machine glyphs like the motors' "3"/"1"
 * (≥ 70 units from any terminal).
 */
const TERMINAL_LABEL_RADIUS = 20;

/**
 * Re-space the poles of a multi-pole QET symbol: `from[i]` is the x of pole i
 * in the .elmt, `to[i]` where it should land. Every stroke is QET's own; only
 * the distance between the identical pole drawings changes. Used so that every
 * 3-pole symbol in the library puts its poles at x = −20 / 0 / 20 (the 4-pole
 * ones add the neutral at 40) — then a breaker, contactor and overload stacked
 * at the same x connect with straight wires.
 *
 * A primitive narrower than the pole pitch (a blade, a fuse body, a pin digit)
 * moves with the pole its centre is nearest to. A wider one (the coupling
 * line, the RCD's toroid) spans poles: each of its x coordinates moves with
 * the pole nearest to it, so it stretches to the new spacing.
 *
 * `{ linesSpan: true }` treats every line as spanning, however short: for a
 * drawing whose outline is cut into one segment per gap between two pins
 * (QET's PLC cards), where each segment has to shrink with its gap rather
 * than move whole.
 */
function repitch(from, to, { linesSpan = false } = {}) {
  const pitch = Math.min(...from.slice(1).map((x, i) => Math.abs(x - from[i])));
  const shiftAt = (x) => {
    const d = from.map((p) => Math.abs(x - p));
    const best = Math.min(...d);
    const hits = d.filter((v) => Math.abs(v - best) < 1e-9).length;
    if (hits > 1) throw new Error(`repitch: x=${x} is equidistant from two poles`);
    const i = d.indexOf(best);
    return to[i] - from[i];
  };
  const mv = (v, dx) => String(+(+v + dx).toFixed(3));
  return (p) => {
    const a = p.attrs;
    const xs = [];
    if (p.tag === 'line') xs.push(+a.x1, +a.x2);
    else if (p.tag === 'rect' || p.tag === 'ellipse' || p.tag === 'arc') xs.push(+a.x, +a.x + +a.width);
    else if (p.tag === 'polygon' || p.tag === 'polyline') {
      for (let i = 1; a[`x${i}`] !== undefined; i++) xs.push(+a[`x${i}`]);
    } else if (p.tag === 'text') xs.push(+a.x);
    if (!xs.length) return p;
    const lo = Math.min(...xs), hi = Math.max(...xs);
    const unit = hi - lo < pitch && !(linesSpan && p.tag === 'line') ? shiftAt((lo + hi) / 2) : null;
    const at = (x) => (unit !== null ? unit : shiftAt(x));
    const out = { ...a };
    if (p.tag === 'line') {
      out.x1 = mv(a.x1, at(+a.x1));
      out.x2 = mv(a.x2, at(+a.x2));
    } else if (p.tag === 'rect' || p.tag === 'ellipse' || p.tag === 'arc') {
      const l = +a.x + at(+a.x), r = +a.x + +a.width + at(+a.x + +a.width);
      out.x = String(+l.toFixed(3));
      out.width = String(+(r - l).toFixed(3));
    } else if (p.tag === 'text') {
      out.x = mv(a.x, at(+a.x));
    } else {
      for (let i = 1; a[`x${i}`] !== undefined; i++) out[`x${i}`] = mv(a[`x${i}`], at(+a[`x${i}`]));
    }
    return { ...p, attrs: out };
  };
}

/** Text primitives whose whole content matches `re` (QET pin-name glyphs). */
const textMatching = (re) => (p) => p.tag === 'text' && re.test((p.attrs.text || '').trim());

/**
 * Terminals of a 3-pole symbol with poles at x = −20 / 0 / 20: ids t1…t6 are
 * the pin numbers (1/3/5 on the line side at `top`, 2/4/6 at `bottom`).
 */
function threePole(top, bottom) {
  return [-20, 0, 20].flatMap((x, i) => [
    { id: `t${2 * i + 1}`, x, y: top, orientation: 'n', label: String(2 * i + 1) },
    { id: `t${2 * i + 2}`, x, y: bottom, orientation: 's', label: String(2 * i + 2) },
  ]);
}

/** The neutral pole of a 4-pole / 1P+N device: N in, N out. */
function neutralPole(x, top, bottom) {
  return [
    { id: 't_n1', x, y: top, orientation: 'n', label: 'N' },
    { id: 't_n2', x, y: bottom, orientation: 's', label: 'N' },
  ];
}

/** A miniature / moulded-case breaker's trip characteristic (IEC 60898-1
 *  B, C, D; IEC 60947-2 K, Z). Printed with the rating as one marking: C16. */
const TRIP_CURVE = {
  name: 'tripCurve',
  label: '脱扣曲线',
  type: 'string',
  options: ['B', 'C', 'D', 'K', 'Z'],
  prefixes: 'In',
  showOnCanvas: true,
};

/**
 * Ratings added after drawings were already in the field, by name. All of them
 * are `showOnCanvas: 'listed'`: printed only when the device says so itself
 * (`Element.labelParams`), so a value an older file happens to carry under the
 * same name does not turn up on a finished drawing. See `LibraryParamField`
 * for `format`, `ansi`, `standard`, `oneUnit` and `autoUnit`, and for the rule
 * which of `ansi` and `standard` a rating takes.
 */
const R = {
  // IEC 60755: what kinds of residual current it sees. "30mA A" on an IEC
  // drawing; UL knows no such types.
  rcdType: { name: 'rcdType', label: '漏电类型', type: 'string', options: ['AC', 'A', 'F', 'B'], showOnCanvas: 'listed', format: 'Type {}', follows: 'IDn', ansi: { follows: '' } },
  In: { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: 'listed' },
  // Motors: the full-load current of the NEC tables and the nameplate.
  InMotor: { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: 'listed', ansi: { format: '{} FLA' } },
  P: { name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: 'listed' },
  // NEMA MG 1 motors are rated in horsepower.
  hp: { name: 'hp', label: '马力', type: 'number', unit: 'HP', showOnCanvas: 'listed', standard: 'ansi' },
  S: { name: 'S', label: '容量', type: 'number', unit: 'MVA', showOnCanvas: 'listed' },
  Skva: { name: 'S', label: '容量', type: 'number', unit: 'kVA', showOnCanvas: 'listed', autoUnit: true },
  Un: { name: 'Un', label: '额定电压', type: 'number', unit: 'kV', showOnCanvas: 'listed', ansi: { autoUnit: true } },
  cosphi: { name: 'cosphi', label: '功率因数', type: 'number', showOnCanvas: 'listed', format: 'cosφ={}', ansi: { format: '{}PF' } },
  poles: { name: 'poles', label: '极数', type: 'number', unit: 'P', showOnCanvas: 'listed' },
  // Which phase a single-phase circuit is on: L1, L2, L3, or as the busbar names
  // them. The circuit's protective device has it.
  phase: { name: 'phase', label: '相', type: 'string', showOnCanvas: 'listed' },
  // Share of the connected load that runs at the same time; absent: all of it.
  demand: { name: 'demand', label: '同时系数', type: 'number', showOnCanvas: 'listed', format: 'Ks={}', ansi: { format: 'DF={}' } },
  // Share of its rated power a load takes; absent: all of it. Multiplies with
  // that of the busbar, for what is added up above the circuit.
  loadDemand: { name: 'demand', label: '需要系数', type: 'number', showOnCanvas: 'listed', format: 'Kd={}', ansi: { format: 'DF={}' } },
  ratio: { name: 'ratio', label: '变比', type: 'string', showOnCanvas: 'listed' },
  // IEC 60909-0: S"k and I"k.
  Sk: { name: 'Sk', label: '短路容量', type: 'number', unit: 'MVA', oneUnit: true, showOnCanvas: 'listed', format: 'Sk={}', ansi: { format: '{}sc' } },
  Isc: { name: 'Isc', label: '短路电流', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: 'Ik={}', ansi: { format: 'Isc={}' } },
  // IEC 61439-1 Icw is a withstand for a time, 1 s as a rule; the SCCR of a UL
  // assembly is found another way (UL 508A Supplement SB, UL 891).
  Icw: { name: 'Icw', label: '短时耐受电流 (Icw)', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: 'Icw={}', standard: 'iec' },
  SCCR: { name: 'SCCR', label: '短路电流额定值 (SCCR)', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: '{} SCCR', standard: 'ansi' },
  // IEC 60076-1; %Z on an ANSI nameplate (IEEE C57.12.00).
  uk: { name: 'uk', label: '阻抗电压', type: 'number', unit: '%', showOnCanvas: 'listed', format: 'uk={}', ansi: { format: '{}Z' } },
  Uk12: { name: 'Uk12', label: '阻抗电压 高-中', type: 'number', unit: '%', showOnCanvas: 'listed', format: 'uk12={}', ansi: { format: '{}Z H-X' } },
  Uk13: { name: 'Uk13', label: '阻抗电压 高-低', type: 'number', unit: '%', showOnCanvas: 'listed', format: 'uk13={}', ansi: { format: '{}Z H-Y' } },
  Uk23: { name: 'Uk23', label: '阻抗电压 中-低', type: 'number', unit: '%', showOnCanvas: 'listed', format: 'uk23={}', ansi: { format: '{}Z X-Y' } },
  vectorGroup: { name: 'vectorGroup', label: '联结组别', type: 'string', showOnCanvas: 'listed' },
  accuracy: { name: 'accuracy', label: '准确级', type: 'string', showOnCanvas: 'listed' },
  burden: { name: 'burden', label: '额定负荷', type: 'number', unit: 'VA', oneUnit: true, showOnCanvas: 'listed', standard: 'iec' },
  // A designation, not a number: B-0.5, W, ZZ (IEEE C57.13).
  ansiBurden: { name: 'ansiBurden', label: '负荷代号', type: 'string', showOnCanvas: 'listed', standard: 'ansi' },
  Icn: { name: 'Icn', label: '分断能力', type: 'number', unit: 'kA', showOnCanvas: 'listed' },
  Icu: { name: 'Icu', label: '分断能力', type: 'number', unit: 'kA', showOnCanvas: 'listed' },
  // What the breaker is built for, beside what it is set to: Inm, or 400AF.
  frame: { name: 'frame', label: '壳架电流', type: 'number', unit: 'A', showOnCanvas: 'listed', format: 'Frame {}', ansi: { format: '{}F' } },
  // gG, aM (IEC 60269) and class J, L, RK1 (UL 248) are different fuses.
  fuseClass: { name: 'fuseClass', label: '熔断体类别', type: 'string', showOnCanvas: 'listed', standard: 'iec' },
  ulFuseClass: { name: 'ulFuseClass', label: '熔断器等级 (UL)', type: 'string', showOnCanvas: 'listed', format: 'Class {}', standard: 'ansi' },
  // AC-3 (IEC 60947-4-1) and the NEMA size are two different ratings.
  category: { name: 'category', label: '使用类别', type: 'string', showOnCanvas: 'listed', standard: 'iec' },
  nemaSize: { name: 'nemaSize', label: 'NEMA 规格', type: 'string', showOnCanvas: 'listed', standard: 'ansi', format: 'Size {}' },
  // Uc of a coil: IEC 60947-4-1, rated control circuit voltage.
  Uc: { name: 'Uc', label: '线圈电压', type: 'string', showOnCanvas: 'listed' },
  // What the device has besides its coil: "2NO+2NC", and by what name it is bought.
  model: { name: 'model', label: '型号', type: 'string' },
  contacts: { name: 'contacts', label: '辅助触点', type: 'string' },
  Ir: { name: 'Ir', label: '整定电流', type: 'string', unit: 'A', showOnCanvas: 'listed' },
};

/** Surge protective devices (IEC 61643-11, UL 1449) and arresters above 1 kV
 *  (IEC 60099-4, IEEE C62.11): one symbol, so one set. The two families are
 *  tested differently almost throughout, down to what "type 1" says; only the
 *  nominal discharge current goes by one name in both. `Inom` and not `In`,
 *  which is a rated current in amps everywhere else. */
const SURGE = [
  { name: 'spdType', label: '试验类别 (IEC)', type: 'string', options: ['1', '1+2', '2', '3'], showOnCanvas: 'listed', format: 'T{}', standard: 'iec' },
  { name: 'ulType', label: '类型 (UL 1449)', type: 'string', options: ['1', '2', '3'], showOnCanvas: 'listed', format: 'Type {}', standard: 'ansi' },
  { name: 'Ur', label: '额定电压 (Ur)', type: 'number', unit: 'kV', showOnCanvas: 'listed', format: 'Ur={}', standard: 'iec' },
  { name: 'dutyVoltage', label: '工作循环电压', type: 'number', unit: 'kV', showOnCanvas: 'listed', format: '{} duty cycle', standard: 'ansi' },
  { name: 'Uc', label: '持续运行电压 (Uc)', type: 'number', unit: 'V', autoUnit: true, showOnCanvas: 'listed', format: 'Uc={}', standard: 'iec' },
  { name: 'MCOV', label: '最大持续工作电压 (MCOV)', type: 'number', unit: 'V', autoUnit: true, showOnCanvas: 'listed', format: 'MCOV={}', standard: 'ansi' },
  { name: 'Inom', label: '标称放电电流 (In)', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: 'In={}' },
  { name: 'Imax', label: '最大放电电流 (Imax)', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: 'Imax={}', standard: 'iec' },
  { name: 'surgePerPhase', label: '每相浪涌电流', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: '{}/phase', standard: 'ansi' },
  { name: 'Iimp', label: '冲击电流 (Iimp)', type: 'number', unit: 'kA', showOnCanvas: 'listed', format: 'Iimp={}', standard: 'iec' },
  { name: 'Up', label: '电压保护水平 (Up)', type: 'number', unit: 'kV', showOnCanvas: 'listed', format: 'Up={}', standard: 'iec' },
  { name: 'VPR', label: '电压保护额定值 (VPR)', type: 'number', unit: 'V', showOnCanvas: 'listed', format: 'VPR={}', standard: 'ansi' },
  R.SCCR,
];

/** Lead strokes for a source that stops its artwork short of the terminal. */
const lead = (x, y1, y2) => ({
  tag: 'line',
  attrs: { x1: String(x), y1: String(y1), x2: String(x), y2: String(y2), style: 'line-style:normal;line-weight:normal;filling:none;color:black' },
});

const MANIFEST = [
  // ---- 母线 / 接线 ----
  {
    id: 'busbar',
    name: '母线段',
    category: 'busbar',
    description: '可拉伸单母线段，多设备挂接',
    source: {
      kind: 'inline',
      svg:
        '<line x1="-40" y1="0" x2="40" y2="0" stroke="black" stroke-width="3" stroke-linecap="round" fill="none"/>',
      bbox: { x1: -40, y1: -2, x2: 40, y2: 2 },
    },
    // Single virtual `tap` terminal — the data model special-cases bus
    // multi-attach via this name. Do NOT split into t_left/t_right.
    terminals: [{ id: 'tap', x: 0, y: 0, orientation: 'n' }],
    stretchable: { axis: 'x', minLength: 20, naturalSpan: 80 },
    params: [
      { name: 'Un', label: '额定电压', type: 'number', unit: 'kV', showOnCanvas: true, ansi: { autoUnit: true } },
      R.In, R.Icw, R.SCCR, R.demand,
    ],
    label: { x: 0, y: -6, anchor: 'middle' },
  },
  // Busbar trunking system (busduct / busway) — IEC 60617-11-17. Unlike
  // `busbar`, which is a Bus (a hyperedge node that many devices tap), a
  // busduct run is a two-port CONDUCTOR you put in series, so it is a normal
  // element with `t_left` / `t_right`. Both entries keep QET's horizontal
  // axis: it matches `busbar` and puts the tap-off below the run, which is
  // where the loads hang.
  //
  // Only the two symbols QET draws centred on the origin are imported. The
  // elbow (11-17-04) and tee (11-17-05) have their origin at a corner of the
  // run, so canvas rotation — which pivots about the origin — would swing
  // them clear off their own footprint. They need a `translate` option in
  // this script before they can be added.
  {
    id: 'busduct',
    name: '母线槽',
    category: 'busbar',
    description: '封闭式母线槽直线段（IEC 60617-11-17）',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_11/en_60617_11_17/en_60617_11_17_01.elmt' },
    terminals: [
      { id: 't_left', x: -20, y: 0, orientation: 'w' },
      { id: 't_right', x: 20, y: 0, orientation: 'e' },
    ],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      { name: 'Un', label: '额定电压', type: 'number', unit: 'V', showOnCanvas: true },
    ],
    label: { x: 0, y: -8, anchor: 'middle' },
  },
  {
    id: 'busduct-tap',
    name: '母线槽插接段',
    category: 'busbar',
    description: '带固定插接口的母线槽段，插接口向下引出',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_11/en_60617_11_17/en_60617_11_17_24.elmt' },
    // QET declares only the two run ends; the tap-off stub (the short line
    // dropping out of the circle down to y=20) carries no terminal of its own.
    terminals: [
      { id: 't_left', x: -40, y: 0, orientation: 'w' },
      { id: 't_right', x: 40, y: 0, orientation: 'e' },
      { id: 't_tap', x: 0, y: 20, orientation: 's' },
    ],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      { name: 'Itap', label: '插接口电流', type: 'number', unit: 'A', showOnCanvas: true },
    ],
    label: { x: 0, y: -8, anchor: 'middle' },
  },
  {
    id: 'earth',
    name: '接地',
    category: 'busbar',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_02/en_60617_02_15/en_60617_02_15_01.elmt' },
  },

  // ---- 开关 ----
  {
    id: 'breaker',
    name: '断路器 (QF)',
    category: 'switching',
    // Pin designations matching QET's own "1"/"2" glyphs, so a circuit
    // diagram (which prints labels instead of the glyph layer) still shows them.
    terminalLabels: { t1: '1', t2: '2' },
    source: { kind: 'elmt', path: '11_singlepole/200_fuses_protective_gears/11_circuit_breakers/disjoncteur1.elmt' },
    // ANSI drawing: the square. Traced off IEEE Std 315-1975 §9.4.4 at 300 dpi
    // — the figure measures a true square of 101 px with 67 px of lead above
    // and below (lead ≈ 0.66 × side), and the lead enters dead centre. Scaled
    // into this entry's frame (terminals at y = ∓20) that is an 18-unit square
    // with 11 units of lead, i.e. 0.61 — the same symbol, one raster pixel of
    // rounding apart. The clause's own note says it may be used on a power
    // diagram with no further identification, which is exactly this use.
    ansi: {
      clause: '9.4.4',
      title: 'Circuit breaker, other than covered by symbol 9.4.1',
      svg:
        '<line x1="0" y1="-20" x2="0" y2="-9" fill="none" stroke="black" stroke-width="1"/>' +
        '<rect x="-9" y="-9" width="18" height="18" fill="none" stroke="black" stroke-width="1"/>' +
        '<line x1="0" y1="9" x2="0" y2="20" fill="none" stroke="black" stroke-width="1"/>',
      bbox: { x1: -9, y1: -20, x2: 9, y2: 20 },
      // The IEC drawing is a thin blade, so its label sits at x=6 — inside the
      // ANSI square. Push it clear of the box.
      label: { x: 12, y: -2, anchor: 'start' },
    },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    // No defaults: a value equal to the default is dropped by the property
    // panel and would never reach the canvas, and no rating is right for
    // every breaker.
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      TRIP_CURVE,
      { name: 'poles', label: '极数', type: 'number', unit: 'P', showOnCanvas: true },
      { name: 'Icu', label: '分断能力', type: 'number', unit: 'kA', showOnCanvas: true },
      R.frame, R.phase,
    ],
    label: { x: 6, y: -2, anchor: 'start' },
    // QET ships the "1"/"2" pin numbers at font-size 4 — bump for legibility.
    textFontSize: 6,
  },
  {
    id: 'disconnector',
    name: '隔离开关 (QS)',
    category: 'switching',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_13/en_60617_07_13_06.elmt' },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
    ],
    label: { x: 6, y: -10, anchor: 'start' },
  },
  {
    id: 'earthing-switch',
    name: '接地刀闸 (QE)',
    category: 'switching',
    description: '隔离开关 + 接地连接，单端口',
    state: [{ name: 'open', type: 'boolean', default: true, label: '断开' }],
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="-12" x2="-9" y2="9" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-3" y1="-12" x2="3" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-10" y1="14" x2="10" y2="14" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-7" y1="19" x2="7" y2="19" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-4" y1="24" x2="4" y2="24" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-1.5" y1="29" x2="1.5" y2="29" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -10, y1: -30, x2: 10, y2: 30 },
    },
    terminals: [{ id: 't_top', x: 0, y: -30, orientation: 'n' }],
    label: { x: 12, y: -8, anchor: 'start' },
  },
  {
    id: 'load-switch',
    name: '负荷开关',
    category: 'switching',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_13/en_60617_07_13_08.elmt' },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [R.In],
  },
  {
    id: 'fuse',
    name: '熔断器 (FU)',
    category: 'switching',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_21/en_60617_07_21_01.elmt' },
    // QET source lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -30, orientation: 'n' },
      { id: 't2', x: 0, y: 30, orientation: 's' },
    ],
    // ANSI drawing: the S. Traced off IEEE Std 315-1975 §9.1.1, third
    // alternate (the rectangle forms above it in that clause are the ones the
    // standard marks IEC — they are what this entry already draws). Measured
    // at 300 dpi the S is 67 px tall and 27 px wide (2.5 : 1), upper half
    // bowing right and lower half left, with 43 px and 37 px of lead. Scaled
    // into this entry's frame (terminals at y = ∓30): a 28-unit S, 12 wide
    // (2.3 : 1), 16 units of lead each end.
    ansi: {
      clause: '9.1.1',
      title: 'Fuse (one-time thermal current-overload device), general',
      svg:
        '<line x1="0" y1="-30" x2="0" y2="-14" fill="none" stroke="black" stroke-width="1"/>' +
        '<path d="M 0 -14 A 6 7 0 0 1 0 0 A 6 7 0 0 0 0 14" fill="none" stroke="black" stroke-width="1"/>' +
        '<line x1="0" y1="14" x2="0" y2="30" fill="none" stroke="black" stroke-width="1"/>',
      bbox: { x1: -6, y1: -30, x2: 6, y2: 30 },
      label: { x: 9, y: -2, anchor: 'start' },
    },
    state: [{ name: 'blown', type: 'boolean', default: false, label: '熔断' }],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      R.fuseClass, R.ulFuseClass, R.Icn, R.phase,
    ],
    label: { x: 7, y: -2, anchor: 'start' },
  },

  // ---- 变压器 ----
  {
    id: 'transformer-2w',
    auxTerminals: { n: [0, -50] },
    name: '双绕组变压器',
    category: 'transformer',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_01.elmt' },
    dropPrimitive: dropFormLabel,
    // QET source lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: -30, y: -140, orientation: 'n' },
      { id: 't2', x: -30, y: 0, orientation: 's' },
    ],
    params: [
      { name: 'S', label: '容量', type: 'number', unit: 'MVA', showOnCanvas: true },
      { name: 'ratio', label: '变比', type: 'string', showOnCanvas: true },
      R.uk, R.vectorGroup,
    ],
    label: { x: 4, y: -68, anchor: 'start' },
  },
  {
    id: 'transformer-3w',
    name: '三绕组变压器',
    category: 'transformer',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_04.elmt' },
    dropPrimitive: dropFormLabel,
    // QET ships only the high-side terminal; add the two low-side terminals.
    extraTerminals: [
      { id: 't_low_left', x: -50, y: 0, orientation: 's' },
      { id: 't_low_right', x: 0, y: 0, orientation: 's' },
    ],
    label: { x: 4, y: -64, anchor: 'start' },
    params: [R.S, R.ratio, R.Uk12, R.Uk13, R.Uk23, R.vectorGroup],
  },
  {
    id: 'autotransformer',
    name: '自耦变压器',
    category: 'transformer',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_06.elmt' },
    dropPrimitive: dropFormLabel,
    extraTerminals: [{ id: 't_bottom', x: -30, y: 20, orientation: 's' }],
    params: [R.S, R.ratio, R.uk],
  },

  // ---- 互感器 ----
  {
    id: 'ct',
    name: '电流互感器 (CT)',
    category: 'instrument-transformer',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_10.elmt' },
    dropPrimitive: dropFormLabel,
    // QET source lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: -30, y: -60, orientation: 'n' },
      { id: 't2', x: -30, y: 0, orientation: 's' },
    ],
    params: [R.ratio, R.accuracy, R.burden, R.ansiBurden],
  },
  {
    id: 'pt',
    name: '电压互感器 (PT)',
    category: 'instrument-transformer',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_13/en_60617_06_13_01A.elmt' },
    dropPrimitive: dropFormLabel,
    // QET source lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 71, orientation: 's' },
    ],
    params: [R.ratio, R.accuracy, R.burden, R.ansiBurden],
  },

  // ---- 电源 ----
  {
    id: 'generator',
    auxTerminals: { pe: [0, -20], n: [-40, -20] },
    name: '发电机 (G)',
    category: 'source',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_16/en_60617_06_16_01.elmt' },
    extraTerminals: [{ id: 't_bottom', x: -20, y: 0, orientation: 's' }],
    textFontSize: 14,
    params: [R.Skva, R.P, R.Un, R.cosphi],
  },
  {
    id: 'grid-source',
    name: '系统电源',
    category: 'source',
    description: '无穷大母线 / 外部电网',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: {
      kind: 'inline',
      svg: [
        '<circle cx="0" cy="-15" r="14" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="-12" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="14">~</text>',
        '<line x1="0" y1="-1" x2="0" y2="20" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -14, y1: -29, x2: 14, y2: 20 },
    },
    terminals: [{ id: 't_bottom', x: 0, y: 20, orientation: 's' }],
    params: [R.Un, R.Sk, R.Isc],
  },
  {
    id: 'battery',
    terminalCurrents: { t_left: 'dc', t_right: 'dc' },
    name: '电池储能',
    category: 'storage',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_15/en_60617_06_15_01.elmt' },
    extraTerminals: [
      { id: 't_left', x: -10, y: 0, orientation: 'w' },
      { id: 't_right', x: 15, y: 0, orientation: 'e' },
    ],
    params: [{ name: 'E', label: '容量', type: 'number', unit: 'kWh' }],
  },

  // ---- 负荷 / 电机 ----
  {
    id: 'sync-motor',
    name: '同步电动机',
    category: 'load',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_07/en_60617_06_07_02.elmt' },
    textFontSize: 14,
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.hp, R.InMotor, R.loadDemand],
  },
  {
    id: 'async-motor',
    name: '异步电动机',
    category: 'load',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_08/en_60617_06_08_01.elmt' },
    textFontSize: 14,
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.hp, R.InMotor, R.loadDemand],
  },
  {
    id: 'luminaire',
    name: '灯具 / 照明负荷',
    category: 'load',
    description:
      '照明负荷（IEC 60617 荧光灯具通用符号）。区别于 indicator-light：那是面板信号灯，这是回路末端的照明负荷。',
    // IEC 60617-11-15-04 "Luminaire, general symbol". Chapter 11 is the
    // architectural-installation set, which is where a lighting LOAD lives.
    // Chapter 08's lamp is already used by `indicator-light` (a signalling
    // device), so reusing it here would render a lighting circuit and a panel
    // pilot lamp identically.
    source: {
      kind: 'elmt',
      path: '91_en_60617/en_60617_11/en_60617_11_15/en_60617_11_15_04.elmt',
    },
    // QET draws the tube from x −20 to x 30, i.e. centred on x=5, not on the
    // symbol axis. Shift the authentic geometry 5 units left so the tube is
    // centred on x=0. This is a pure translation of the standard symbol, not a
    // redrawing of it. Without it we would have to choose between an off-axis
    // pin (every luminaire in a column then trips the W101 jogged-wire
    // diagnostic) and a tube that hangs visibly to one side of its feeder.
    transformPrimitive: (p) =>
      p.tag === 'line'
        ? {
            ...p,
            attrs: {
              ...p.attrs,
              x1: String(+p.attrs.x1 - 5),
              x2: String(+p.attrs.x2 - 5),
            },
          }
        : p,
    // QET ships this symbol with no terminals. A lighting load takes its feeder
    // from above, so it gets a single top terminal like `load` / `ev-charger`.
    // The glyph is a bare tube with no lead stub, so the terminal sits ON the
    // tube line rather than above it — otherwise the incoming wire would stop
    // in empty space.
    extraTerminals: [{ id: 't_top', x: 0, y: 0, orientation: 'n' }],
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.loadDemand],
  },
  {
    id: 'load',
    auxTerminals: { pe: [6, 10], n: [-6, 10] },
    name: '负荷',
    category: 'load',
    description: '抽象负荷（电流流出箭头）',
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-20" x2="0" y2="10" stroke="black" stroke-width="1" fill="none"/>',
        '<polygon points="-6,10 6,10 0,22" fill="black" stroke="black" stroke-width="1"/>',
      ].join(''),
      bbox: { x1: -6, y1: -20, x2: 6, y2: 22 },
    },
    terminals: [{ id: 't_top', x: 0, y: -20, orientation: 'n' }],
    params: [
      { name: 'P', label: '有功功率', type: 'number', unit: 'MW', showOnCanvas: true },
      { name: 'cosphi', label: '功率因数', type: 'number' },
      R.loadDemand,
    ],
    label: { x: 6, y: 0, anchor: 'start' },
  },

  // ---- 无功 / 保护 ----
  {
    id: 'shunt-reactor',
    name: '并联电抗器',
    category: 'compensation',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_08.elmt' },
    dropPrimitive: dropFormLabel,
    extraTerminals: [{ id: 't_bottom', x: -30, y: 20, orientation: 's' }],
  },
  {
    id: 'series-reactor',
    name: '串联电抗器',
    category: 'compensation',
    description: '与并联电抗器同符号；通过用法区分。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_09/en_60617_06_09_08.elmt' },
    dropPrimitive: dropFormLabel,
    extraTerminals: [{ id: 't_bottom', x: -30, y: 20, orientation: 's' }],
  },
  {
    id: 'shunt-capacitor',
    name: '并联电容器',
    category: 'compensation',
    source: { kind: 'elmt', path: '11_singlepole/395_electronics_semiconductors/20_capacitors/capacite.elmt' },
    extraTerminals: [{ id: 't_bottom', x: 0, y: 2, orientation: 's' }],
    params: [
      { name: 'Q', label: '无功容量', type: 'number', unit: 'Mvar' },
      { name: 'stages', label: '分组数', type: 'number' },
    ],
  },
  {
    id: 'arrester',
    name: '避雷器 (FBL)',
    category: 'protection',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_22/en_60617_07_22_03.elmt' },
    params: [...SURGE],
  },

  // ---- 中性点接地 (变压器中性点接地方式) ----
  {
    id: 'grounding-transformer',
    name: '接地变 (Z形)',
    category: 'grounding',
    description: '星-曲折接线变压器，中性点接地用',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_10/en_60617_06_10_15.elmt' },
    dropPrimitive: dropFormLabel,
    // QET source lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: -30, y: -150, orientation: 'n' },
      { id: 't2', x: -30, y: 10, orientation: 's' },
    ],
  },
  {
    id: 'ngr',
    name: '中性点电阻 (NGR)',
    category: 'grounding',
    description: '小电阻接地：连接变压器中性点到地',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-15" fill="none" stroke="black" stroke-width="1"/>',
        '<rect x="-6" y="-15" width="12" height="22" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="0" y1="7" x2="0" y2="15" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-10" y1="15" x2="10" y2="15" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-7" y1="19" x2="7" y2="19" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-4" y1="23" x2="4" y2="23" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-1.5" y1="27" x2="1.5" y2="27" fill="none" stroke="black" stroke-width="1"/>',
      ].join(''),
      bbox: { x1: -10, y1: -30, x2: 10, y2: 28 },
    },
    terminals: [{ id: 't_top', x: 0, y: -30, orientation: 'n' }],
    params: [{ name: 'R', label: '电阻', type: 'number', unit: 'Ω' }],
  },
  {
    id: 'arc-suppression-coil',
    name: '消弧线圈',
    category: 'grounding',
    description: '中性点谐振接地：电感线圈连接到地',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-12" fill="none" stroke="black" stroke-width="1"/>',
        // three stacked semicircular bumps (IEC inductor)
        '<path d="M 0 -12 A 4 4 0 0 1 0 -4 A 4 4 0 0 1 0 4 A 4 4 0 0 1 0 12" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="0" y1="12" x2="0" y2="20" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-10" y1="20" x2="10" y2="20" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-7" y1="24" x2="7" y2="24" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-4" y1="28" x2="4" y2="28" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-1.5" y1="32" x2="1.5" y2="32" fill="none" stroke="black" stroke-width="1"/>',
      ].join(''),
      bbox: { x1: -10, y1: -30, x2: 10, y2: 33 },
    },
    terminals: [{ id: 't_top', x: 0, y: -30, orientation: 'n' }],
  },

  {
    id: 'panelboard',
    auxTerminals: { pe: [0, -30], n: [-50, -30] },
    name: '配电箱',
    category: 'load',
    description: '配电箱 / 负荷中心（IEC 60617 分配中心符号）：顶部进线，底部分路示意',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_11/en_60617_11_12/en_60617_11_12_07.elmt' },
    // QET draws this distribution centre incoming-at-bottom / ways-on-top —
    // upside down for a load, which takes its feeder from above (the load
    // convention is a TOP terminal, orientation 'n'; cf. `load`, `ev-charger`).
    // Flip it vertically so the incoming feeder is at the top and the (still
    // decorative — too tight to wire at QET's 10-unit pitch) way-stubs sit at
    // the bottom. extraTerminals are in the un-flipped source frame; the flip
    // moves t_in to the top and its orientation s→n (see `applyTransform`).
    transform: { flipV: true },
    extraTerminals: [{ id: 't_in', x: -25, y: 0, orientation: 's' }],
    // A board has to show a name AND a rating. With no params it could show
    // only `name`, so users named the element after its rating ("63A") and put
    // the board name in a floating text annotation next to it — 129 instances
    // of that exact pattern in the 2026-08-04 diagram sweep. No defaults:
    // no incoming rating or way count is right for most boards.
    // `ways` deliberately omitted: the measured workaround is about showing a
    // name and a rating together, and a bare "12" on the canvas reads as
    // nothing in particular. Add it when something actually asks for it.
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
    ],
  },
  // ---- 新能源 / 电力电子 ----
  {
    id: 'pv',
    terminalCurrents: { t_dc: 'dc' },
    auxTerminals: { pe: [50, 10] },
    name: '光伏组件',
    category: 'renewable',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_18/en_60617_06_18_06.elmt' },
    // QET symbol has no terminals. PV is a source: feed its DC out the BOTTOM
    // (orientation 's') like every other generator (grid-source, generator,
    // wind-turbine) so it wires straight down into a combiner/inverter below.
    // The old right-edge pin (x:50, 'e') was off-axis and horizontal, forcing
    // layouts to shift downstream symbols +50x to avoid a jog. x:0 sits on the
    // panel box's bottom edge (box spans x:-10..50) and on the symbol axis.
    extraTerminals: [{ id: 't_dc', x: 0, y: 40, orientation: 's' }],
    textFontSize: 14,
  },
  {
    id: 'wind-turbine',
    name: '风力发电机',
    category: 'renewable',
    description: '风机：发电机 + 三叶轮标记',
    source: {
      kind: 'inline',
      svg: [
        // generator circle
        '<circle cx="0" cy="0" r="20" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="4" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="16">G</text>',
        // three-blade rotor (60° spaced lines from hub on top)
        '<line x1="0" y1="-20" x2="0" y2="-32" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="0" y1="-32" x2="-10" y2="-39" fill="none" stroke="black" stroke-width="1.5"/>',
        '<line x1="0" y1="-32" x2="10" y2="-39" fill="none" stroke="black" stroke-width="1.5"/>',
        '<line x1="0" y1="-32" x2="0" y2="-44" fill="none" stroke="black" stroke-width="1.5"/>',
      ].join(''),
      bbox: { x1: -20, y1: -44, x2: 20, y2: 20 },
    },
    terminals: [{ id: 't_bottom', x: 0, y: 20, orientation: 's' }],
  },
  {
    id: 'rectifier',
    terminalCurrents: { t_ac: 'ac', t_dc: 'dc' },
    name: '整流器 (AC→DC)',
    category: 'renewable',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_14/en_60617_06_14_03.elmt' },
    extraTerminals: [
      { id: 't_ac', x: -20, y: -40, orientation: 'n' },
      { id: 't_dc', x: -20, y: 0, orientation: 's' },
    ],
  },
  {
    id: 'inverter',
    terminalCurrents: { t_dc: 'dc', t_ac: 'ac' },
    auxTerminals: { pe: [0, -20], n: [-40, -20] },
    name: '逆变器 (DC→AC)',
    category: 'renewable',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_14/en_60617_06_14_05.elmt' },
    // QET draws this inverter DC-top / AC-bottom — opposite to the AC-top /
    // DC-bottom convention every other converter follows (rectifier,
    // converter-bidir, power-supply). Flip it vertically so it matches.
    // extraTerminals are in the un-flipped source frame; the flip moves them.
    transform: { flipV: true },
    extraTerminals: [
      { id: 't_dc', x: -20, y: -40, orientation: 'n' },
      { id: 't_ac', x: -20, y: 0, orientation: 's' },
    ],
    // Rated AC output. Its own key (not `P`) on purpose: inverters had no
    // params before, so drawings may carry free-form keys of any name here,
    // and a key that was never defined is the only one that can start showing
    // on the label without changing what an existing drawing displays. MW so
    // the label scales: 0.005 -> "5kW", 2.5 -> "2.5MW".
    params: [{ name: 'Prated', label: '额定功率', type: 'number', unit: 'MW', showOnCanvas: true }],
  },
  {
    id: 'converter-bidir',
    terminalCurrents: { t_ac: 'ac', t_dc: 'dc' },
    auxTerminals: { pe: [0, -20], n: [-40, -20] },
    name: '双向变流器 (PCS)',
    category: 'renewable',
    description: '储能变流器：双向 AC ↔ DC',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_14/en_60617_06_14_06.elmt' },
    extraTerminals: [
      { id: 't_ac', x: -20, y: -40, orientation: 'n' },
      { id: 't_dc', x: -20, y: 0, orientation: 's' },
    ],
    params: [{ name: 'S', label: '容量', type: 'number', unit: 'MVA' }],
  },
  {
    id: 'dc-dc-converter',
    terminalCurrents: { t_in: 'dc', t_out: 'dc' },
    name: 'DC/DC 变换器',
    category: 'renewable',
    description: 'DC/DC 变换器 / 直流充电器（IEC 60617）',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_14/en_60617_06_14_02.elmt' },
    // QET symbol has no terminals; DC in on top, DC out on bottom (top→bottom flow).
    extraTerminals: [
      { id: 't_in', x: -20, y: -40, orientation: 'n' },
      { id: 't_out', x: -20, y: 0, orientation: 's' },
    ],
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW' }],
  },
  {
    id: 'mppt',
    terminalCurrents: { t_pv: 'dc', t_bat: 'dc' },
    auxTerminals: { pe: [0, -20] },
    name: 'MPPT 控制器',
    category: 'renewable',
    // No dedicated IEC/QET symbol for an MPPT charge controller — the accepted
    // SLD convention is the DC/DC-converter block (same source as dc-dc-converter),
    // distinguished by name/label. PV in on top, battery/DC-bus out on bottom.
    description: 'MPPT 太阳能充电控制器（DC/DC，最大功率点跟踪）',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_14/en_60617_06_14_02.elmt' },
    extraTerminals: [
      { id: 't_pv', x: -20, y: -40, orientation: 'n' },
      { id: 't_bat', x: -20, y: 0, orientation: 's' },
    ],
    params: [{ name: 'I', label: '额定电流', type: 'number', unit: 'A' }],
  },

  // ---- 保护 / 剩余电流 ----
  {
    id: 'gfci-breaker',
    name: 'GFCI 断路器 (RCBO)',
    category: 'protection',
    description: '剩余电流断路器带过流保护 (UL943 / IEC 61009)。北美 GFCI / 欧洲 RCBO。',
    source: { kind: 'elmt', path: '11_singlepole/200_fuses_protective_gears/50_residual_current_circuit_breaker/rcbo.elmt' },
    // QET source lists bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      TRIP_CURVE,
      { name: 'IDn', label: '剩余动作电流', type: 'number', unit: 'mA', default: 30, showOnCanvas: true },
      R.rcdType, R.Icn, { name: 'poles', label: '极数', type: 'number', unit: 'P', showOnCanvas: 'listed' }, R.phase,
    ],
  },
  {
    id: 'rcd',
    name: '剩余电流装置 (RCD)',
    category: 'protection',
    description: '不带过流保护的剩余电流断路器 (IEC 61008)。',
    source: { kind: 'elmt', path: '11_singlepole/200_fuses_protective_gears/50_residual_current_circuit_breaker/ddr1.elmt' },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      { name: 'poles', label: '极数', type: 'number', unit: 'P', showOnCanvas: true },
      { name: 'IDn', label: '剩余动作电流', type: 'number', unit: 'mA', default: 30, showOnCanvas: true },
      R.rcdType, R.phase,
    ],
  },
  {
    id: 'recloser',
    name: '重合闸 (Recloser)',
    category: 'protection',
    description: '中压自动重合闸开关。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-10" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="0" x2="0" y2="30" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="0" x2="-8" y2="-13" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-2" y1="-8" x2="2" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-2" y1="-12" x2="2" y2="-8" stroke="black" stroke-width="1" fill="none"/>',
        '<path d="M 13 -12 A 7 7 0 1 1 6 -5" fill="none" stroke="black" stroke-width="0.8"/>',
        '<polygon points="4,-7 6,-5 8,-3" fill="black"/>',
        '<text x="14" y="6" font-family="Liberation Sans, Arial, sans-serif" font-size="6" fill="#000000">AR</text>',
      ].join(''),
      bbox: { x1: -10, y1: -30, x2: 22, y2: 30 },
    },
    terminals: [
      { id: 't1', x: 0, y: -30, orientation: 'n' },
      { id: 't2', x: 0, y: 30, orientation: 's' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [R.In],
  },

  // ---- 计量 / 测量 ----
  {
    id: 'energy-meter',
    auxTerminals: { n: [-20, 10] },
    name: '电能表 (Wh)',
    category: 'measurement',
    description: '有功电能表 (kWh) — 服务入口 / 子表。',
    source: { kind: 'elmt', path: '11_singlepole/500_home_installation/40_meters/wattheuremetre_08-04-03_en60617.elmt' },
    // The .elmt puts its terminals 4 units off the frame with nothing between.
    extraPrimitives: [lead(0, -34, -30), lead(0, 30, 34)],
  },
  {
    id: 'voltmeter',
    name: '电压表 (V)',
    category: 'measurement',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_02/en_60617_08_02_01.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'ammeter',
    name: '电流表 (A)',
    category: 'measurement',
    source: {
      kind: 'inline',
      svg: [
        '<ellipse cx="0" cy="-20" rx="20" ry="20" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="-15" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="14">A</text>',
      ].join(''),
      bbox: { x1: -20, y1: -40, x2: 20, y2: 0 },
    },
    terminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'wattmeter',
    name: '功率表 (W)',
    category: 'measurement',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_03/en_60617_08_03_01.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'frequency-meter',
    name: '频率表 (Hz)',
    category: 'measurement',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_02/en_60617_08_02_07.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },

  // ---- 电机控制 ----
  {
    id: 'contactor',
    name: '接触器 (KM)',
    category: 'motor-control',
    description: '主回路接触器, 通常配热继电器和电机使用。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_13/en_60617_07_13_02.elmt' },
    // QET source lists bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    state: [{ name: 'open', type: 'boolean', default: true, label: '断开' }],
    params: [R.In, R.category, R.nemaSize],
  },
  {
    id: 'motor-starter',
    name: '电机启动器',
    category: 'motor-control',
    description: '电机启动器 (IEC 60617 通用符号)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_14/en_60617_07_14_01.elmt' },
    extraTerminals: [
      { id: 't_top', x: 0, y: -25, orientation: 'n' },
      { id: 't_bottom', x: 0, y: 25, orientation: 's' },
    ],
    // The box is drawn without leads; the terminals sit 5 units off it.
    extraPrimitives: [lead(0, -25, -20), lead(0, 20, 25)],
  },
  {
    id: 'thermal-overload',
    name: '热过载继电器',
    category: 'motor-control',
    description: '电机热过载保护继电器, 通常串接在接触器和电机之间。',
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<rect x="-7" y="-15" width="14" height="30" fill="none" stroke="black" stroke-width="1"/>',
        '<polyline points="-4,-10 -1,-5 -4,0 -1,5 -4,10" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="0" y1="15" x2="0" y2="30" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -7, y1: -30, x2: 8, y2: 30 },
    },
    terminals: [
      { id: 't1', x: 0, y: -30, orientation: 'n' },
      { id: 't2', x: 0, y: 30, orientation: 's' },
    ],
    state: [{ name: 'tripped', type: 'boolean', default: false, label: '动作' }],
    params: [R.Ir],
  },
  {
    id: 'vfd',
    terminalCurrents: { t_in: 'ac', t_out: 'ac' },
    name: '变频器 (VFD)',
    category: 'motor-control',
    description: 'Variable Frequency Drive — 异步电动机调速。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-22" y="-20" width="44" height="40" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-22" y1="20" x2="22" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<text x="-15" y="-5" font-family="Liberation Sans, Arial, sans-serif" font-size="9" fill="#000000">~</text>',
        '<text x="6" y="14" font-family="Liberation Sans, Arial, sans-serif" font-size="9" fill="#000000">~f</text>',
        '<line x1="0" y1="-40" x2="0" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="20" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -22, y1: -40, x2: 22, y2: 40 },
    },
    terminals: [
      { id: 't_in', x: 0, y: -40, orientation: 'n' },
      { id: 't_out', x: 0, y: 40, orientation: 's' },
    ],
    params: [R.P, R.hp, R.In],
  },
  {
    id: 'soft-starter',
    terminalCurrents: { t_in: 'ac', t_out: 'ac' },
    name: '软启动器',
    category: 'motor-control',
    description: '电机软启动器 (晶闸管降压启动)。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-20" y="-20" width="40" height="40" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-12" y1="-12" x2="12" y2="12" stroke="black" stroke-width="1" fill="none"/>',
        '<polygon points="4,8 12,12 8,4" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="-12" y="-2" font-family="Liberation Sans, Arial, sans-serif" font-size="6" fill="#000000">SS</text>',
        '<line x1="0" y1="-40" x2="0" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="20" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -20, y1: -40, x2: 20, y2: 40 },
    },
    terminals: [
      { id: 't_in', x: 0, y: -40, orientation: 'n' },
      { id: 't_out', x: 0, y: 40, orientation: 's' },
    ],
    params: [R.P, R.hp, R.In],
  },

  // ---- 切换 / DC ----
  {
    id: 'transfer-switch',
    name: '切换开关 (ATS)',
    category: 'switching',
    description: '双源切换开关 (Automatic / Manual Transfer Switch)。两个电源输入 + 一个负荷输出, 互锁不并联。',
    source: {
      kind: 'inline',
      svg: [
        '<line x1="-15" y1="-30" x2="-15" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="15" y1="-30" x2="15" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<text x="-25" y="-20" font-family="Liberation Sans, Arial, sans-serif" font-size="6" fill="#000000">N</text>',
        '<text x="19" y="-20" font-family="Liberation Sans, Arial, sans-serif" font-size="6" fill="#000000">E</text>',
        '<circle cx="-15" cy="-10" r="1.5" fill="black"/>',
        '<circle cx="15" cy="-10" r="1.5" fill="black"/>',
        '<circle cx="0" cy="6" r="1.5" fill="black"/>',
        '<line x1="-15" y1="-10" x2="0" y2="6" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="15" y1="-10" x2="0" y2="6" stroke="black" stroke-width="0.6" fill="none" stroke-dasharray="2 1.5"/>',
        '<line x1="0" y1="6" x2="0" y2="30" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -25, y1: -30, x2: 22, y2: 30 },
    },
    terminals: [
      { id: 't_normal', x: -15, y: -30, orientation: 'n' },
      { id: 't_emergency', x: 15, y: -30, orientation: 'n' },
      { id: 't_load', x: 0, y: 30, orientation: 's' },
    ],
    state: [
      { name: 'position', type: 'string', default: 'normal', label: '位置 (normal/emergency/off)' },
    ],
    params: [R.In, R.poles],
  },
  {
    id: 'dc-disconnector',
    name: '直流隔离开关',
    category: 'switching',
    description: 'DC isolating switch — 光伏组串 / 储能 直流侧隔离。',
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-30" x2="0" y2="-12" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="0" x2="0" y2="30" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="0" x2="-8" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="6" y1="-4" x2="14" y2="-4" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="6" y1="-1" x2="9" y2="-1" stroke="black" stroke-width="0.8" fill="none"/>',
        '<line x1="11" y1="-1" x2="14" y2="-1" stroke="black" stroke-width="0.8" fill="none"/>',
      ].join(''),
      bbox: { x1: -10, y1: -30, x2: 16, y2: 30 },
    },
    terminals: [
      { id: 't1', x: 0, y: -30, orientation: 'n' },
      { id: 't2', x: 0, y: 30, orientation: 's' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [R.In],
  },
  {
    id: 'dc-combiner',
    terminalCurrents: { t_s1: 'dc', t_s2: 'dc', t_s3: 'dc', t_s4: 'dc', t_dc: 'dc' },
    auxTerminals: { pe: [25, 0] },
    name: '直流汇流箱',
    category: 'renewable',
    description: '光伏组串汇流箱 (4 路输入示例)。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-25" y="-15" width="50" height="30" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-18" y1="-30" x2="-18" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="-6" y1="-30" x2="-6" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="6" y1="-30" x2="6" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="18" y1="-30" x2="18" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="15" x2="0" y2="30" stroke="black" stroke-width="1" fill="none"/>',
        '<text x="-9" y="5" font-family="Liberation Sans, Arial, sans-serif" font-size="7" fill="#000000">DC</text>',
      ].join(''),
      bbox: { x1: -25, y1: -30, x2: 25, y2: 30 },
    },
    terminals: [
      { id: 't_s1', x: -18, y: -30, orientation: 'n' },
      { id: 't_s2', x: -6, y: -30, orientation: 'n' },
      { id: 't_s3', x: 6, y: -30, orientation: 'n' },
      { id: 't_s4', x: 18, y: -30, orientation: 'n' },
      { id: 't_dc', x: 0, y: 30, orientation: 's' },
    ],
  },

  // ---- 充电 ----
  {
    id: 'ev-charger',
    auxTerminals: { pe: [15, 0], n: [-15, 0] },
    name: 'EV 充电桩',
    category: 'load',
    description: '电动汽车充电站 / 充电桩。',
    source: {
      kind: 'inline',
      svg: [
        '<line x1="0" y1="-25" x2="0" y2="-15" stroke="black" stroke-width="1" fill="none"/>',
        '<rect x="-15" y="-15" width="30" height="35" fill="none" stroke="black" stroke-width="1"/>',
        '<rect x="-9" y="-8" width="14" height="6" fill="none" stroke="black" stroke-width="0.8"/>',
        '<rect x="5" y="-7" width="2" height="4" fill="black"/>',
        '<text x="-9" y="13" font-family="Liberation Sans, Arial, sans-serif" font-size="7" fill="#000000">EV</text>',
      ].join(''),
      bbox: { x1: -15, y1: -25, x2: 15, y2: 20 },
    },
    terminals: [{ id: 't_top', x: 0, y: -25, orientation: 'n' }],
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.loadDemand],
  },

  // ---- 无源元件 / 电力电子 ----
  {
    id: 'resistor',
    name: '电阻 (R)',
    category: 'passive',
    description: '通用电阻 / 限流 / 制动电阻。',
    source: { kind: 'elmt', path: '11_singlepole/395_electronics_semiconductors/10_resistors/resistance.elmt' },
    extraTerminals: [{ id: 't2', x: 0, y: 10, orientation: 's' }],
    params: [
      { name: 'R', label: '阻值', type: 'number', unit: 'Ω', showOnCanvas: true },
      { name: 'P', label: '额定功率', type: 'number', unit: 'W' },
    ],
    label: { x: 6, y: 0, anchor: 'start' },
  },
  {
    id: 'capacitor',
    name: '电容 (C)',
    category: 'passive',
    description: '通用 / 滤波 / 直流母线电容。无功补偿请用并联电容器。',
    source: { kind: 'elmt', path: '11_singlepole/395_electronics_semiconductors/20_capacitors/capacite.elmt' },
    extraTerminals: [{ id: 't_bottom', x: 0, y: 2, orientation: 's' }],
    params: [
      { name: 'C', label: '容值', type: 'number', unit: 'μF', showOnCanvas: true },
      { name: 'Un', label: '额定电压', type: 'number', unit: 'V' },
    ],
  },
  {
    id: 'diode',
    name: '二极管 (D)',
    category: 'passive',
    description: '整流 / 续流 / 保护二极管。t1=阳极(上), t2=阴极(下)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_05/en_60617_05_03/en_60617_05_03_01.elmt' },
    // QET lists the cathode (bottom) terminal first; force t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 0, orientation: 's' },
    ],
    label: { x: 6, y: -20, anchor: 'start' },
  },

  // ---- 控制 / 信号 ----
  {
    id: 'indicator-light',
    name: '指示灯 (HL)',
    category: 'control',
    description: '信号 / 状态指示灯。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: 'X1', t2: 'X2' },
    // The same IEC 60617-08-10-01 lamp (circle r10 with the cross) in the
    // drawing that has its leads: the EN 60617 file this entry used before
    // has none, so the pins sat ON the circle and a wire — and, on circuit
    // diagrams, the X1/X2 designations — ran into the lamp. Here the leads end
    // at y = ±20. t1 keeps its position; t2 moved from (0, 0) to (0, 20)
    // — an existing wire on t2 re-attaches 20 lower.
    source: { kind: 'elmt', path: '10_allpole/380_signaling_operating/11_optical_signaling/lampe2.elmt' },
    params: [{ name: 'color', label: '颜色', type: 'string' }],
  },
  {
    id: 'push-button',
    name: '按钮 (SB)',
    category: 'control',
    description: '手动按钮, 自动复位 (常开 make)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '13', t2: '14' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_07/en_60617_07_07_02.elmt' },
    // QET lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
  },
  {
    id: 'relay-coil',
    name: '继电器线圈 (KA)',
    category: 'control',
    description: '继电器 / 接触器操作线圈 (方框)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: 'A1', t2: 'A2' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_15/en_60617_07_15_01.elmt' },
    // QET lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [R.Uc, R.model, R.contacts],
  },
  {
    id: 'make-contact',
    name: '常开触点 (NO)',
    category: 'control',
    description: '常开辅助触点 (make contact)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '13', t2: '14' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_02/en_60617_07_02_01.elmt' },
    state: [{ name: 'closed', type: 'boolean', default: false, label: '闭合' }],
  },
  {
    id: 'break-contact',
    name: '常闭触点 (NC)',
    category: 'control',
    description: '常闭辅助触点 (break contact)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '21', t2: '22' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_02/en_60617_07_02_03.elmt' },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
  },
  // Time-delay contacts (IEC 60617-07-05-01…04). Same t1/t2 positions as
  // make-contact / break-contact, so the property panel's contact-type switch
  // can swap between all six without touching a wire. QET lists the bottom
  // terminal first; force t1 = top.
  {
    id: 'on-delay-make-contact',
    name: '通电延时闭合常开触点 (KT)',
    category: 'control',
    description: '常开触点，线圈通电后延时闭合 (IEC 60617-07-05-01)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '67', t2: '68' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_05/en_60617_07_05_01.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [{ name: 'delay', label: '延时', type: 'number', unit: 's', showOnCanvas: true }],
    state: [{ name: 'closed', type: 'boolean', default: false, label: '闭合' }],
  },
  {
    id: 'off-delay-make-contact',
    name: '断电延时断开常开触点 (KT)',
    category: 'control',
    description: '常开触点，线圈断电后延时断开 (IEC 60617-07-05-02)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '67', t2: '68' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_05/en_60617_07_05_02.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [{ name: 'delay', label: '延时', type: 'number', unit: 's', showOnCanvas: true }],
    state: [{ name: 'closed', type: 'boolean', default: false, label: '闭合' }],
  },
  {
    id: 'on-delay-break-contact',
    name: '通电延时断开常闭触点 (KT)',
    category: 'control',
    description: '常闭触点，线圈通电后延时断开 (IEC 60617-07-05-03)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '55', t2: '56' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_05/en_60617_07_05_03.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [{ name: 'delay', label: '延时', type: 'number', unit: 's', showOnCanvas: true }],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
  },
  {
    id: 'off-delay-break-contact',
    name: '断电延时闭合常闭触点 (KT)',
    category: 'control',
    description: '常闭触点，线圈断电后延时闭合 (IEC 60617-07-05-04)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '55', t2: '56' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_05/en_60617_07_05_04.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [{ name: 'delay', label: '延时', type: 'number', unit: 's', showOnCanvas: true }],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
  },
  {
    id: 'bell',
    name: '电铃 (HA)',
    category: 'control',
    description: '信号电铃 / 警铃。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_10/en_60617_08_10_06.elmt' },
  },

  // ---- 接线 ----
  // Continuation (off-page / interruption point). IEC 60617 has no symbol for
  // it — IEC 61082-1 only requires the break to carry a reference to where
  // the conductor continues — so these are QElectroTech's own folio-reference
  // arrows. Two connectors with the same name are one conductor: the
  // compiler merges their nodes (see compile.ts).
  {
    id: 'continuation-out',
    name: '跨页连接（去向）',
    category: 'busbar',
    description: '连线在此断开，转到别处继续；同名的跨页连接视为同一根线。',
    source: { kind: 'elmt', path: '10_allpole/100_folio_referencing/02going_arrow.elmt' },
    terminals: [{ id: 't1', x: -13, y: 0, orientation: 'w' }],
    params: [{ name: 'target', label: '去向', type: 'string', showOnCanvas: true }],
    label: { x: -3, y: -7, anchor: 'middle' },
  },
  {
    id: 'continuation-in',
    name: '跨页连接（来向）',
    category: 'busbar',
    description: '从别处转来的连线在此接续；同名的跨页连接视为同一根线。',
    source: { kind: 'elmt', path: '10_allpole/100_folio_referencing/01coming_arrow.elmt' },
    // QET's own orientation, terminal on the right: an incoming feed sits at
    // the left edge of a sheet with its wire running right, unrotated. The
    // outgoing arrow is the mirror image (terminal left), so the panel's
    // direction switch toggles `mirror` to keep the wire put — see
    // `mirrorOnSwap` in lib/kind-families.ts.
    terminals: [{ id: 't1', x: 13, y: 0, orientation: 'e' }],
    params: [{ name: 'target', label: '来源', type: 'string', showOnCanvas: true }],
    label: { x: 4, y: -7, anchor: 'middle' },
  },
  {
    id: 'terminal',
    name: '接线端子 / 节点 (X)',
    category: 'busbar',
    description: '接线端子 / 接线盒 / 汇接节点。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_03/en_60617_03_02/en_60617_03_02_02.elmt' },
    // QET terminal is a small filled dot (r2.5); expose 4 cardinal attach points.
    terminals: [
      { id: 't_top', x: 0, y: -2.5, orientation: 'n' },
      { id: 't_bottom', x: 0, y: 2.5, orientation: 's' },
      { id: 't_left', x: -2.5, y: 0, orientation: 'w' },
      { id: 't_right', x: 2.5, y: 0, orientation: 'e' },
    ],
  },

  // ---- 开关 (补充) ----
  {
    id: 'fuse-switch-disconnector',
    name: '熔断器式隔离开关',
    category: 'switching',
    description: '负荷型熔断器隔离开关 (on-load fuse switch-disconnector)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_21/en_60617_07_21_09.elmt' },
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [R.In, R.fuseClass, R.ulFuseClass, R.phase],
  },

  // ---- 负荷 (补充) ----
  {
    id: 'socket-outlet',
    auxTerminals: { pe: [3, 13] },
    name: '插座 / 连接器',
    category: 'load',
    description: '电源插座 / 多极连接器。',
    source: { kind: 'elmt', path: '11_singlepole/140_connectors_plugs/prise_multipolaire_2.elmt' },
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.loadDemand],
  },

  // ======================================================================
  // Tier A — 配电 SLD 常用
  // ======================================================================
  {
    id: 'inductor',
    name: '电感 (L)',
    category: 'passive',
    description: '通用电感 / 线圈 / 扼流圈。',
    source: { kind: 'elmt', path: '11_singlepole/395_electronics_semiconductors/30_inductors/inductance.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
    params: [
      { name: 'L', label: '电感量', type: 'number', unit: 'mH', showOnCanvas: true },
      { name: 'In', label: '额定电流', type: 'number', unit: 'A' },
    ],
    label: { x: 6, y: 0, anchor: 'start' },
  },
  {
    id: 'voltage-regulator',
    name: '调压器 (T)',
    category: 'transformer',
    description: '可调感应调压器 / 自耦调压器。',
    source: { kind: 'elmt', path: '11_singlepole/340_converters_inverters/10_converters/regulator_ind_3f_1.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
    params: [
      { name: 'ratio', label: '调压范围', type: 'string', showOnCanvas: true },
    ],
  },
  {
    id: 'dc-motor',
    name: '直流电机 (M)',
    category: 'load',
    description: '直流电动机 (串励通用符号)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_06/en_60617_06_05/en_60617_06_05_01.elmt' },
    // QET draws both leads at the top of the machine circle.
    textFontSize: 14,
    // Rated power, kW. Feeds the health check's load roll-up; before this
    // the most common loads on a drawing carried no rating at all.
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.hp, R.InMotor, R.loadDemand],
  },
  {
    id: 'heater',
    name: '电加热器 (EH)',
    category: 'load',
    description: '电阻加热元件 / 电热负荷。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_04/en_60617_04_01/en_60617_04_01_12.elmt' },
    // Horizontal element: t1=left (w), t2=right (e).
    params: [
      { name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true },
      R.loadDemand,
    ],
  },
  {
    id: 'selector-switch',
    name: '选择开关 (SA)',
    category: 'switching',
    description: '转换 / 选择开关 (旋转操作, 保位)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '13', t2: '14' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_07/en_60617_07_07_04.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
  },

  // ======================================================================
  // Tier B — 工业控制 / 仪表
  // ======================================================================
  {
    id: 'limit-switch',
    name: '限位开关 (SQ)',
    category: 'control',
    description: '行程 / 位置开关 (常开, 机械操作)。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: '13', t2: '14' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_08/en_60617_07_08_01.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
    state: [{ name: 'closed', type: 'boolean', default: false, label: '闭合' }],
  },
  {
    id: 'proximity-switch',
    name: '接近开关 (SQ)',
    category: 'control',
    description: '接近传感器 / 无触点接近开关。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_19/en_60617_07_19_01.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
  },
  {
    id: 'time-relay',
    name: '时间继电器 (KT)',
    category: 'control',
    description: '延时 (缓动) 继电器线圈。',
    // Default pin designations (IEC 60947 / EN 50005), printed on circuit diagrams.
    terminalLabels: { t1: 'A1', t2: 'A2' },
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_15/en_60617_07_15_08.elmt' },
    // QET lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n' },
      { id: 't2', x: 0, y: 20, orientation: 's' },
    ],
    params: [R.Uc, R.model, R.contacts],
  },
  {
    id: 'buzzer',
    name: '蜂鸣器 (HA)',
    category: 'control',
    description: '信号蜂鸣器。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_10/en_60617_08_10_10.elmt' },
  },
  {
    id: 'siren',
    name: '警笛 (HA)',
    category: 'control',
    description: '声响警笛 / 报警器。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_10/en_60617_08_10_09.elmt' },
  },
  {
    id: 'thermocouple',
    name: '热电偶 (BT)',
    category: 'measurement',
    description: '热电偶温度传感器。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_06/en_60617_08_06_01.elmt' },
    // QET draws both leads at the top; keep its natural two top terminals.
  },

  // ======================================================================
  // Tier C — 电力电子器件
  // ======================================================================
  {
    id: 'thyristor',
    name: '晶闸管 (V)',
    category: 'passive',
    description: '反向阻断三极晶闸管 / SCR。t1=阳极(上), t2=阴极(下)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_05/en_60617_05_04/en_60617_05_04_06.elmt' },
    // QET lists anode (top) first (t1=top n, t2=bottom s) — convention OK.
    label: { x: 6, y: -20, anchor: 'start' },
  },
  {
    id: 'triac',
    name: '双向晶闸管 (V)',
    category: 'passive',
    description: '双向三极晶闸管 (TRIAC)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_05/en_60617_05_04/en_60617_05_04_11.elmt' },
    // QET lists top terminal first (t1=top n, t2=bottom s) — convention OK.
    label: { x: 6, y: -20, anchor: 'start' },
  },
  {
    id: 'zener-diode',
    name: '稳压二极管 (D)',
    category: 'passive',
    description: '齐纳 / 稳压二极管。t1=阳极(上), t2=阴极(下)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_05/en_60617_05_03/en_60617_05_03_06.elmt' },
    // QET lists the cathode (bottom) terminal first; force t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n' },
      { id: 't2', x: 0, y: 0, orientation: 's' },
    ],
    label: { x: 6, y: -20, anchor: 'start' },
  },
  {
    id: 'igbt',
    name: '绝缘栅双极晶体管 (IGBT)',
    category: 'passive',
    description: 'N 沟道增强型 IGBT。t1=集电极(上), t2=发射极(下), t_g=门极。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_05/en_60617_05_05/en_60617_05_05_19.elmt' },
    // QET symbol has no terminals; add collector (top-right), emitter
    // (bottom-right) and gate (left) at the symbol's lead endpoints.
    extraTerminals: [
      { id: 't1', x: 20, y: -30, orientation: 'n' },
      { id: 't2', x: 20, y: 40, orientation: 's' },
      { id: 't_g', x: -30, y: 20, orientation: 'w' },
    ],
  },

  // ======================================================================
  // Tier D — 无标准 IEC 符号 → 内联标注方框
  // ======================================================================
  {
    id: 'plc',
    name: 'PLC / 控制器',
    category: 'control',
    description: '可编程逻辑控制器 (PLC)。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-22" y="-22" width="44" height="44" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="4" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="11" fill="#000000">PLC</text>',
        '<line x1="0" y1="-40" x2="0" y2="-22" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="22" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -22, y1: -40, x2: 22, y2: 40 },
    },
    terminals: [
      { id: 't_top', x: 0, y: -40, orientation: 'n' },
      { id: 't_bottom', x: 0, y: 40, orientation: 's' },
    ],
  },
  {
    id: 'ups',
    terminalCurrents: { t_in: 'ac', t_out: 'ac' },
    auxTerminals: { pe: [24, 0], n: [-24, 0] },
    name: '不间断电源 (UPS)',
    category: 'source',
    description: '在线 / 后备式不间断电源。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-24" y="-20" width="48" height="40" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="4" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="11" fill="#000000">UPS</text>',
        '<line x1="0" y1="-40" x2="0" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="20" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -24, y1: -40, x2: 24, y2: 40 },
    },
    terminals: [
      { id: 't_in', x: 0, y: -40, orientation: 'n' },
      { id: 't_out', x: 0, y: 40, orientation: 's' },
    ],
    params: [{ name: 'S', label: '容量', type: 'number', unit: 'kVA' }],
  },
  {
    id: 'power-supply',
    terminalCurrents: { t_ac: 'ac', t_dc: 'dc' },
    name: '开关电源 (PS)',
    category: 'source',
    description: 'AC→DC 开关电源 / 直流电源模块。t_ac 上(~), t_dc 下(=)。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-22" y="-20" width="44" height="40" fill="none" stroke="black" stroke-width="1"/>',
        '<line x1="-22" y1="20" x2="22" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<text x="-15" y="-5" font-family="Liberation Sans, Arial, sans-serif" font-size="9" fill="#000000">~</text>',
        '<text x="8" y="15" font-family="Liberation Sans, Arial, sans-serif" font-size="9" fill="#000000">=</text>',
        '<line x1="0" y1="-40" x2="0" y2="-20" stroke="black" stroke-width="1" fill="none"/>',
        '<line x1="0" y1="20" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -22, y1: -40, x2: 22, y2: 40 },
    },
    terminals: [
      { id: 't_ac', x: 0, y: -40, orientation: 'n' },
      { id: 't_dc', x: 0, y: 40, orientation: 's' },
    ],
    params: [{ name: 'Vdc', label: '输出电压', type: 'number', unit: 'V', showOnCanvas: true }],
  },
  {
    id: 'genset',
    auxTerminals: { pe: [26, 0], n: [-26, 0] },
    name: '发电机组 (G)',
    category: 'source',
    description: '柴油 / 燃气发电机组。',
    source: {
      kind: 'inline',
      svg: [
        '<rect x="-26" y="-20" width="52" height="40" fill="none" stroke="black" stroke-width="1"/>',
        '<text x="0" y="4" text-anchor="middle" font-family="Liberation Sans, Arial, sans-serif" font-size="11" fill="#000000">GEN</text>',
        '<line x1="0" y1="20" x2="0" y2="40" stroke="black" stroke-width="1" fill="none"/>',
      ].join(''),
      bbox: { x1: -26, y1: -20, x2: 26, y2: 40 },
    },
    terminals: [
      { id: 't_out', x: 0, y: 40, orientation: 's' },
    ],
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.Skva, R.Un, R.cosphi],
  },

  // ---- 保护继电器 / 仪表 (补充) ----
  // IEC "function box" symbols — glyph drawn inside, ship with 0 terminals.
  // Each gets a single top-center input terminal `t_top` (orientation 'n'),
  // matching voltmeter/ammeter. The `t_top` y/x are filled from the generated
  // viewBox top-center after a first build.
  {
    id: 'protective-relay',
    name: '保护继电器',
    category: 'protection',
    description: '测量继电器 / 保护继电器通用符号 (IEC 60617)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_16/en_60617_07_16_01.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'overcurrent-relay',
    name: '过流继电器 (50/51)',
    category: 'protection',
    description: '过电流保护继电器 (ANSI 50/51)。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_17/en_60617_07_17_05.elmt' },
    extraTerminals: [{ id: 't_top', x: -30, y: -60, orientation: 'n' }],
  },
  {
    id: 'undervoltage-relay',
    name: '欠压继电器 (27)',
    category: 'protection',
    description: '欠电压保护继电器 (ANSI 27)。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_17/en_60617_07_17_07.elmt' },
    extraTerminals: [{ id: 't_top', x: -30, y: -80, orientation: 'n' }],
  },
  {
    id: 'reverse-power-relay',
    name: '逆功率继电器 (32)',
    category: 'protection',
    description: '逆功率 / 逆流保护继电器 (ANSI 32)。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_17/en_60617_07_17_02.elmt' },
    extraTerminals: [{ id: 't_top', x: -30, y: -40, orientation: 'n' }],
  },
  {
    id: 'distance-relay',
    name: '距离继电器 (21)',
    category: 'protection',
    description: '距离 / 低阻抗保护继电器 (ANSI 21)。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_17/en_60617_07_17_09.elmt' },
    extraTerminals: [{ id: 't_top', x: -30, y: -40, orientation: 'n' }],
  },
  {
    id: 'phase-failure-relay',
    name: '断相继电器',
    category: 'protection',
    description: '断相 / 缺相保护继电器。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_17/en_60617_07_17_12.elmt' },
    extraTerminals: [{ id: 't_top', x: -30, y: -40, orientation: 'n' }],
  },
  {
    id: 'buchholz-relay',
    name: '瓦斯继电器 (63)',
    category: 'protection',
    description: '瓦斯 / 气体继电器 (Buchholz, ANSI 63)。',
    // Single-line overview block — no meaning in a circuit diagram.
    diagramTypes: ['sld'],
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_18/en_60617_07_18_01.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -60, orientation: 'n' }],
  },
  {
    id: 'power-factor-meter',
    name: '功率因数表 (cosφ)',
    category: 'measurement',
    description: '功率因数表 (cosφ)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_02/en_60617_08_02_05.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'synchronoscope',
    name: '同步表',
    category: 'measurement',
    description: '同步指示器 / 同步表。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_02/en_60617_08_02_08.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  {
    id: 'varmeter',
    name: '无功功率表 (var)',
    category: 'measurement',
    description: '无功功率表 (var)。',
    source: { kind: 'elmt', path: '91_en_60617/en_60617_08/en_60617_08_02/en_60617_08_02_04.elmt' },
    extraTerminals: [{ id: 't_top', x: 0, y: -40, orientation: 'n' }],
  },
  // ======================================================================
  // Circuit diagrams (电路图) — multi-line power symbols and the control
  // devices a Stromlaufplan needs. Pin designations (`label`) follow
  // IEC 60947 / EN 50005; see LibraryTerminal.label. Every 3-pole symbol
  // puts its poles at x = −20 / 0 / 20 with pins 1/3/5 on top and 2/4/6 below
  // (terminal ids t1…t6 = pin numbers), so a breaker, contactor and overload
  // relay placed at the same x line up pole for pole; a neutral pole sits at
  // x = 40. Line side on top throughout.
  // ======================================================================
  {
    id: 'supply-3ph',
    name: '三相电源 L1/L2/L3/N/PE',
    category: 'source',
    description: '三相五线电源引入点：L1、L2、L3、N、PE 向下引出。',
    source: { kind: 'elmt', path: '10_allpole/110_network_supplies/src_3p_pe_n.elmt' },
    // QET draws the five conductors as horizontal stubs (labels at the left,
    // wires leaving to the right). Transposed (x ↔ y) they leave downwards
    // side by side, L1 leftmost, so the supply sits directly above the main
    // switch and feeds it with straight wires; shifted 20 right so L1–L3 land
    // on the 3-pole x = −20 / 0 / 20. The names are QET's own text, set
    // upright and centred over each stub, and kept in the pin-glyph layer:
    // on a circuit diagram the terminal labels below print them.
    transformPrimitive: (p) => {
      const a = p.attrs;
      if (p.tag === 'line') {
        return { ...p, attrs: { ...a, x1: String(+a.y1 + 20), y1: a.x1, x2: String(+a.y2 + 20), y2: a.x2 } };
      }
      if (p.tag === 'text') {
        // Each name's top sits 3 units below its stub in the source.
        return { ...p, attrs: { ...a, x: String(+a.y - 3 + 20), y: '-8', anchor: 'middle' } };
      }
      return p;
    },
    pinGlyph: (p) => p.tag === 'text',
    terminals: [
      { id: 't_l1', x: -20, y: 10, orientation: 's', label: 'L1' },
      { id: 't_l2', x: 0, y: 10, orientation: 's', label: 'L2' },
      { id: 't_l3', x: 20, y: 10, orientation: 's', label: 'L3' },
      { id: 't_n', x: 40, y: 10, orientation: 's', label: 'N' },
      { id: 't_pe', x: 60, y: 10, orientation: 's', label: 'PE' },
    ],
    params: [{ name: 'Un', label: '额定电压', type: 'string', showOnCanvas: true }, R.Isc],
    // Tag centred above the five conductors (extra lines stack upward), clear
    // of the pin designations, which sit left of each lead below — and above
    // the QET names (pin-glyph layer, top y = −8) for single-line drawings.
    label: { x: 20, y: -11, anchor: 'middle' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'breaker-3p',
    name: '三极断路器',
    category: 'switching',
    description: '三极断路器（多线表示），端子 1-2、3-4、5-6。',
    // Same QET family as `breaker` (disjoncteur1): one blade per pole, the
    // ✕ breaker function, a dashed mechanical link.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/11_circuit_breakers/disjoncteur4.elmt' },
    terminals: threePole(-20, 20),
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [{ name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true }, TRIP_CURVE, R.Icu],
    label: { x: 26, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'motor-breaker-3p',
    name: '电动机保护断路器',
    category: 'motor-control',
    description: '三极电动机保护断路器（热磁脱扣：过载 + 短路），端子 1-2、3-4、5-6。',
    // Each pole carries the ✕ breaker function, the thermal (overload) and
    // the magnetic (short-circuit) release — the magneto-thermal breaker.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/11_circuit_breakers/disjonct-m_3f.elmt' },
    terminals: threePole(-30, 20),
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [{ name: 'Ir', label: '整定电流', type: 'string', unit: 'A', showOnCanvas: true }, R.Icu],
    label: { x: 26, y: -6, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'fuse-3p',
    name: '三极熔断器',
    category: 'switching',
    description: '三极熔断器（多线表示），端子 1-2、3-4、5-6。',
    // QET draws the three fuses at a 10-unit pitch; spread to the 20-unit
    // pole pitch every other 3-pole symbol here uses.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/10_fuses/pojistka3p.elmt' },
    transformPrimitive: repitch([-10, 0, 10], [-20, 0, 20]),
    terminals: threePole(-20, 20),
    state: [{ name: 'blown', type: 'boolean', default: false, label: '熔断' }],
    params: [{ name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true }, R.fuseClass, R.ulFuseClass, R.Icn],
    label: { x: 26, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'switch-disconnector-3p',
    name: '三极负荷隔离开关',
    category: 'switching',
    description: '三极负荷隔离开关（主开关），手动操作，端子 1-2、3-4、5-6。',
    // Fixed contacts carry both the disconnector bar and the switch circle,
    // like `load-switch` (IEC 60617-07-13-08); the lever at the left is the
    // manual actuator.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/20_disconnecting_switches/inter_sectionneur_tri.elmt' },
    terminals: threePole(-20, 20),
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [{ name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true }],
    label: { x: 26, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'contactor-3p',
    name: '接触器主触点（三极）',
    category: 'motor-control',
    description: '接触器三极主触点，端子 1-2、3-4、5-6。线圈用"继电器线圈"并取相同代号。',
    source: { kind: 'elmt', path: '10_allpole/310_relays_contactors_contacts/02_contacts_cross_referencing/02_power_contacts/com_puiss4.elmt' },
    // QET prints "1 L1" … "6 T3" beside the pins; the terminal labels carry
    // the designations instead.
    dropPrimitive: (p) => p.tag === 'text',
    terminals: threePole(-20, 20),
    state: [{ name: 'open', type: 'boolean', default: true, label: '断开' }],
    label: { x: 26, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
    params: [R.In, R.category, R.nemaSize],
  },
  {
    id: 'overload-relay-3p',
    name: '热继电器（三极主回路）',
    category: 'motor-control',
    description: '热过载继电器的三极发热元件，端子 1-2、3-4、5-6；95-96 / 97-98 触点另放并取相同代号。',
    // QET's poles sit at x = 0 / 20 / 40; shift onto −20 / 0 / 20.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/30_thermal_relays/relais_therm4_wide.elmt' },
    transformPrimitive: repitch([0, 20, 40], [-20, 0, 20]),
    terminals: threePole(-20, 20),
    state: [{ name: 'tripped', type: 'boolean', default: false, label: '动作' }],
    params: [{ name: 'Ir', label: '整定电流', type: 'string', unit: 'A', showOnCanvas: true }],
    label: { x: 30, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'motor-3ph',
    name: '三相电动机 U/V/W/PE',
    category: 'load',
    description: '三相异步电动机（多线表示），端子 U、V、W 及 PE。',
    source: { kind: 'elmt', path: '10_allpole/391_consumers_actuators/10_engines/moteur_tri_2.elmt' },
    // QET's "U1"/"V1"/"W1"/"PE" pin names; the terminal labels print U/V/W/PE.
    dropPrimitive: textMatching(/^(U1|V1|W1|PE)$/),
    textBaseline: true,
    // QET's PE lead is 7 units (circle edge x = 23 → 30): too short for the
    // "PE" designation, which sits above the lead and would touch the circle.
    // Run the same lead out to x = 40.
    transformPrimitive: (p) =>
      p.tag === 'line' && p.attrs.x1 === '23' && p.attrs.y1 === '20' && p.attrs.x2 === '30'
        ? { ...p, attrs: { ...p.attrs, x2: '40' } }
        : p,
    terminals: [
      { id: 't_u', x: -20, y: -20, orientation: 'n', label: 'U' },
      { id: 't_v', x: 0, y: -20, orientation: 'n', label: 'V' },
      { id: 't_w', x: 20, y: -20, orientation: 'n', label: 'W' },
      { id: 't_pe', x: 40, y: 20, orientation: 'e', label: 'PE' },
    ],
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.hp, R.InMotor],
    // Tag + rating left of the circle (right-aligned towards it, the usual
    // two lines centred on the circle's middle, y = 16): the right side is
    // where the PE wire leaves, and the default right-edge anchor put the
    // label across it.
    label: { x: -27, y: 14, anchor: 'end' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'motor-3ph-6t',
    name: '三相电动机 6 端子（星三角）',
    category: 'load',
    description: '六出线端三相异步电动机，用于星三角启动：U1/V1/W1 在上，U2/V2/W2 在下，另有 PE。',
    // QET's six-terminal induction motor (M 3~ with the Y/Δ mark): U1/V1/W1
    // on top at x = −20 / 0 / 20 like every 3-pole symbol, the winding ends
    // U2/V2/W2 straight below on the same x.
    source: { kind: 'elmt', path: '10_allpole/391_consumers_actuators/10_engines/induction_motor_6_terminals.elmt' },
    // QET's "U1"…"W2" pin names; the terminal labels print them instead.
    dropPrimitive: textMatching(/^[UVW][12]$/),
    textBaseline: true,
    // QET puts PE at (42, −11) with no lead: its earth mark ends at (38, −11)
    // and the terminal floats beyond it, off the 10-unit grid. Bring the
    // mark's end onto y = −10 and run a lead from it out to x = 50 — the same
    // long PE lead `motor-3ph` has, so the "PE" designation clears the motor.
    transformPrimitive: (p) =>
      p.tag === 'line' && p.attrs.x1 === '38' && p.attrs.y1 === '-11'
        ? { ...p, attrs: { ...p.attrs, y1: '-10' } }
        : p,
    extraPrimitives: [
      {
        tag: 'line',
        attrs: { x1: '38', y1: '-10', x2: '50', y2: '-10', style: 'line-style:normal;line-weight:normal;filling:none;color:black' },
      },
    ],
    terminals: [
      { id: 't_u1', x: -20, y: -100, orientation: 'n', label: 'U1' },
      { id: 't_v1', x: 0, y: -100, orientation: 'n', label: 'V1' },
      { id: 't_w1', x: 20, y: -100, orientation: 'n', label: 'W1' },
      { id: 't_u2', x: -20, y: 20, orientation: 's', label: 'U2' },
      { id: 't_v2', x: 0, y: 20, orientation: 's', label: 'V2' },
      { id: 't_w2', x: 20, y: 20, orientation: 's', label: 'W2' },
      { id: 't_pe', x: 50, y: -10, orientation: 'e', label: 'PE' },
    ],
    params: [{ name: 'P', label: '功率', type: 'number', unit: 'kW', showOnCanvas: true }, R.hp, R.InMotor],
    // Left of the circle, centred on its middle (y = −40) — the right side
    // is where the PE wire leaves (see motor-3ph).
    label: { x: -44, y: -42, anchor: 'end' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'rcd-4p',
    name: '剩余电流断路器 4P (RCCB)',
    category: 'protection',
    description: '四极剩余电流动作断路器（不带过流保护），端子 1-2、3-4、5-6、N-N。',
    // QET draws the four poles at a 10-unit pitch; spread to the library's
    // 20-unit pitch (L1–L3 at −20 / 0 / 20, neutral at 40). The toroid and the
    // trip link stretch with them.
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/50_residual_current_circuit_breaker/int_diff4.elmt' },
    // QET's load-side leads are 10 units with the toroid across them at
    // y = 13…17, so the 2/4/6/N designations beside them landed on the
    // toroid; the same leads run on to y = 30.
    transformPrimitive: (p) => {
      const q = repitch([0, 10, 20, 30], [-20, 0, 20, 40])(p);
      return q.tag === 'line' && q.attrs.y1 === '10' && q.attrs.y2 === '20' && q.attrs.x1 === q.attrs.x2
        ? { ...q, attrs: { ...q.attrs, y2: '30' } }
        : q;
    },
    terminals: [...threePole(-20, 30), ...neutralPole(40, -20, 30)],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [
      { name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true },
      { name: 'IDn', label: '剩余动作电流', type: 'number', unit: 'mA', default: 30, showOnCanvas: true },
      R.rcdType,
    ],
    label: { x: 50, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'mcb-1pn',
    name: '微型断路器 1P+N',
    category: 'protection',
    description: '单极 + 中性极微型断路器（相极热磁脱扣），端子 1-2、N-N。',
    // QET's neutral pole (left, disconnector bar only) and phase pole (right,
    // ✕ + thermal + magnetic release).
    source: { kind: 'elmt', path: '10_allpole/200_fuses_protective_gears/11_circuit_breakers/disjonct-m_1fn.elmt' },
    terminals: [
      { id: 't1', x: 10, y: -30, orientation: 'n', label: '1' },
      { id: 't2', x: 10, y: 20, orientation: 's', label: '2' },
      ...neutralPole(-10, -30, 20),
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    params: [{ name: 'In', label: '额定电流', type: 'number', unit: 'A', showOnCanvas: true }, TRIP_CURVE, R.Icn],
    label: { x: 16, y: -6, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'terminal-block',
    name: '直通接线端子 (X)',
    category: 'busbar',
    description: '端子排上的直通端子：上下各接一根线。端子号写在元件名称里（如 -X1:3）。',
    source: { kind: 'elmt', path: '10_allpole/130_terminals_terminal_strips/borne_continuite.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -10, orientation: 'n' },
      { id: 't2', x: 0, y: 10, orientation: 's' },
    ],
    label: { x: 5, y: 2, anchor: 'start' },
    diagramTypes: ['circuit'],
  },
  {
    id: 'push-button-break',
    name: '停止按钮（常闭）',
    category: 'control',
    description: '手动按钮，自动复位，常闭（break），端子 11-12。',
    source: { kind: 'elmt', path: '10_allpole/380_signaling_operating/20_push_buttons/poussoir_nf.elmt' },
    // QET puts the pins one unit beyond the line ends (±21); snap them onto
    // the ends.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n', label: '11' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '12' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    diagramTypes: ['circuit'],
  },
  {
    id: 'emergency-stop',
    name: '急停按钮',
    category: 'control',
    description: '急停开关：蘑菇头，强制断开（positive opening），常闭，端子 11-12。',
    // IEC 60617-07-07-06, same EN 60617 set as `push-button`.
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_07/en_60617_07_07_06.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n', label: '11' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '12' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    diagramTypes: ['circuit'],
  },
  {
    id: 'limit-switch-break',
    name: '限位开关（常闭）',
    category: 'control',
    description: '行程 / 位置开关，常闭，机械操作，端子 11-12。',
    // IEC 60617-07-08-02, the break twin of `limit-switch` (07-08-01).
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_08/en_60617_07_08_02.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -40, orientation: 'n', label: '11' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '12' },
    ],
    state: [{ name: 'open', type: 'boolean', default: false, label: '断开' }],
    diagramTypes: ['circuit'],
  },
  {
    id: 'overload-contact-break',
    name: '热继电器常闭触点 95-96',
    category: 'control',
    description: '热过载继电器的常闭辅助触点（脱扣时断开），串在线圈回路中。代号与热继电器主回路相同。',
    source: { kind: 'elmt', path: '10_allpole/310_relays_contactors_contacts/02_contacts_cross_referencing/15_protection_contacts/act_thermique_nf_esclave.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n', label: '95' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '96' },
    ],
    diagramTypes: ['circuit'],
  },
  {
    id: 'overload-contact-make',
    name: '热继电器常开触点 97-98',
    category: 'control',
    description: '热过载继电器的常开辅助触点（脱扣时闭合），常用于故障指示。代号与热继电器主回路相同。',
    source: { kind: 'elmt', path: '10_allpole/310_relays_contactors_contacts/02_contacts_cross_referencing/15_protection_contacts/act_termique_no_esclave.elmt' },
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n', label: '97' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '98' },
    ],
    diagramTypes: ['circuit'],
  },

  // ---- 控制回路补充：电磁阀、光控开关、转换触点、两极接触器、PLC 输入输出 ----
  {
    id: 'solenoid-valve',
    name: '电磁阀 (YV)',
    category: 'control',
    description: '电磁阀线圈（阀体画在线圈旁），端子 A1-A2。',
    source: { kind: 'elmt', path: '10_allpole/391_consumers_actuators/20_valves/electrovanne.elmt' },
    // QET lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n', label: 'A1' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: 'A2' },
    ],
    label: { x: 44, y: -2, anchor: 'start' },
  },
  {
    id: 'photocell',
    name: '光控开关 (B)',
    category: 'control',
    description: '光控（光敏）开关：按亮度动作的常开触点，用于路灯 / 照明天黑自动开灯，端子 13-14。',
    // QET's "brightness sensor": a make contact operated by a light-sensing
    // actuator (the sun in the box).
    source: { kind: 'elmt', path: '10_allpole/390_sensors_instruments/04_sensors_optical/captlumiere.elmt' },
    // QET's lower lead stops one unit short of its pin (y = 19 vs 20); run it
    // on to the pin, on the grid.
    transformPrimitive: (p) =>
      p.tag === 'polygon' && p.attrs.y3 === '19' ? { ...p, attrs: { ...p.attrs, y3: '20' } } : p,
    // QET lists the bottom terminal first; force convention t1=top, t2=bottom.
    terminals: [
      { id: 't1', x: 0, y: -20, orientation: 'n', label: '13' },
      { id: 't2', x: 0, y: 20, orientation: 's', label: '14' },
    ],
    state: [{ name: 'closed', type: 'boolean', default: false, label: '闭合' }],
    label: { x: 6, y: -2, anchor: 'start' },
  },
  {
    id: 'changeover-contact',
    name: '转换触点 (CO)',
    category: 'control',
    description: '转换触点（先断后合）：公共端 11 在下，常闭 12、常开 14 在上。双刀双掷继电器 = 线圈 + 两个转换触点（11-12-14、21-22-24），取相同代号。',
    // IEC 60617-07-02-04, the same EN 60617 set as make-contact / break-contact
    // and drawn the same way up: the blade pivots on the lower pin. t1 / t2
    // are where make-contact has them (make side on top, pivot below), so a
    // changeover lines up with the make contacts above and below it.
    source: { kind: 'elmt', path: '91_en_60617/en_60617_07/en_60617_07_02/en_60617_07_02_04.elmt' },
    // Common first: the cross-reference lists a contact's numbers in terminal
    // order, and a changeover reads 11-12-14.
    terminals: [
      { id: 't2', x: 0, y: 20, orientation: 's', label: '11' },
      { id: 't3', x: -20, y: -40, orientation: 'n', label: '12' },
      { id: 't1', x: 0, y: -40, orientation: 'n', label: '14' },
    ],
    label: { x: 6, y: -10, anchor: 'start' },
  },
  {
    id: 'contactor-2p',
    name: '接触器主触点（两极）',
    category: 'motor-control',
    description: '两极接触器 / 两极继电器的主触点，端子 1-2、3-4（相线和零线同时通断）。线圈用"继电器线圈"并取相同代号。',
    source: { kind: 'elmt', path: '10_allpole/310_relays_contactors_contacts/02_contacts_cross_referencing/02_power_contacts/contact_puissance_2ph.elmt' },
    // QET prints "1L1" … "4T2" beside the pins; the terminal labels carry the
    // designations instead. Poles at x = −20 / 0, where L1 / L2 of every
    // 3-pole symbol sit.
    dropPrimitive: (p) => p.tag === 'text',
    terminals: [
      { id: 't1', x: -20, y: -20, orientation: 'n', label: '1' },
      { id: 't2', x: -20, y: 20, orientation: 's', label: '2' },
      { id: 't3', x: 0, y: -20, orientation: 'n', label: '3' },
      { id: 't4', x: 0, y: 20, orientation: 's', label: '4' },
    ],
    state: [{ name: 'open', type: 'boolean', default: true, label: '断开' }],
    label: { x: 6, y: -2, anchor: 'start' },
    diagramTypes: ['circuit'],
    params: [R.In, R.category, R.nemaSize],
  },
  // PLC digital I/O. The element model gives every placed symbol of a kind
  // the same pins, so a PLC whose I/O count the user sets is not possible
  // without per-instance terminals; QET's own answer is the card, and it is
  // how circuit diagrams draw a PLC anyway — one card per 8 channels, several
  // cards with the same tag. A 24-in / 16-out PLC is three input cards and
  // two output cards; the next byte's addresses (I1.0…) are edited per card
  // in Pin numbers.
  plcCard({
    id: 'plc-inputs-8',
    name: 'PLC 数字量输入（8 路）',
    description: 'PLC 数字量输入卡：电源 L+ / L-，输入 I0.0…I0.7 在上方。多于 8 路时再放一块并取相同代号，在"端子号"里改成 I1.0…。',
    source: { kind: 'elmt', path: '10_allpole/395_electronics_semiconductors/41_PLC_controllers/cart_univ_entr.elmt' },
    side: 'n',
    prefix: 'I',
    label: { x: 60, y: 20, anchor: 'start' },
  }),
  plcCard({
    id: 'plc-outputs-8',
    name: 'PLC 数字量输出（8 路）',
    description: 'PLC 数字量输出卡：电源 L+ / L-，输出 Q0.0…Q0.7 在下方。多于 8 路时再放一块并取相同代号，在"端子号"里改成 Q1.0…。',
    source: { kind: 'elmt', path: '10_allpole/395_electronics_semiconductors/41_PLC_controllers/cart_univ_sort.elmt' },
    side: 's',
    prefix: 'Q',
    label: { x: 60, y: 0, anchor: 'start' },
  }),
];

/**
 * A QET PLC card (`cart_univ_entr` / `cart_univ_sort`): a box whose top (or
 * bottom) edge carries ten pin circles 80 apart — L+, L−, then eight I/O
 * channels. The pitch is halved to 40 (the outline segments between the
 * circles shrink with it; the circles keep their size), so a card is 400
 * wide, about the width of the control circuit it serves. QET's terminal
 * points sit on the circles with no lead; a 10-unit lead out to the grid
 * line beyond each circle carries the pin, like every other labelled pin.
 */
function plcCard({ id, name, description, source, side, prefix, label }) {
  const from = Array.from({ length: 10 }, (_, i) => 10 + 80 * i);
  const to = Array.from({ length: 10 }, (_, i) => 10 + 40 * i);
  // Circle edge facing out, and the grid line the lead runs to.
  const [edge, pinY] = side === 'n' ? [-29.5, -40] : [50.5, 60];
  const style = 'line-style:normal;line-weight:normal;filling:none;color:black';
  const ids = ['t_lp', 't_lm', ...Array.from({ length: 8 }, (_, i) => `t_${prefix.toLowerCase()}${i}`)];
  const labels = ['L+', 'L-', ...Array.from({ length: 8 }, (_, i) => `${prefix}0.${i}`)];
  return {
    id,
    name,
    category: 'control',
    description,
    source,
    transformPrimitive: repitch(from, to, { linesSpan: true }),
    extraPrimitives: to.map((x) => ({
      tag: 'line',
      attrs: { x1: String(x), y1: String(edge), x2: String(x), y2: String(pinY), style },
    })),
    terminals: to.map((x, i) => ({ id: ids[i], x, y: pinY, orientation: side, label: labels[i] })),
    params: [{ name: 'model', label: '型号', type: 'string', showOnCanvas: true }],
    label,
    diagramTypes: ['circuit'],
  };
}

// ---------------------------------------------------------------------------
// .elmt parser. The format is flat XML inside <description>; every primitive
// is a self-closing tag with key="value" attributes.
// ---------------------------------------------------------------------------

function parseAttrs(s) {
  const out = {};
  for (const m of s.matchAll(/(\w+)="([^"]*)"/g)) out[m[1]] = m[2];
  return out;
}

function parseElmt(xml) {
  const defMatch = xml.match(/<definition\s+([^>]+)>/);
  if (!defMatch) throw new Error('no <definition> tag');
  const defAttrs = parseAttrs(defMatch[1]);

  const names = {};
  for (const m of xml.matchAll(/<name\s+lang="([^"]+)">([^<]*)<\/name>/g)) {
    names[m[1]] = m[2];
  }

  const descMatch = xml.match(/<description>([\s\S]*?)<\/description>/);
  const desc = descMatch ? descMatch[1] : '';

  const primitives = [];
  // Match self-closing tags. We deliberately exclude <dynamic_text> (placeholder
  // labels written by the editor at runtime) and any nested <text></text> inside
  // dynamic_text blocks.
  const selfClosing = /<(line|rect|ellipse|polygon|polyline|arc|text|terminal)\s+([^>]*?)\/>/g;
  for (const m of desc.matchAll(selfClosing)) {
    primitives.push({ tag: m[1], attrs: parseAttrs(m[2]) });
  }
  return { defAttrs, names, primitives };
}

// ---------------------------------------------------------------------------
// Style + primitive-to-SVG conversion.
// ---------------------------------------------------------------------------

const STROKE_WIDTH = { thin: 0.4, normal: 1, hold: 2, eleve: 2, bold: 2 };
const NAMED_COLORS = new Set([
  'black', 'white', 'red', 'green', 'blue', 'yellow', 'cyan', 'magenta',
  'gray', 'grey', 'darkgray', 'lightgray', 'brown', 'orange', 'none',
]);

function parseStyle(s) {
  const out = {};
  for (const part of (s || '').split(';')) {
    const [k, v] = part.split(':');
    if (k && v) out[k.trim()] = v.trim();
  }
  return out;
}

function fillFromStyle(s) {
  const f = s.filling;
  if (!f || f === 'none') return 'none';
  if (NAMED_COLORS.has(f)) return f;
  if (f.startsWith('#')) return f;
  // QET hatch patterns (hor, ver, bdiag, fdiag, cross, ...) — flatten to none
  // for v0; we can map them to <pattern> defs later if needed.
  return 'none';
}

function strokeFromStyle(s) {
  const c = s.color;
  if (!c) return 'black';
  if (NAMED_COLORS.has(c)) return c;
  if (c.startsWith('#')) return c;
  return 'black';
}

function strokeWidthFromStyle(s) {
  return STROKE_WIDTH[s['line-weight']] ?? 1;
}

function dashFromStyle(s) {
  switch (s['line-style']) {
    case 'dashed': return '4 2';
    case 'dotted': return '1 2';
    case 'dashdotted': return '4 2 1 2';
    default: return null;
  }
}

function num(v) {
  // Trim trailing zeros from common cases for compact output.
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return Number.isInteger(n) ? String(n) : String(+n.toFixed(3));
}

function escapeXml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// QET stores `.elmt` text already XML-escaped (e.g. `U &lt;` for "U <"); the
// flat attribute parser reads it verbatim, so decode entities back to real
// characters before escapeXml re-encodes them — otherwise `&lt;` would round
// out as `&amp;lt;` and render as literal "&lt;" on the canvas (affects the
// IEC relay function glyphs: U<, Z<, m<3, etc.).
function decodeXmlEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}

// Convert a Qt-style elliptical arc (start/sweep angles in degrees, Qt
// convention: 0° = +x axis, positive angle = counter-clockwise as the user
// sees it on a y-down screen) to an SVG path.
function arcPath(x, y, w, h, start, angle) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  // Negate angle because SVG user space flips y. With this negation the
  // resulting (sin, cos) pair lands on the same screen pixel Qt would draw.
  const toRad = (a) => (-a * Math.PI) / 180;
  const x1 = cx + rx * Math.cos(toRad(start));
  const y1 = cy + ry * Math.sin(toRad(start));
  const x2 = cx + rx * Math.cos(toRad(start + angle));
  const y2 = cy + ry * Math.sin(toRad(start + angle));
  const largeArc = Math.abs(angle) > 180 ? 1 : 0;
  // Qt positive angle = CCW (user-visible). SVG sweep=0 = CCW in user space.
  const sweep = angle >= 0 ? 0 : 1;
  return `M ${num(x1)} ${num(y1)} A ${num(rx)} ${num(ry)} 0 ${largeArc} ${sweep} ${num(x2)} ${num(y2)}`;
}

function strokeAttrs(style) {
  const s = parseStyle(style);
  const dash = dashFromStyle(s);
  let out = ` stroke="${strokeFromStyle(s)}" stroke-width="${strokeWidthFromStyle(s)}"`;
  if (dash) out += ` stroke-dasharray="${dash}"`;
  return out;
}

function shapeAttrs(style) {
  const s = parseStyle(style);
  return ` fill="${fillFromStyle(s)}"` + strokeAttrs(style);
}

function primitiveToSvg(p, textBaseline = false) {
  const a = p.attrs;
  switch (p.tag) {
    case 'line':
      return `<line x1="${num(a.x1)}" y1="${num(a.y1)}" x2="${num(a.x2)}" y2="${num(a.y2)}" fill="none"${strokeAttrs(a.style)}/>`;
    case 'rect': {
      const rx = a.rx ?? 0, ry = a.ry ?? 0;
      return `<rect x="${num(a.x)}" y="${num(a.y)}" width="${num(a.width)}" height="${num(a.height)}" rx="${num(rx)}" ry="${num(ry)}"${shapeAttrs(a.style)}/>`;
    }
    case 'ellipse': {
      const cx = +a.x + +a.width / 2;
      const cy = +a.y + +a.height / 2;
      const rx = +a.width / 2;
      const ry = +a.height / 2;
      return `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(rx)}" ry="${num(ry)}"${shapeAttrs(a.style)}/>`;
    }
    case 'polygon':
    case 'polyline': {
      const pts = [];
      for (let i = 1; ; i++) {
        if (a[`x${i}`] === undefined) break;
        pts.push(`${num(a[`x${i}`])},${num(a[`y${i}`])}`);
      }
      const closed = a.closed !== 'false'; // default closed
      const tag = closed ? 'polygon' : 'polyline';
      const attrs = closed ? shapeAttrs(a.style) : ` fill="none"${strokeAttrs(a.style)}`;
      return `<${tag} points="${pts.join(' ')}"${attrs}/>`;
    }
    case 'arc':
      return `<path d="${arcPath(+a.x, +a.y, +a.width, +a.height, +a.start, +a.angle)}" fill="none"${strokeAttrs(a.style)}/>`;
    case 'text': {
      const fontSize = +(a.font?.split(',')[1] || 9);
      const color = a.color || '#000000';
      // QET positions text from its top-left; SVG `y` is the baseline. Bias
      // by ~0.8em so visual placement matches QElectroTech. Entries flagged
      // `textBaseline` skip the bias: in those files `y` already is the
      // baseline (checked against the drawing — e.g. the motor's "M" over
      // "3~" only centres in its circle that way). Existing symbols were
      // audited against the biased placement and keep it.
      const ySvg = textBaseline ? +a.y : +a.y + fontSize * 0.8;
      const rot = +(a.rotation || 0);
      const transform = rot ? ` transform="rotate(${rot} ${num(a.x)} ${num(ySvg)})"` : '';
      // `anchor` is never present in a QET file; only a build-time
      // `transformPrimitive` sets it (see `transposeSupply`).
      const anchor = a.anchor ? ` text-anchor="${a.anchor}"` : '';
      return `<text x="${num(a.x)}" y="${num(ySvg)}"${anchor} font-family="Liberation Sans, Arial, sans-serif" font-size="${fontSize}" fill="${color}"${transform}>${escapeXml(decodeXmlEntities(a.text || ''))}</text>`;
    }
    case 'terminal':
      return null; // handled outside the visual layer
  }
  return null;
}

// ---------------------------------------------------------------------------
// Bounding box (for tight viewBox) + terminal extraction.
// ---------------------------------------------------------------------------

function unionBBox(a, b) {
  if (!a) return b;
  if (!b) return a;
  return {
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
    x2: Math.max(a.x2, b.x2),
    y2: Math.max(a.y2, b.y2),
  };
}

function primitiveBBox(p, textBaseline = false) {
  const a = p.attrs;
  switch (p.tag) {
    case 'line':
      return { x1: Math.min(+a.x1, +a.x2), y1: Math.min(+a.y1, +a.y2), x2: Math.max(+a.x1, +a.x2), y2: Math.max(+a.y1, +a.y2) };
    case 'rect':
    case 'ellipse':
    case 'arc':
      return { x1: +a.x, y1: +a.y, x2: +a.x + +a.width, y2: +a.y + +a.height };
    case 'polygon':
    case 'polyline': {
      const xs = [], ys = [];
      for (let i = 1; ; i++) {
        if (a[`x${i}`] === undefined) break;
        xs.push(+a[`x${i}`]); ys.push(+a[`y${i}`]);
      }
      return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
    }
    case 'text': {
      const fontSize = +(a.font?.split(',')[1] || 9);
      const len = (a.text || '').length * fontSize * 0.6;
      const x1 = a.anchor === 'middle' ? +a.x - len / 2 : +a.x;
      const y1 = textBaseline ? +a.y - fontSize * 0.8 : +a.y;
      return { x1, y1, x2: x1 + len, y2: y1 + fontSize };
    }
    case 'terminal':
      return null; // do not influence visual bbox
    default:
      return null;
  }
}

function extractTerminal(p) {
  const a = p.attrs;
  return { x: +a.x, y: +a.y, orientation: (a.orientation || 'n').toLowerCase() };
}

// ---------------------------------------------------------------------------
// In-line devices: kinds whose every pole is a switching or protective element
// current passes straight through. Emitted as `series: true`; deleting one on
// a circuit diagram heals the conductor (`healSeries`). Category cannot say
// this — `control` holds both contacts and coils / lamps, `protection` holds
// the arrester (line to earth) — so the list is explicit. Loads, coils,
// lamps, motors, sources, meters, converters and anything wired across a
// supply stay off it: closing the gap they leave would draw a short.
// ---------------------------------------------------------------------------

const SERIES_KINDS = new Set([
  // Contacts (auxiliary, timed, overload).
  'make-contact', 'break-contact',
  'on-delay-make-contact', 'on-delay-break-contact',
  'off-delay-make-contact', 'off-delay-break-contact',
  'overload-contact-make', 'overload-contact-break',
  // Operated switches.
  'push-button', 'push-button-break', 'emergency-stop', 'selector-switch',
  'limit-switch', 'limit-switch-break', 'proximity-switch', 'photocell',
  // Power switching / protection poles.
  'breaker', 'breaker-3p', 'motor-breaker-3p', 'mcb-1pn', 'rcd', 'rcd-4p',
  'gfci-breaker', 'recloser',
  'disconnector', 'dc-disconnector', 'load-switch', 'switch-disconnector-3p',
  'fuse', 'fuse-3p', 'fuse-switch-disconnector',
  'contactor', 'contactor-2p', 'contactor-3p', 'overload-relay-3p', 'thermal-overload', 'motor-starter',
  // Terminals.
  'terminal', 'terminal-block',
]);

// ---------------------------------------------------------------------------
// Search keywords: the words people type for a symbol that its name and
// description do not contain — trade names, abbreviations, the everyday word
// ("lamp" for an indicator light, "timer" for a time relay). Emitted as
// `keywords` on the entry; the palette search matches them alongside the
// localised name (see `src/lib/library-search.ts`). Language-neutral: a
// keyword in any language is matched in every UI language, so the common
// trade words of the shipped locales live here too.
// ---------------------------------------------------------------------------

const SEARCH_KEYWORDS = {
  'indicator-light': [
    'lamp', 'light', 'pilot light', 'pilot lamp', 'signal lamp', 'indicator', 'LED',
    '信号灯', '灯', 'Lampe', 'Leuchtmelder', 'lámpara', 'piloto', 'voyant', 'lampe',
    'lâmpada', 'sinaleiro', 'лампа', 'индикатор',
  ],
  luminaire: ['lamp', 'light', 'lighting', '灯', 'Leuchte', 'luminaria', 'éclairage', 'светильник'],
  'time-relay': [
    'timer', 'time delay relay', 'timer coil', 'delay', 'TDR', '定时器', '延时继电器',
    'Timer', 'temporizador', 'temporisateur', 'relais temporisé', 'таймер',
  ],
  'relay-coil': [
    'coil', 'contactor coil', 'relay', 'operating coil', 'A1 A2', '接触器线圈', '线圈',
    'Spule', 'Schützspule', 'bobina', 'bobine', 'катушка',
    'DP relay', 'double pole relay', 'DPDT relay', '中间继电器',
  ],
  'solenoid-valve': [
    'solenoid', 'solenoid valve', 'valve', 'solenoid coil', 'SV', 'YV', 'MB',
    '电磁阀', '电磁线圈', 'Magnetventil', 'electroválvula', 'válvula solenoide', 'électrovanne',
    'electrovanne', 'válvula solenóide', 'электромагнитный клапан', 'соленоид', '電磁弁', 'ソレノイド',
    'شیر برقی', 'سلونوئید', 'صمام كهربائي', 'ملف لولبي', 'שסתום', 'סולנואיד',
  ],
  photocell: [
    'photocell', 'photo cell', 'light sensor', 'daylight switch', 'dusk to dawn', 'dusk',
    'twilight switch', 'light dependent switch', 'LDR', 'photo switch', 'street light',
    '光控开关', '光控', '光敏开关', '光电开关', 'Dämmerungsschalter', 'interruptor crepuscular',
    'fotocélula', 'interrupteur crépusculaire', 'cellule photoélectrique', 'relé fotoelétrico',
    'fotorrelé', 'фотореле', 'сумеречный выключатель', '自動点滅器', '光センサ',
    'فتوسل', 'خلية ضوئية', 'פוטוסל', 'מפסק דמדומים',
  ],
  'changeover-contact': [
    'changeover', 'change-over', 'CO', 'C/O', 'SPDT', 'DPDT', 'NO/NC', 'relay contact',
    'double pole relay', 'DP relay', 'two way', '转换触点', '切换触点', '中间继电器',
    'Wechsler', 'Wechselkontakt', 'contacto conmutado', 'conmutado', 'inverseur', 'contact inverseur',
    'contato reversível', 'contato comutador', 'переключающий контакт', '切替接点', 'c接点',
    'کنتاکت تبدیل', 'تلامس تحويل', 'מגע מחליף',
  ],
  'contactor-2p': [
    'DP contactor', 'double pole contactor', 'double pole relay', 'DP relay', '2-pole', '2P',
    'two-pole', 'KM', 'contactor', '双极接触器', '两极接触器', 'Schütz 2-polig', 'Schütz',
    'contactor bipolar', 'contacteur bipolaire', 'contator bipolar', 'двухполюсный контактор',
    'контактор', '2極電磁接触器', 'کنتاکتور دو پل', 'كونتاكتور ثنائي القطب', 'מגען דו-קוטבי',
  ],
  'plc-inputs-8': [
    'PLC', 'DI', 'digital input', 'input card', 'input module', 'I/O', 'controller', 'SPS',
    'automate', 'autómata', 'CLP', 'ПЛК', 'контроллер', '可编程控制器', '输入模块', 'シーケンサ',
    'کنترلر', 'وحدة تحكم', 'בקר',
  ],
  'plc-outputs-8': [
    'PLC', 'DO', 'digital output', 'output card', 'output module', 'I/O', 'controller', 'SPS',
    'automate', 'autómata', 'CLP', 'ПЛК', 'контроллер', '可编程控制器', '输出模块', 'シーケンサ',
    'کنترلر', 'وحدة تحكم', 'בקר',
  ],
  plc: ['controller', 'SPS', 'automate', 'autómata', 'CLP', 'ПЛК', '可编程控制器', 'シーケンサ'],
  'push-button': [
    'pushbutton', 'push button', 'button', 'start button', 'start', 'PB', 'NO',
    '启动按钮', '按钮', 'Taster', 'Drucktaster', 'pulsador', 'bouton-poussoir', 'botão', 'botoeira',
    'кнопка', 'пуск',
  ],
  'push-button-break': [
    'pushbutton', 'push button', 'button', 'stop button', 'stop', 'PB', 'NC',
    '停止按钮', '按钮', 'Taster', 'Stopptaster', 'pulsador', 'bouton-poussoir', 'botão', 'botoeira',
    'кнопка', 'стоп',
  ],
  'emergency-stop': [
    'e-stop', 'estop', 'emergency', 'emergency stop button', 'mushroom', 'stop',
    '急停', 'Not-Halt', 'Not-Aus', 'parada de emergencia', 'seta', "arrêt d'urgence",
    'emergência', 'аварийный', 'грибок',
  ],
  'thermal-overload': ['overload', 'thermal', 'OL', 'motor protection', '热继电器', '过载', 'Überlast', 'Motorschutz', 'relé térmico', 'тепловое реле'],
  'overload-relay-3p': ['overload', 'thermal', 'OL', 'motor protection', '热继电器', '过载', 'Überlast', 'Motorschutz', 'relé térmico', 'тепловое реле'],
  'overload-contact-break': ['overload', 'thermal', 'OL', '热继电器'],
  'overload-contact-make': ['overload', 'thermal', 'OL', '热继电器'],
  breaker: ['MCB', 'MCCB', 'CB', 'breaker', '空开', 'Leitungsschutzschalter', 'disjuntor', 'disyuntor', 'disjoncteur', 'автомат'],
  'breaker-3p': ['MCB', 'MCCB', 'CB', 'breaker', '空开', 'Leitungsschutzschalter', 'disjuntor', 'disyuntor', 'disjoncteur', 'автомат'],
  'mcb-1pn': ['MCB', 'breaker', 'circuit breaker', '空开', '小型断路器', 'Leitungsschutzschalter', 'disjuntor', 'disyuntor', 'disjoncteur', 'автомат'],
  'motor-breaker-3p': ['MPCB', 'motor protection', 'manual motor starter', 'breaker', 'Motorschutzschalter', 'guardamotor', 'disjoncteur moteur', 'автомат защиты двигателя'],
  rcd: ['RCCB', 'GFCI', 'ELCB', 'residual current', '漏电', '漏保', 'FI', 'диф'],
  'rcd-4p': ['RCD', 'GFCI', 'ELCB', 'residual current', '漏电', '漏保', 'FI', 'диф'],
  'gfci-breaker': ['RCD', 'RCBO', 'ELCB', 'residual current', 'breaker', '漏电', '漏保', 'FI/LS', 'диф'],
  contactor: ['KM', 'Schütz', 'contactor', 'contacteur', 'контактор'],
  'contactor-3p': ['KM', 'Schütz', 'contactor', 'contacteur', 'контактор'],
  terminal: ['terminal strip', 'terminal block', 'connector', '端子排', 'Klemme', 'borne', 'клемма'],
  'terminal-block': ['terminal', 'terminal strip', 'connector', '端子', '端子排', 'Klemme', 'borne', 'клемма'],
  'selector-switch': ['switch', 'selector', 'rotary switch', 'hand-off-auto', 'HOA', '转换开关', 'Wahlschalter', 'переключатель'],
  'switch-disconnector-3p': ['main switch', 'isolator', 'disconnector', '主开关', 'Hauptschalter', 'interruptor general', 'sectionneur', 'рубильник'],
  disconnector: ['isolator', 'Trennschalter', 'seccionador', 'sectionneur', 'разъединитель'],
  'power-supply': ['PSU', 'SMPS', '24V', '24 V DC', 'DC supply', '电源', 'Netzteil', 'fuente de alimentación', 'alimentation', 'блок питания'],
  'supply-3ph': ['supply', 'mains', 'incoming', 'feeder', '进线', 'Einspeisung', 'alimentación', 'arrivée', 'ввод'],
  buzzer: ['horn', 'alarm', 'sounder'],
  bell: ['alarm', 'sounder'],
  siren: ['horn', 'alarm', 'sounder'],
};

// ---------------------------------------------------------------------------
// Build a single element.
// ---------------------------------------------------------------------------

function buildElement(entry) {
  if (entry.source.kind === 'inline') {
    const bbox = entry.source.bbox;
    return finalize(entry, {
      svgBody: entry.source.svg,
      bbox,
      terminals: entry.terminals || [],
      sourceMeta: { kind: 'inline' },
    });
  }

  const fullPath = path.join(QET_ROOT, entry.source.path);
  const xml = fs.readFileSync(fullPath, 'utf8');
  const parsed = parseElmt(xml);

  const dropPredicate = entry.dropPrimitive || (() => false);
  const transform = entry.transformPrimitive || ((p) => p);
  // `extraPrimitives` (QET primitive syntax) are appended after the source's
  // own: reserved for a lead the .elmt leaves implicit between its artwork and
  // its terminal point — never for symbol artwork.
  const visualPrims = parsed.primitives
    .filter((p) => p.tag !== 'terminal' && !dropPredicate(p))
    .map(transform)
    .concat(entry.extraPrimitives || []);
  const terminalPrims = parsed.primitives.filter((p) => p.tag === 'terminal');

  let bbox = null;
  for (const p of visualPrims) bbox = unionBBox(bbox, primitiveBBox(p, entry.textBaseline));
  if (!bbox) bbox = { x1: -10, y1: -10, x2: 10, y2: 10 };

  const terminalsFromElmt = terminalPrims.map((p, i) => ({
    id: `t${i + 1}`,
    ...extractTerminal(p),
  }));
  const terminals = entry.terminals
    ? entry.terminals
    : [...terminalsFromElmt, ...(entry.extraTerminals || [])];

  // Split QET pin-number glyphs (pure-digit <text> sitting on a terminal,
  // e.g. the breaker's "1"/"2") out of the main artwork into
  // `terminalLabelsSvg`: the canvas reveals them only while wiring or when
  // the element is selected, and exports omit them entirely. Machine glyphs
  // like the motor's "M 3~" digits are far from any terminal and stay put.
  // Note: they still count toward the bbox above so the viewBox (and thus
  // hit rect / anchors) is independent of this split.
  // `entry.pinGlyph` marks further QET pin-name glyphs (e.g. the supply's
  // "L1"…"PE") that should live in the same layer: on circuit diagrams the
  // canvas prints the terminal `label`s instead, so leaving them in the
  // artwork would print every name twice.
  const isTerminalNumber = (p) =>
    (p.tag === 'text' &&
      /^\d+$/.test((p.attrs.text || '').trim()) &&
      terminals.some(
        (t) => Math.hypot(+p.attrs.x - t.x, +p.attrs.y - t.y) <= TERMINAL_LABEL_RADIUS,
      )) ||
    (entry.pinGlyph?.(p) ?? false);
  const toSvg = (prims) => {
    let body = prims.map((p) => primitiveToSvg(p, entry.textBaseline)).filter(Boolean).join('');
    // Post-process: rewrite all <text font-size="..."> in the output. Used for
    // visibility tweaks where we want bigger glyphs without recomputing the
    // QET-derived y baseline (the text label still lives at QET's intended
    // position; only the rendered glyph height grows).
    if (entry.textFontSize !== undefined) {
      body = body.replace(
        /font-size="\d+(?:\.\d+)?"/g,
        `font-size="${entry.textFontSize}"`,
      );
    }
    return body;
  };
  const svgBody = toSvg(visualPrims.filter((p) => !isTerminalNumber(p)));
  const terminalLabelsSvg = toSvg(visualPrims.filter(isTerminalNumber));

  return finalize(entry, {
    svgBody,
    terminalLabelsSvg,
    bbox,
    terminals,
    sourceMeta: {
      kind: 'elmt',
      path: entry.source.path,
      qetEnglishName: parsed.names.en,
    },
  });
}

function finalize(entry, { svgBody, terminalLabelsSvg, bbox, terminals, sourceMeta }) {
  // Pad the bbox so strokes don't get clipped, and so the viewBox includes
  // every terminal point (which sits exactly on the boundary).
  for (const t of terminals) {
    bbox = unionBBox(bbox, { x1: t.x, y1: t.y, x2: t.x, y2: t.y });
  }
  const pad = 2;
  const vb = {
    x: Math.floor(bbox.x1 - pad),
    y: Math.floor(bbox.y1 - pad),
    w: Math.ceil(bbox.x2 + pad) - Math.floor(bbox.x1 - pad),
    h: Math.ceil(bbox.y2 + pad) - Math.floor(bbox.y1 - pad),
  };

  // Declarative import transform: some QET sources are drawn flipped/rotated
  // relative to this library's convention. `entry.transform` re-orients the
  // graphic AND terminals together about the viewBox centre (which preserves
  // the viewBox), so a one-line `transform: { flipV: true }` fixes a symbol at
  // build time instead of hand-editing coordinates. See `applyTransform`.
  ({ svgBody, terminalLabelsSvg, terminals } = applyTransform(
    entry.transform,
    svgBody,
    terminalLabelsSvg,
    terminals,
    vb,
  ));

  // Default pin designations for symbols whose terminals come from the QET
  // file (new circuit symbols spell `label` inline in `terminals` instead).
  if (entry.terminalLabels) {
    const known = new Set(terminals.map((t) => t.id));
    for (const id of Object.keys(entry.terminalLabels)) {
      if (!known.has(id)) throw new Error(`${entry.id}: terminalLabels names unknown terminal ${id}`);
    }
    terminals = terminals.map((t) =>
      entry.terminalLabels[t.id] !== undefined ? { ...t, label: entry.terminalLabels[t.id] } : t,
    );
  }

  if (entry.terminalCurrents) {
    for (const id of Object.keys(entry.terminalCurrents)) {
      if (!terminals.some((t) => t.id === id)) throw new Error(`${entry.id}: terminalCurrents names unknown terminal ${id}`);
    }
    terminals = terminals.map((t) => (entry.terminalCurrents[t.id] ? { ...t, current: entry.terminalCurrents[t.id] } : t));
  }

  const auxTerminals = buildAuxTerminals(entry, terminals, vb);

  // Drop optional fields when absent so JSON keys stay stable across builds.
  const out = {
    id: entry.id,
    name: entry.name,
    category: entry.category,
  };
  if (entry.description !== undefined) out.description = entry.description;
  if (SEARCH_KEYWORDS[entry.id]) out.keywords = SEARCH_KEYWORDS[entry.id];
  out.viewBox = `${vb.x} ${vb.y} ${vb.w} ${vb.h}`;
  out.width = vb.w;
  out.height = vb.h;
  out.svg = svgBody;
  if (terminalLabelsSvg) out.terminalLabelsSvg = terminalLabelsSvg;
  out.terminals = terminals;
  if (auxTerminals) out.auxTerminals = auxTerminals;
  if (entry.stretchable) out.stretchable = entry.stretchable;
  if (SERIES_KINDS.has(entry.id)) out.series = true;
  if (entry.state) out.state = entry.state;
  if (entry.params) out.params = entry.params;
  if (entry.label) out.label = entry.label;
  if (entry.ansi) out.variants = { ansi: buildVariant(entry, entry.ansi, [...terminals, ...(auxTerminals ?? [])]) };
  if (entry.diagramTypes) out.diagramTypes = entry.diagramTypes;
  out.source = sourceMeta;
  return out;
}

/**
 * PE / N connection points (`LibraryEntry.auxTerminals`). The spec gives
 * `pe: [x, y]` and/or `n: [x, y]` in the FINAL frame (after `transform`),
 * each a point on the symbol's own outline; the side follows the library
 * convention — PE on the right facing east, N on the left facing west — and
 * is checked, not chosen. They add no artwork and are not unioned into the
 * frame: a point outside the existing viewBox is an error, so giving a
 * symbol its PE/N pins can never move or resize it.
 */
const AUX_ROLES = {
  pe: { id: 't_pe', label: 'PE', orientation: 'e' },
  n: { id: 't_n', label: 'N', orientation: 'w' },
};
function buildAuxTerminals(entry, terminals, vb) {
  if (!entry.auxTerminals) return undefined;
  const out = [];
  for (const [role, at] of Object.entries(entry.auxTerminals)) {
    const def = AUX_ROLES[role];
    if (!def) throw new Error(`${entry.id}: auxTerminals role ${role} (supported: pe, n)`);
    const [x, y] = at;
    if (terminals.some((t) => t.id === def.id)) throw new Error(`${entry.id}: ${def.id} is already a main terminal`);
    if (x < vb.x || x > vb.x + vb.w || y < vb.y || y > vb.y + vb.h) {
      throw new Error(`${entry.id}: ${def.id} (${x}, ${y}) lies outside the viewBox — it would resize the symbol`);
    }
    out.push({ id: def.id, x, y, orientation: def.orientation, label: def.label, role });
  }
  // PE right of N: the convention the AI and the docs describe.
  const pe = out.find((t) => t.role === 'pe');
  const n = out.find((t) => t.role === 'n');
  if (pe && n && !(pe.x > n.x)) throw new Error(`${entry.id}: PE must sit right of N`);
  return out;
}

/** The standard every `ansi` drawing in the manifest is traced from. */
const ANSI_STANDARD = 'IEEE Std 315-1975 (ANSI Y32.2-1975)';

/**
 * Build one alternate drawing of a symbol.
 *
 * A variant is artwork and frame ONLY — it never carries terminals. That is
 * the property that makes flipping a document's standard a pure rendering
 * change: the pins stay exactly where the wiring already attached to them. The
 * assertion below is the enforcement, not a comment: a drawing whose frame
 * does not reach the base entry's terminals would leave wires ending in empty
 * space the moment the standard was switched.
 */
function buildVariant(entry, v, terminals) {
  let bbox = v.bbox;
  for (const t of terminals) {
    bbox = unionBBox(bbox, { x1: t.x, y1: t.y, x2: t.x, y2: t.y });
  }
  const pad = 2;
  const vb = {
    x: Math.floor(bbox.x1 - pad),
    y: Math.floor(bbox.y1 - pad),
    w: Math.ceil(bbox.x2 + pad) - Math.floor(bbox.x1 - pad),
    h: Math.ceil(bbox.y2 + pad) - Math.floor(bbox.y1 - pad),
  };
  for (const t of terminals) {
    const inside =
      t.x >= vb.x && t.x <= vb.x + vb.w && t.y >= vb.y && t.y <= vb.y + vb.h;
    if (!inside) {
      throw new Error(
        `${entry.id}: ansi variant frame ${JSON.stringify(vb)} does not contain terminal ${t.id} (${t.x},${t.y})`,
      );
    }
  }
  const out = {
    viewBox: `${vb.x} ${vb.y} ${vb.w} ${vb.h}`,
    width: vb.w,
    height: vb.h,
    svg: v.svg,
  };
  if (v.terminalLabelsSvg) out.terminalLabelsSvg = v.terminalLabelsSvg;
  if (v.label) out.label = v.label;
  out.source = { standard: ANSI_STANDARD, clause: v.clause };
  if (v.title) out.source.title = v.title;
  return out;
}

/**
 * Apply a declarative import transform to a symbol's graphic + terminals about
 * its viewBox centre. Centre-symmetric ops (flipV / flipH / rotate180) map the
 * viewBox onto itself, so the viewBox is unchanged. The graphic is flipped via
 * a wrapping group matrix (no per-coordinate rewrite); terminals are remapped
 * with matching orientation swaps. Note: a flip mirrors any `<text>` inside the
 * graphic — fine for the current symbols (which have none under a transform).
 */
function applyTransform(tf, svgBody, terminalLabelsSvg, terminals, vb) {
  if (!tf) return { svgBody, terminalLabelsSvg, terminals };
  const cx = vb.x + vb.w / 2;
  const cy = vb.y + vb.h / 2;
  const swapNS = (o) => (o === 'n' ? 's' : o === 's' ? 'n' : o);
  const swapEW = (o) => (o === 'e' ? 'w' : o === 'w' ? 'e' : o);

  let matrix, mapXY, mapOrient;
  if (tf.flipV) {
    matrix = `matrix(1 0 0 -1 0 ${2 * cy})`;
    mapXY = (x, y) => [x, 2 * cy - y];
    mapOrient = swapNS;
  } else if (tf.flipH) {
    matrix = `matrix(-1 0 0 1 ${2 * cx} 0)`;
    mapXY = (x, y) => [2 * cx - x, y];
    mapOrient = swapEW;
  } else if (tf.rotate180) {
    matrix = `matrix(-1 0 0 -1 ${2 * cx} ${2 * cy})`;
    mapXY = (x, y) => [2 * cx - x, 2 * cy - y];
    mapOrient = (o) => swapNS(swapEW(o));
  } else {
    throw new Error(
      `Unsupported transform ${JSON.stringify(tf)} (supported: flipV, flipH, rotate180)`,
    );
  }

  return {
    svgBody: `<g transform="${matrix}">${svgBody}</g>`,
    terminalLabelsSvg: terminalLabelsSvg
      ? `<g transform="${matrix}">${terminalLabelsSvg}</g>`
      : terminalLabelsSvg,
    terminals: terminals.map((t) => {
      const [x, y] = mapXY(t.x, t.y);
      return { ...t, x, y, orientation: mapOrient(t.orientation) };
    }),
  };
}

// ---------------------------------------------------------------------------
// Main.
// ---------------------------------------------------------------------------

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Wipe any existing per-element JSON so that elements removed from the
  // manifest don't leave stale files behind. Only touches *.json so a user
  // can drop hand-authored sidecar files in this directory if they want.
  for (const f of fs.readdirSync(OUT_DIR)) {
    if (f.endsWith('.json')) fs.unlinkSync(path.join(OUT_DIR, f));
  }

  const seenIds = new Set();
  let count = 0;
  for (const entry of MANIFEST) {
    if (seenIds.has(entry.id)) throw new Error(`duplicate element id: ${entry.id}`);
    seenIds.add(entry.id);

    let built;
    try {
      built = buildElement(entry);
    } catch (err) {
      console.error(`✗ ${entry.id}: ${err.message}`);
      throw err;
    }

    fs.writeFileSync(
      path.join(OUT_DIR, `${entry.id}.json`),
      JSON.stringify(built, null, 2) + '\n',
    );
    count++;
    console.log(
      `✓ ${entry.id.padEnd(22)} ${built.viewBox.padEnd(20)} terminals=${built.terminals.length}` +
        (built.auxTerminals ? ` +${built.auxTerminals.map((t) => t.label).join('/')}` : ''),
    );
  }

  for (const id of Object.keys(SEARCH_KEYWORDS)) {
    if (!seenIds.has(id)) throw new Error(`SEARCH_KEYWORDS names unknown element ${id}`);
  }
  for (const id of SERIES_KINDS) {
    if (!seenIds.has(id)) throw new Error(`SERIES_KINDS names unknown element ${id}`);
  }

  console.log(`\nWrote ${count} elements to ${path.relative(ROOT, OUT_DIR)}`);
}

// Only run main() when invoked directly (`node scripts/build-element-library.mjs`).
// Importing this module from a test should be side-effect-free.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}

export { MANIFEST, buildElement };
