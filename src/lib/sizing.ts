/**
 * Sizing one low-voltage circuit: from what it feeds to the current, the
 * protective device, the cable and the voltage drop. An estimate by the
 * reference tables, never a verification: grouping, other ambient
 * temperatures, the fault loop, short-circuit withstand and selectivity are
 * not looked at, and the result says so (`assumptions.notChecked`).
 *
 * IEC drawings, IEC 60364:
 *  - Ib ≤ In ≤ Iz, and I2 ≤ 1.45 Iz (IEC 60364-4-43, 433.1). For a breaker the
 *    second follows from the first; a gG fuse has I2 = 1.6 In, so its cable
 *    has to carry 1.6 / 1.45 of the rating.
 *  - Iz from IEC 60364-5-52:2009, Tables B.52.2 (two loaded conductors) and
 *    B.52.4 (three), copper, PVC 70 °C, 30 °C in air; B.52.3 and B.52.5 where
 *    the drawing names an XLPE or EPR cable.
 *  - REFERENCE METHOD B2, multi-core cable in conduit or trunking on a wall.
 *    The drawing does not say how a cable is laid. B2 is the ordinary way in a
 *    building and lower than clipped direct (C) or on a tray (E), so a cable
 *    laid better than assumed has something to spare. Only inside thermal
 *    insulation (A1, A2) or in a group is less than this allowed.
 *  - Voltage drop by IEC 60364-5-52 Annex G: ρ = 0.0225 Ω·mm²/m (copper warm in
 *    service), λ = 0.08 mΩ/m; limits 3 % for lighting, 5 % otherwise (Table
 *    G.52.1, supply from a public low-voltage network).
 *  - Protective conductor by IEC 60364-5-54 Table 54.2.
 *
 * ANSI drawings, NEC (NFPA 70):
 *  - Table 310.16, copper, not more than three current-carrying conductors in
 *    a raceway, 30 °C. REFERENCE COLUMN 60 °C for circuits up to 100 A and
 *    75 °C above: that is what 110.14(C)(1) allows when nothing is known of the
 *    terminals. With terminals listed for 75 °C a smaller size may do. The
 *    circuit is as large as its load with the margins, whatever breaker is on
 *    it: a larger breaker never makes a cable smaller.
 *  - Load taken as continuous: 125 % for device and conductor (210.19(A),
 *    210.20(A), 215.2, 215.3; 625.41 for vehicle chargers).
 *  - Motors: full-load current by Tables 430.248 and 430.250, conductor 125 %
 *    of it (430.22), inverse-time breaker up to 250 % (Table 430.52). The
 *    breaker is then there for short circuits only and may be above the
 *    ampacity of the conductor (240.4(G)); an overload relay does the rest.
 *    Several on one device: conductor 125 % of the largest and the others as
 *    they are (430.24), device that of the largest and the others (430.62,
 *    430.63). Above the next standard rating over 250 % (300 % for a fuse) it
 *    warns.
 *  - Ratings 240.6(A), small conductors 240.4(D), equipment ground Table
 *    250.122, enlarged with the conductors (250.122(B)).
 *  - Voltage drop with R and X of Chapter 9 Table 9 (PVC conduit); 3 % for the
 *    circuit, after the informational note of 210.19(A).
 */

import type { SymbolStandard } from '../model';
import { ampsOf } from './load-calc';

export type SizingInputName = 'power' | 'voltage' | 'phases';

/** One load. */
export interface SizingLoad {
  kw?: number;
  /** Absent: 0.9, 1 for a heater, as the drawing check has it, and 1 for a
   *  vehicle charger. */
  cosphi?: number;
  /** Library id of the load: a motor and a charger have rules of their own. */
  loadKind?: string;
  /** Full-load current from the nameplate, instead of the one worked out. */
  ratedAmps?: number;
  /** Motors in horsepower, for the NEC tables. */
  hp?: number;
  /** Share of this load that runs at the same time as the others; absent: 1. */
  demand?: number;
  /** What it is connected to, where that is not what the circuit is: a
   *  single-phase load on one line of a three-phase feeder. */
  at?: { volts: number; phases: 1 | 3 };
}

export interface SizingInput extends SizingLoad {
  standard: SymbolStandard | undefined;
  /** Several loads on the circuit, each by its own rule, in place of the one
   *  described here. */
  loads?: readonly SizingLoad[];
  /** Between the lines for three phases, across the load for one. */
  volts?: number;
  phases?: 1 | 3;
  lengthM?: number;
  /** `lengthM` is only the part that is known. The cable has to do for that,
   *  and there is no drop unless this part alone has too much. */
  lengthOpen?: true;
  /** Type of the cable as on the drawing: "YJV", "XLPE", "THHN". */
  cableType?: string;
  /** The protective device is a fuse. */
  fuse?: boolean;
  /** Set by hand: the other one is chosen to go with it. */
  fixed?: { breaker?: number; size?: string };
}

export type SizingWarning =
  /** The device set by hand is below the load. */
  | 'device-below-load'
  /** The device set by hand is more than a motor may have for its short
   *  circuits (NEC 430.52). */
  | 'device-above-limit'
  /** The cable set by hand carries less than the load or the device. */
  | 'cable-below-device'
  /** The cross-section set by hand cannot be read, or the cable is of a type
   *  that is not in the tables: aluminium, rubber-insulated. */
  | 'cable-unread'
  /** The cable set by hand loses more than the limit. */
  | 'drop-above-limit';

export interface SizingAssumptions {
  standard: 'IEC 60364' | 'NEC';
  /** Reference method B2, or conductors in a raceway. */
  installation: 'B2' | 'raceway';
  conductor: 'copper';
  insulation: 'PVC' | 'XLPE' | '60C' | '75C';
  ambientC: 30;
  demand: number;
  cosphi: number;
  /** The drawing did not say the power factor. */
  cosphiAssumed: boolean;
  /** What the device and cable are chosen for, as a multiple of `amps`. */
  margin: number;
  /** motor: its power is at the shaft, and it takes more from the line. nec-motor:
   *  125 % of the table current. charger, continuous: hours at full load. */
  marginFor?: 'motor' | 'nec-motor' | 'charger' | 'continuous';
  /** The breaker only covers short circuits; the motor needs an overload relay. */
  shortCircuitOnly?: true;
  /** Left out because the drawing does not say it, or not all of it. */
  unknown: 'length'[];
  /** A part of the length is known. */
  lengthOpen?: true;
  notChecked: ('grouping' | 'fault-loop' | 'short-circuit')[];
}

export interface SizedCable {
  /** As the drawing writes it: "3G2.5", "4×120+1×70", "3 #6 AWG + 1 #10 AWG G". */
  text: string;
  /** Without the unit, "2.5"; "6", "4/0", "250" on an ANSI drawing. */
  section: string;
  unit: 'mm²' | 'AWG' | 'kcmil';
  /** What it carries laid as assumed, in A. */
  ampacity: number;
}

export interface SizedBreaker {
  amps: number;
  /** On an IEC drawing, up to 125 A, and not for a fuse. */
  curve?: 'B' | 'C';
}

export interface VoltageDrop {
  volts: number;
  percent: number;
  limit: number;
  /** Over the known part of the length, which is too much already. */
  atLeast?: true;
}

export type SizingResult =
  | {
      status: 'sized';
      /** Current of the load, the same as everywhere else in the editor. */
      amps: number;
      /** With the margins: what the device is chosen for. */
      designAmps: number;
      breaker: SizedBreaker;
      /** Absent when the one set by hand cannot be read, or for a type of cable
       *  that is not in the tables. */
      cable?: SizedCable;
      /** Absent without a length. */
      drop?: VoltageDrop;
      /** The least the device may be, and what the cable has to carry behind
       *  the device it has. */
      needs: { device: number; cable: number };
      warnings: SizingWarning[];
      assumptions: SizingAssumptions;
    }
  | { status: 'missing'; missing: SizingInputName[] }
  /** No standard rating, or no cable of the tables, is large enough. The
   *  device is given where only the cable is the trouble. */
  | { status: 'outOfRange'; of: 'breaker' | 'cable'; amps: number; designAmps: number; breaker?: SizedBreaker }
  /** Above 1 kV: cables and switchgear there are not chosen by these tables. */
  | { status: 'notSized'; reason: 'high-voltage' };

// ── tables ──────────────────────────────────────────────────────────────

const MM2 = [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300] as const;
/** IEC 60364-5-52:2009, column B2, copper, by insulation and loaded conductors. */
const B2: Record<'PVC' | 'XLPE', Record<2 | 3, readonly number[]>> = {
  PVC: {
    // Table B.52.2
    2: [16.5, 23, 30, 38, 52, 69, 90, 111, 133, 168, 201, 232, 258, 294, 344, 394],
    // Table B.52.4
    3: [15, 20, 27, 34, 46, 62, 80, 99, 118, 149, 179, 206, 225, 255, 297, 339],
  },
  XLPE: {
    // Table B.52.3
    2: [22, 30, 40, 51, 69, 91, 119, 146, 175, 221, 265, 305, 334, 384, 459, 532],
    // Table B.52.5
    3: [19.5, 26, 35, 44, 60, 80, 105, 128, 154, 194, 233, 268, 300, 340, 398, 455],
  },
};

/** IEC 60898-1 up to 125 A, IEC 60947-2 above. */
const IEC_RATINGS = [
  6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000,
  2500, 3200, 4000, 5000, 6300,
] as const;
/** The largest rating with a trip curve of IEC 60898-1 (B, C, D). */
export const LARGEST_MCB = 125;
/** NEC 240.6(A). */
const NEC_RATINGS = [
  15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500, 600,
  700, 800, 1000, 1200, 1600, 2000, 2500, 3000, 4000, 5000, 6000,
] as const;

/** Size; 60 °C and 75 °C copper of Table 310.16; circular mils of Chapter 9
 *  Table 8; R and X of Chapter 9 Table 9 for copper in PVC conduit, Ω per
 *  1000 ft. The 60 °C column is only used up to 100 A. */
const AWG: readonly [size: string, a60: number, a75: number, cmil: number, r: number, x: number][] = [
  ['14', 15, 20, 4110, 3.1, 0.058],
  ['12', 20, 25, 6530, 2.0, 0.054],
  ['10', 30, 35, 10380, 1.2, 0.05],
  ['8', 40, 50, 16510, 0.78, 0.052],
  ['6', 55, 65, 26240, 0.49, 0.051],
  ['4', 70, 85, 41740, 0.31, 0.048],
  ['3', 85, 100, 52620, 0.25, 0.047],
  ['2', 95, 115, 66360, 0.19, 0.045],
  ['1', 110, 130, 83690, 0.15, 0.046],
  ['1/0', 125, 150, 105600, 0.12, 0.044],
  ['2/0', 145, 175, 133100, 0.1, 0.043],
  ['3/0', 165, 200, 167800, 0.077, 0.042],
  ['4/0', 195, 230, 211600, 0.062, 0.041],
  ['250', 215, 255, 250000, 0.052, 0.041],
  ['300', 240, 285, 300000, 0.044, 0.041],
  ['350', 260, 310, 350000, 0.038, 0.04],
  ['400', 280, 335, 400000, 0.033, 0.04],
  ['500', 320, 380, 500000, 0.027, 0.039],
  ['600', 350, 420, 600000, 0.023, 0.039],
];
const awgIndex = (size: string) => AWG.findIndex((r) => r[0] === size);

/** Table 250.122: copper equipment grounding conductor by device rating. */
const EGC: readonly [upTo: number, size: string][] = [
  [15, '14'], [20, '12'], [60, '10'], [100, '8'], [200, '6'], [300, '4'], [400, '3'], [500, '2'], [600, '1'],
  [800, '1/0'], [1000, '2/0'], [1200, '3/0'],
];

const HP = [0.5, 0.75, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200] as const;
/** Full-load currents by motor voltage, for the system voltages it is used on. */
const FLC: readonly { phases: 1 | 3; from: number; to: number; amps: readonly number[] }[] = [
  // Table 430.250, three-phase: 208, 230, 460, 575 V.
  { phases: 3, from: 200, to: 219, amps: [2.4, 3.5, 4.6, 6.6, 7.5, 10.6, 16.7, 24.2, 30.8, 46.2, 59.4, 74.8, 88, 114, 143, 169, 211, 273, 343, 396, 528] },
  { phases: 3, from: 220, to: 250, amps: [2.2, 3.2, 4.2, 6, 6.8, 9.6, 15.2, 22, 28, 42, 54, 68, 80, 104, 130, 154, 192, 248, 312, 360, 480] },
  { phases: 3, from: 440, to: 480, amps: [1.1, 1.6, 2.1, 3, 3.4, 4.8, 7.6, 11, 14, 21, 27, 34, 40, 52, 65, 77, 96, 124, 156, 180, 240] },
  { phases: 3, from: 550, to: 600, amps: [0.9, 1.3, 1.7, 2.4, 2.7, 3.9, 6.1, 9, 11, 17, 22, 27, 32, 41, 52, 62, 77, 99, 125, 144, 192] },
  // Table 430.248, single-phase: 115, 208, 230 V.
  { phases: 1, from: 110, to: 127, amps: [9.8, 13.8, 16, 20, 24, 34, 56, 80, 100] },
  { phases: 1, from: 200, to: 219, amps: [5.4, 7.6, 8.8, 11, 13.2, 18.7, 30.8, 44, 55] },
  { phases: 1, from: 220, to: 240, amps: [4.9, 6.9, 8, 10, 12, 17, 28, 40, 50] },
];

/** Full-load current of a motor by the NEC tables: that of the next size up
 *  for one between two. */
export function necMotorAmps(hp: number, volts: number, phases: 1 | 3): number | undefined {
  const i = HP.findIndex((h) => h >= hp * 0.99);
  const row = FLC.find((t) => t.phases === phases && volts >= t.from && volts <= t.to);
  return i < 0 ? undefined : row?.amps[i];
}

/** The smallest standard rating of a protective device that is not below. */
export function nextRating(amps: number, standard: SymbolStandard | undefined, least = 0): number | undefined {
  const list: readonly number[] = standard === 'ansi' ? NEC_RATINGS : IEC_RATINGS;
  return list.find((r) => r >= amps && r >= least);
}

/** Every standard rating, for a list to pick from. */
export const ratingsFor = (standard: SymbolStandard | undefined): readonly number[] => (standard === 'ansi' ? NEC_RATINGS : IEC_RATINGS);
/** The largest that is not above. */
const ratingBelow = (amps: number) => [...NEC_RATINGS].reverse().find((r) => r <= amps * 1.0001);

// ── cables as they are written ──────────────────────────────────────────

export interface CableSize {
  /** Cables side by side. */
  runs: number;
  /** mm², or the AWG / kcmil size as Table 310.16 names it. */
  mm2?: number;
  awg?: string;
}

/** Reads the cross-section of the line conductors out of "5G2.5", "4×120+1×70
 *  mm²", "2×(4×95)", "3#4/0 AWG", "(2) 3 #250 kcmil". Null when there is none
 *  of the tables in it. */
export function readCableSize(text: string): CableSize | null {
  const s = text.normalize('NFKC').replace(/,(?=\d)/g, '.').trim();
  const sets = /^\(\s*(\d+)\s*\)|^(\d+)\s*(?:sets?|runs?)\b|^(\d+)\s*[x×х*]\s*\(|^(\d+)\s*[x×х*](?=\s*\d+\s*[x×х*G]\s*\d)/i.exec(s);
  const count = sets ? Number(sets[1] ?? sets[2] ?? sets[3] ?? sets[4]) : 1;
  if (!(count >= 1 && count <= 12)) return null;
  const rest = sets ? s.slice(sets[0].length) : s;
  // "3×(1×4)": single cores, one to a phase, not three cables side by side.
  const single = (sets?.[3] ?? sets?.[4]) !== undefined && /^\s*1\s*[x×х*]/i.test(rest);
  // "2×(4×(1×35))": two times four of them.
  if (sets && !single && /^\s*\d+\s*[x×х*]\s*(?:\(|1\s*[x×х*])/i.test(rest)) {
    const one = readCableSize(rest);
    return one && { ...one, runs: count * one.runs };
  }
  if (single && count > 5 && count % 3) return null;
  const runs = !single ? count : count > 5 ? count / 3 : 1;
  if (/#|awg|cmil|mcm|\/\s*0/i.test(rest) && !/mm/i.test(rest)) {
    const m = /#\s*(\d+(?:\s*\/\s*0)?)|(\d+(?:\s*\/\s*0)?)\s*(?:awg|kcmil|mcm)|(\d+\s*\/\s*0)/i.exec(rest);
    const awg = (m?.[1] ?? m?.[2] ?? m?.[3])?.replace(/\s/g, '');
    return awg && awgIndex(awg) >= 0 ? { runs, awg } : null;
  }
  const m = /^\s*(?:\d+\s*[x×х*G]\s*)?(\d+(?:\.\d+)?)/i.exec(rest);
  const mm2 = m ? Number(m[1]) : NaN;
  return (MM2 as readonly number[]).includes(mm2) ? { runs, mm2 } : null;
}

/** Aluminium by its type: other tables, which are not here. */
const ALUMINIUM = /铝|(?:^|[^\p{L}])(?:al|alu\p{L}*|na[y2]\w*|yjlv\w*|vlv\w*|ser|авв\p{L}*|апв\p{L}*)(?![\p{L}])/iu;
const XLPE = /xlpe|epr|hepr|yj|n2x|2xy|r2v|rz1|\brv\b|rv-k|xz1|xhhw|пв[вб]|cv(?!v)|交联/iu;

/** Rubber, 60 °C: lower than either table. */
const RUBBER = /h0[57](?:r[rn]|b[bnq])|ho7rn/i;
const inTables = (text: string) => !ALUMINIUM.test(text) && !RUBBER.test(text);

const insulationOf = (type: string | undefined): 'PVC' | 'XLPE' => (type && XLPE.test(type) ? 'XLPE' : 'PVC');

const necColumn = (circuitAmps: number): 1 | 2 => (circuitAmps <= 100.001 ? 1 : 2);

/** What a cable carries, laid as assumed above; undefined when its size, its
 *  metal or its insulation is not in the tables. `circuitAmps`: what the
 *  circuit has to carry, for the column of an American size. */
export function cableAmpacity(
  size: string,
  { phases, type, circuitAmps }: { phases: 1 | 3; type?: string; circuitAmps?: number },
): number | undefined {
  const c = readCableSize(size);
  if (!c || !inTables(`${type ?? ''} ${size}`)) return undefined;
  if (c.awg) {
    const row = AWG[awgIndex(c.awg)];
    return c.runs * row[necColumn(circuitAmps ?? row[1])];
  }
  return c.runs * B2[insulationOf(type)][phases === 1 ? 2 : 3][(MM2 as readonly number[]).indexOf(c.mm2!)];
}

/** Voltage lost along a cable, in V: between the lines for three phases.
 *  Aluminium by Annex G as well, 0.036 Ω·mm²/m; undefined for its American
 *  sizes, which are not in the tables here. */
export function voltageDrop(
  size: string,
  { amps, lengthM, phases, cosphi, type }: { amps: number; lengthM: number; phases: 1 | 3; cosphi: number; type?: string },
): number | undefined {
  const c = readCableSize(size);
  const aluminium = ALUMINIUM.test(`${type ?? ''} ${size}`);
  if (!c || (aluminium && c.awg)) return undefined;
  const sin = Math.sqrt(Math.max(0, 1 - cosphi * cosphi));
  let z: number;
  if (c.awg) {
    const [, , , , r, x] = AWG[awgIndex(c.awg)];
    z = (r * cosphi + x * sin) / 304.8;
  } else z = ((aluminium ? 0.036 : 0.0225) / c.mm2!) * cosphi + 0.00008 * sin;
  return ((phases === 3 ? Math.sqrt(3) : 2) * z * lengthM * amps) / c.runs;
}

// ── the circuit ─────────────────────────────────────────────────────────

export const isMotor = (kind: string | undefined) => !!kind?.endsWith('-motor');

/** Rated currents of vehicle chargers. Their power is written rounded: 7.4 kW
 *  at 230 V is one of 32 A, not of 32.2. */
const CHARGER_AMPS = [10, 13, 16, 20, 24, 32, 40, 48, 63, 80];

export interface LoadNeed {
  kw: number;
  kva: number;
  /** All loads together as the drawing gives them. */
  amps: number;
  /** What flows: motors with what they lose, or by the NEC tables. */
  full: number;
  /** With the margins: what conductor and device are chosen for. */
  design: number;
  /** The device goes by this, the conductor by `design`: NEC, with a motor. */
  motor?: {
    /** The usual limit: the largest standard rating within it is taken. */
    usual: number;
    /** Most the Code lets it be. */
    limit: number;
  };
  marginFor?: SizingAssumptions['marginFor'];
  /** One load alone, at its full power, asks for more than all of them with
   *  their factors: `design` is that of this load. */
  largest?: true;
  cosphiAssumed: boolean;
}

/** What loads on one device ask of it, each by its own rule. Demand factors
 *  count, but never to below what the largest load takes at full power.
 *  Undefined when one has neither power nor current. */
export function needOf(
  loads: readonly SizingLoad[],
  { standard, fuse, ...circuit }: Pick<SizingInput, 'standard' | 'fuse'> & { volts: number; phases: 1 | 3 },
): LoadNeed | undefined {
  const nec = standard === 'ansi';
  const out: LoadNeed = { kw: 0, kva: 0, amps: 0, full: 0, design: 0, cosphiAssumed: false };
  let largest = 0;
  /** Of one load at full power. */
  const alone = { full: 0, design: 0, motor: 0 };
  const reasons = new Set<NonNullable<LoadNeed['marginFor']>>();
  for (const l of loads) {
    const { loadKind, demand = 1 } = l;
    const { volts, phases } = l.at ?? circuit;
    const plate = (l.ratedAmps ?? 0) > 0 ? l.ratedAmps! : undefined;
    const kw = (l.kw ?? 0) > 0 ? l.kw! : undefined;
    if (plate === undefined && kw === undefined) return undefined;
    const given = !!l.cosphi && l.cosphi > 0 && l.cosphi <= 1;
    const cosphi = given ? l.cosphi! : loadKind === 'heater' || loadKind === 'ev-charger' ? 1 : 0.9;
    if (!given) out.cosphiAssumed = true;
    const amps = plate ?? ampsOf(kw! / cosphi, volts, phases);
    // For the power factor of them all; from the current where there is no power.
    const kva = kw === undefined ? (amps * volts * (phases === 3 ? Math.sqrt(3) : 1)) / 1000 : kw / cosphi;
    out.kva += kva * demand;
    out.kw += kva * cosphi * demand;
    out.amps += amps * demand;
    let full = amps;
    let margin = 1;
    if (isMotor(loadKind) && nec) {
      const hp = l.hp ?? (kw === undefined ? undefined : kw / 0.7457);
      full = (hp !== undefined && necMotorAmps(hp, volts, phases)) || (plate ?? amps * 1.25);
      largest = Math.max(largest, full * demand);
      alone.motor = Math.max(alone.motor, full);
      reasons.add('nec-motor');
    } else if (isMotor(loadKind)) {
      // The current a motor takes: its rated power is what the shaft gives.
      // 1.25 on top of the assumed power factor stands for the efficiency
      // (0.8 × 0.9); the drawing has no field for it.
      if (plate === undefined) {
        full = amps * 1.25;
        reasons.add('motor');
      }
    } else if (loadKind === 'ev-charger') {
      // It runs for hours at its rating, right at the limit of a device of the
      // same rating. Makers ask for the next one: 20 A for 16, 40 A for 32.
      full = CHARGER_AMPS.find((a) => amps > a && amps <= a * 1.01) ?? amps;
      margin = 1.25;
      reasons.add('charger');
    } else if (nec) {
      margin = 1.25;
      reasons.add('continuous');
    }
    out.full += full * demand;
    out.design += full * margin * demand;
    alone.full = Math.max(alone.full, full);
    alone.design = Math.max(alone.design, full * margin * (isMotor(loadKind) && nec ? 1.25 : 1));
  }
  const others = out.design - largest;
  if (largest > 0) out.design += largest * 0.25;
  if (out.design < alone.design * 0.999) out.largest = true;
  out.design = Math.max(out.design, alone.design);
  out.full = Math.max(out.full, alone.full);
  if (largest > 0) {
    const most = (motor: number) => motor * (fuse ? 3 : 2.5);
    out.motor = {
      usual: Math.max((ratingBelow(largest * 2.5) ?? 0) + others, ratingBelow(alone.motor * 2.5) ?? 0),
      // 430.52(C)(1): the next standard rating where there is none of that size.
      limit: Math.max(
        (nextRating(most(largest), standard) ?? most(largest)) + others,
        nextRating(most(alone.motor), standard) ?? most(alone.motor),
        nextRating(out.design, standard) ?? 0,
      ),
    };
  }
  const marginFor = (['nec-motor', 'motor', 'charger', 'continuous'] as const).find((x) => reasons.has(x));
  return { ...out, ...(marginFor ? { marginFor } : {}) };
}

/** Below this a device is too small. One that feeds a single load may be as
 *  small as what flows; for several, what the tables would choose it for. */
export const leastFor = (need: Pick<LoadNeed, 'full' | 'design' | 'motor'>, loads: number, standard: SymbolStandard | undefined, fuse?: boolean): number =>
  loads > 1 || (standard === 'ansi' && (!need.motor || fuse)) ? need.design : need.full;

/** The rating for a need: the next standard one, or for motors by the NEC the
 *  one that lets them start. */
export function ratingFor(need: Pick<LoadNeed, 'design' | 'motor'>, standard: SymbolStandard | undefined, fuse?: boolean, least = 0): number | undefined {
  const next = nextRating(need.design, standard, least);
  return next !== undefined && need.motor && !fuse ? Math.max(next, ratingBelow(need.motor.usual) ?? 0) : next;
}

/** What the cable behind a device has to carry. */
export const cableNeed = (need: Pick<LoadNeed, 'design' | 'motor'>, device: number, standard: SymbolStandard | undefined, fuse?: boolean): number =>
  need.motor ? need.design : Math.max(device * (fuse && standard !== 'ansi' ? 1.6 / 1.45 : 1), need.design);

interface Need {
  phases: 1 | 3;
  volts: number;
  cosphi: number;
  /** Three-phase motors have no neutral. */
  neutral: boolean;
  lengthM?: number;
  /** Current the drop is worked out with. */
  dropAmps: number;
  dropLimit: number;
  type?: string;
  /** What the circuit is as large as. */
  circuitAmps: number;
}

const dropOf = (n: Need, size: string): VoltageDrop | undefined => {
  if (n.lengthM === undefined) return undefined;
  const volts = voltageDrop(size, { amps: n.dropAmps, lengthM: n.lengthM, phases: n.phases, cosphi: n.cosphi });
  return volts === undefined ? undefined : { volts, percent: (volts / n.volts) * 100, limit: n.dropLimit };
};
const dropFits = (n: Need, size: string) => {
  const d = dropOf(n, size);
  return !d || d.percent <= d.limit;
};

function iecCable(n: Need, carry: number, least: number): SizedCable | undefined {
  for (const s of MM2) {
    const ampacity = cableAmpacity(String(s), { phases: n.phases, type: n.type })!;
    if (s < least || ampacity < carry || !dropFits(n, String(s))) continue;
    const live = n.phases === 1 ? 2 : n.neutral ? 4 : 3;
    return {
      text: iecText(live, s),
      section: String(s),
      unit: 'mm²',
      ampacity,
    };
  }
  return undefined;
}

/** The cable of one cross-section as it is written here: "2.5" as "5G2.5". With
 *  `deviceAmps` for the earthing conductor of an American one. */
export function cableText(section: string, c: { standard: SymbolStandard | undefined; phases: 1 | 3; neutral: boolean; deviceAmps?: number }): string {
  const live = c.phases === 1 ? 2 : c.neutral ? 4 : 3;
  if (c.standard !== 'ansi') return iecText(live, Number(section));
  const i = awgIndex(section);
  const egc = EGC.find(([upTo]) => (c.deviceAmps ?? AWG[i][1]) <= upTo) ?? EGC[EGC.length - 1];
  return necText(live, i, Math.min(i, awgIndex(egc[1])));
}

/** The cross-sections of the tables, small to large. */
export const cableSections = (standard: SymbolStandard | undefined): readonly string[] =>
  standard === 'ansi' ? AWG.map((r) => r[0]) : MM2.map(String);

/** Table 54.2: as large as the line conductor up to 16, then 16, then half. */
function iecText(live: number, s: number): string {
  if (s <= 16) return `${live + 1}G${s}`;
  return `${live}×${s}+1×${s <= 35 ? 16 : MM2.find((p) => p >= s / 2)!}`;
}

const awgName = (k: number) => (AWG[k][3] >= 250000 ? `${AWG[k][0]} kcmil` : `#${AWG[k][0]} AWG`);
const necText = (live: number, i: number, ground: number) =>
  `${live}${AWG[i][3] >= 250000 ? '×' : ' '}${awgName(i)} + 1${AWG[ground][3] >= 250000 ? '×' : ' '}${awgName(ground)} G`;

function necCable(n: Need, carry: number, device: number): SizedCable | undefined {
  const column = necColumn(n.circuitAmps);
  const base = AWG.findIndex((r) => r[column] >= carry);
  if (base < 0) return undefined;
  const i = AWG.findIndex((r, k) => k >= base && dropFits(n, `#${r[0]}`));
  if (i < 0) return undefined;
  const table = EGC.find(([upTo]) => device <= upTo);
  if (!table) return undefined;
  // 250.122(B): in proportion to the circular mils when enlarged for the drop,
  // never larger than the line conductors (250.122(A)).
  const want = (AWG[awgIndex(table[1])][3] * AWG[i][3]) / AWG[base][3];
  const wanted = AWG.findIndex((r) => r[3] >= want * 0.999);
  const ground = wanted < 0 ? i : Math.min(i, wanted);
  const live = n.phases === 1 ? 2 : n.neutral ? 4 : 3;
  return {
    text: necText(live, i, ground),
    section: AWG[i][0],
    unit: AWG[i][3] >= 250000 ? 'kcmil' : 'AWG',
    ampacity: AWG[i][column],
  };
}

export function sizeCircuit(input: SizingInput): SizingResult {
  const { phases, volts, loadKind, fixed } = input;
  const nec = input.standard === 'ansi';
  if (volts !== undefined && volts > 1000) return { status: 'notSized', reason: 'high-voltage' };
  const loads = input.loads ?? [input];
  const missing: SizingInputName[] = [];
  if (!loads.length || loads.some((l) => !((l.kw ?? 0) > 0) && !((l.ratedAmps ?? 0) > 0))) missing.push('power');
  if (!volts || !(volts > 0)) missing.push('voltage');
  if (!phases) missing.push('phases');
  if (missing.length || !volts || !phases) return { status: 'missing', missing };

  const load = needOf(loads, { ...input, volts, phases })!;
  const { amps, full, design: designAmps, cosphiAssumed } = load;
  const cosphi = load.kw / load.kva;
  const motors = loads.every((l) => isMotor(l.loadKind));
  const lighting = !input.loads && loadKind === 'luminaire';

  const need: Need = {
    phases,
    volts,
    cosphi,
    neutral: !motors,
    lengthM: input.lengthM && input.lengthM > 0 ? input.lengthM : undefined,
    dropAmps: full,
    dropLimit: nec || lighting ? 3 : 5,
    type: input.cableType,
    circuitAmps: designAmps,
  };
  // Not required by the standards but what is installed: no 6 A breakers for a
  // whole circuit, 1.5 mm² (14 AWG) for lighting only.
  const least = nec ? (lighting || motors ? 15 : 20) : lighting ? 10 : 16;
  const shortCircuitOnly = !!load.motor && !input.fuse;
  const carryFor = (rating: number) => cableNeed(load, rating, input.standard, input.fuse);

  const warnings: SizingWarning[] = [];
  const leastDevice = leastFor(load, loads.length, input.standard, input.fuse);
  const hand = fixed?.size;
  const handAmpacity = hand ? cableAmpacity(hand, { phases, type: need.type, circuitAmps: designAmps }) : undefined;
  let device = fixed?.breaker;
  if (device === undefined) {
    device = ratingFor(load, input.standard, input.fuse, least);
    // A cable set by hand may be too small for the usual rating, and still
    // carry the load behind a smaller one.
    if (handAmpacity !== undefined && device !== undefined && !load.motor && carryFor(device) > handAmpacity) {
      const smaller = nextRating(designAmps, input.standard);
      if (smaller !== undefined && carryFor(smaller) <= handAmpacity) device = smaller;
    }
    if (device === undefined) return { status: 'outOfRange', of: 'breaker', amps, designAmps };
  } else if (device < leastDevice * 0.999) warnings.push('device-below-load');
  else if (load.motor && device > load.motor.limit) warnings.push('device-above-limit');

  // C is the general one; lighting has little inrush to ride through. Larger
  // breakers have settings, no letter.
  const breaker: SizedBreaker = { amps: device, ...(nec || input.fuse || device > LARGEST_MCB ? {} : { curve: lighting ? 'B' : 'C' }) };

  const carry = carryFor(device);
  let cable: SizedCable | undefined;
  let drop: VoltageDrop | undefined;
  if (hand) {
    const size = readCableSize(hand);
    if (!size || handAmpacity === undefined) warnings.push('cable-unread');
    else {
      cable = {
        text: hand,
        section: size.awg ?? String(size.mm2),
        unit: size.mm2 ? 'mm²' : AWG[awgIndex(size.awg!)][3] >= 250000 ? 'kcmil' : 'AWG',
        ampacity: handAmpacity,
      };
      drop = dropOf(need, hand);
      if (handAmpacity < carry * 0.999) warnings.push('cable-below-device');
      if (drop && drop.percent > drop.limit) warnings.push('drop-above-limit');
    }
  } else if (!inTables(need.type ?? '')) warnings.push('cable-unread');
  else {
    cable = nec ? necCable(need, carry, device) : iecCable(need, carry, lighting ? 1.5 : 2.5);
    if (!cable) return { status: 'outOfRange', of: 'cable', amps, designAmps, breaker };
    drop = dropOf(need, nec ? cable.text : cable.section);
  }
  const open = need.lengthM !== undefined && !!input.lengthOpen;
  // Over a part of the length it is not the drop.
  if (open && drop) drop = drop.percent > drop.limit ? { ...drop, atLeast: true } : undefined;
  return {
    status: 'sized',
    amps,
    designAmps,
    breaker,
    ...(cable ? { cable } : {}),
    ...(drop ? { drop } : {}),
    needs: { device: leastDevice, cable: carry },
    warnings,
    assumptions: {
      standard: nec ? 'NEC' : 'IEC 60364',
      installation: nec ? 'raceway' : 'B2',
      conductor: 'copper',
      insulation: nec ? (necColumn(designAmps) === 1 ? '60C' : '75C') : insulationOf(need.type),
      ambientC: 30,
      demand: input.demand ?? 1,
      cosphi,
      cosphiAssumed,
      margin: designAmps / amps,
      ...(load.marginFor ? { marginFor: load.marginFor } : {}),
      ...(shortCircuitOnly ? { shortCircuitOnly: true as const } : {}),
      unknown: need.lengthM === undefined || open ? ['length'] : [],
      ...(open ? { lengthOpen: true as const } : {}),
      notChecked: ['grouping', 'fault-loop', 'short-circuit'],
    },
  };
}
