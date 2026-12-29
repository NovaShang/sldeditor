/**
 * Sizing one circuit. The expected figures are those of the published tables:
 * IEC 60364-5-52:2009 Tables B.52.2 to B.52.5 and Annex G, NEC Tables 310.16,
 * 430.250, 250.122 and Chapter 9 Table 9, each worked out by hand here.
 */
import { describe, expect, it } from 'vitest';
import { wireParams } from '../../src/model';
import { withSizeUnit } from '../../src/model/wire-params';
import { cableAmpacity, necMotorAmps, nextRating, readCableSize, sizeCircuit, voltageDrop, type SizingInput, type SizingResult } from '../../src/lib/sizing';

type Sized = Extract<SizingResult, { status: 'sized' }>;
const size = (over: Partial<SizingInput>): SizingResult => sizeCircuit({ standard: 'iec', cosphi: 1, volts: 400, phases: 3, ...over });
const sized = (over: Partial<SizingInput>): Sized => {
  const r = size(over);
  expect(r.status, JSON.stringify(r)).toBe('sized');
  return r as Sized;
};
const nec = (over: Partial<SizingInput>) => sized({ standard: 'ansi', volts: 480, ...over });

describe('the tables', () => {
  it('column B2 of IEC 60364-5-52', () => {
    const b2 = (s: number, phases: 1 | 3, type?: string) => cableAmpacity(String(s), { phases, type });
    expect([1.5, 2.5, 4, 6, 10, 16, 25, 120].map((s) => b2(s, 1))).toEqual([16.5, 23, 30, 38, 52, 69, 90, 232]);
    expect([1.5, 2.5, 4, 6, 10, 16, 25, 120].map((s) => b2(s, 3))).toEqual([15, 20, 27, 34, 46, 62, 80, 206]);
    expect([2.5, 120].map((s) => b2(s, 3, 'YJV'))).toEqual([26, 268]);
    expect(b2(2.5, 1, 'N2XH')).toBe(30);
  });
  it('knows no aluminium, and nothing between the sizes', () => {
    expect(cableAmpacity('4×95', { phases: 3, type: 'YJLV22' })).toBeUndefined();
    expect(cableAmpacity('4×95', { phases: 3, type: 'NAYY-J' })).toBeUndefined();
    expect(cableAmpacity('4×97', { phases: 3 })).toBeUndefined();
  });
  it('NEC 310.16 by the rating of the device, 430.250 by the motor', () => {
    expect(cableAmpacity('#12 AWG', { phases: 3, circuitAmps: 20 })).toBe(20);
    expect(cableAmpacity('3#4/0', { phases: 3, circuitAmps: 225 })).toBe(230);
    expect(cableAmpacity('500 kcmil', { phases: 3, circuitAmps: 400 })).toBe(380);
    expect([necMotorAmps(10, 480, 3), necMotorAmps(10, 208, 3), necMotorAmps(5, 230, 1), necMotorAmps(500, 480, 3)]).toEqual([14, 30.8, 28, undefined]);
  });
  it('standard ratings', () => {
    expect([nextRating(43.6, 'iec'), nextRating(222, 'iec'), nextRating(41, 'ansi'), nextRating(9999, 'iec')]).toEqual([50, 250, 45, undefined]);
  });
  it('voltage drop by Annex G: 0.0225 Ω·mm²/m, twice the length for one phase', () => {
    // 2 × 0.0225 / 2.5 × 20 m × 13 A
    expect(voltageDrop('3G2.5', { amps: 13, lengthM: 20, phases: 1, cosphi: 1 })).toBeCloseTo(4.68, 6);
    // √3 × (0.0225 / 35 × 0.8 + 0.00008 × 0.6) × 100 m × 90 A
    expect(voltageDrop('4×35+1×16', { amps: 90, lengthM: 100, phases: 3, cosphi: 0.8 })).toBeCloseTo(8.7649, 3);
    // √3 × 2.0 Ω/kft × 100 ft × 16 A
    expect(voltageDrop('#12', { amps: 16, lengthM: 30.48, phases: 3, cosphi: 1 })).toBeCloseTo(5.5426, 3);
  });
});

describe('cables as they are written', () => {
  it.each([
    ['3G2.5', { runs: 1, mm2: 2.5 }], ['5G2,5 mm²', { runs: 1, mm2: 2.5 }], ['2.5', { runs: 1, mm2: 2.5 }], ['3×2.5', { runs: 1, mm2: 2.5 }],
    ['4×120+1×70 mm²', { runs: 1, mm2: 120 }], ['4x120+70', { runs: 1, mm2: 120 }], ['2×(4×95)', { runs: 2, mm2: 95 }], ['2x4x95', { runs: 2, mm2: 95 }],
    ['2 #12 AWG + 1 #12 AWG G', { runs: 1, awg: '12' }], ['3#4/0 AWG', { runs: 1, awg: '4/0' }], ['(2) 3#250 kcmil', { runs: 2, awg: '250' }],
    ['4×250 kcmil + 1 #4 AWG G', { runs: 1, awg: '250' }], ['12 AWG', { runs: 1, awg: '12' }],
  ])('%s', (text, want) => expect(readCableSize(text)).toEqual(want));
  it.each(['', 'YJV', '7 mm²', '#5 AWG', 'see note'])('not "%s"', (text) => expect(readCableSize(text)).toBeNull());
});

describe('IEC 60364', () => {
  it('EV charger 11 kW, three-phase: 15.9 A, the 20 A device of its makers, 5G2.5', () => {
    const r = sized({ kw: 11, lengthM: 15, loadKind: 'ev-charger' });
    expect(r.amps).toBeCloseTo(15.877, 2);
    expect(r).toMatchObject({ breaker: { amps: 20, curve: 'C' }, cable: { text: '5G2.5', section: '2.5', unit: 'mm²', ampacity: 20 }, warnings: [] });
    // √3 × 0.0225 / 2.5 × 15 × 15.877 = 3.71 V of 400
    expect(r.drop).toMatchObject({ percent: expect.closeTo(0.928, 2), limit: 5 });
  });
  it('lighting 0.9 kW, single-phase: B10 and 3G1.5, 3 % drop', () => {
    const r = sized({ kw: 0.9, volts: 230, phases: 1, lengthM: 30, loadKind: 'luminaire' });
    expect(r.amps).toBeCloseTo(3.913, 2);
    expect(r).toMatchObject({ breaker: { amps: 10, curve: 'B' }, cable: { text: '3G1.5', ampacity: 16.5 }, drop: { limit: 3 } });
  });
  it('water heater 3 kW, single-phase: C16 and 3G2.5', () => {
    expect(sized({ kw: 3, volts: 230, phases: 1, lengthM: 12, loadKind: 'heater' })).toMatchObject({ breaker: { amps: 16 }, cable: { text: '3G2.5', ampacity: 23 } });
  });
  it('a longer run takes a larger cable, and the device stays', () => {
    const at = (lengthM: number) => sized({ kw: 3, volts: 230, phases: 1, lengthM, loadKind: 'heater' });
    // 5 % of 230 V is 11.5 V: 2.5 mm² lasts to 49 m, 4 mm² to 78 m.
    expect([12, 48, 50, 77, 80].map((l) => at(l).cable!.section)).toEqual(['2.5', '2.5', '4', '4', '6']);
    expect(at(80).breaker.amps).toBe(16);
    expect(at(80).drop!.percent).toBeLessThanOrEqual(5);
  });
  it('a motor takes more than its shaft gives, and no neutral', () => {
    const r = sized({ kw: 15, cosphi: 0.85, loadKind: 'async-motor' });
    expect(r.amps).toBeCloseTo(25.47, 1);
    expect(r.designAmps).toBeCloseTo(31.84, 1);
    expect(r).toMatchObject({ breaker: { amps: 32 }, cable: { text: '4G6', ampacity: 34 }, assumptions: { marginFor: 'motor' } });
    expect(sized({ kw: 15, ratedAmps: 28, loadKind: 'async-motor' })).toMatchObject({ amps: 28, designAmps: 28, breaker: { amps: 32 } });
  });
  it('writes the protective conductor by Table 54.2', () => {
    const text = (kw: number) => sized({ kw }).cable!.text;
    // 55 A: 63 A needs 25 mm² (80 A). 159 A: 160 A needs 95. 130 A: 160 A.
    expect([text(38), text(110)]).toEqual(['4×25+1×16', '4×95+1×50']);
    expect(sized({ kw: 130 }).cable!.text).toBe('4×120+1×70');
  });
  it('a fuse needs more cable than a breaker: 1.6 / 1.45', () => {
    // 20 A × 1.103 = 22.1 A, and 2.5 mm² carries 20.
    expect(sized({ kw: 12 }).cable!.section).toBe('2.5');
    const f = sized({ kw: 12, fuse: true });
    expect(f.cable!.section).toBe('4');
    expect(f.breaker).toEqual({ amps: 20 });
  });
  it('goes with what was set by hand', () => {
    expect(sized({ kw: 11, fixed: { breaker: 32 } })).toMatchObject({ breaker: { amps: 32 }, cable: { section: '6' }, warnings: [] });
    expect(sized({ kw: 11, fixed: { breaker: 10 } }).warnings).toEqual(['device-below-load']);
    // 3G1.5 carries 16.5 A: a 16 A device.
    expect(sized({ kw: 3, volts: 230, phases: 1, fixed: { size: '3G1.5' } })).toMatchObject({ breaker: { amps: 16 }, warnings: [] });
    // 1.5 mm² with 15 A: a 10 A device still carries the load.
    expect(sized({ kw: 6, fixed: { size: '5G1.5' } })).toMatchObject({ breaker: { amps: 10 }, warnings: [] });
    expect(sized({ kw: 22, fixed: { size: '5G2.5' } })).toMatchObject({ breaker: { amps: 32 }, cable: { ampacity: 20 }, warnings: ['cable-below-device'] });
    const odd = sized({ kw: 6, fixed: { size: 'as built' } });
    expect(odd.warnings).toEqual(['cable-unread']);
    expect(odd.cable).toBeUndefined();
  });
  it('says what it took for granted', () => {
    expect(sized({ kw: 5, cosphi: undefined }).assumptions).toMatchObject({
      standard: 'IEC 60364', installation: 'B2', conductor: 'copper', insulation: 'PVC', ambientC: 30, demand: 1,
      cosphi: 0.9, cosphiAssumed: true, unknown: ['length'], notChecked: ['grouping', 'fault-loop', 'short-circuit'],
    });
    expect(sized({ kw: 5 }).drop).toBeUndefined();
  });
});

describe('what is not there is not made up', () => {
  it('names the missing inputs', () => {
    expect(sizeCircuit({ standard: 'iec' })).toEqual({ status: 'missing', missing: ['power', 'voltage', 'phases'] });
    expect(size({ lengthM: 20 })).toEqual({ status: 'missing', missing: ['power'] });
    expect(size({ kw: 5, phases: undefined })).toEqual({ status: 'missing', missing: ['phases'] });
    expect(size({ kw: 0 })).toEqual({ status: 'missing', missing: ['power'] });
  });
  it('high voltage is not for these tables', () => {
    expect(size({ kw: 500, volts: 10000 })).toEqual({ status: 'notSized', reason: 'high-voltage' });
  });
  it('says where the tables end', () => {
    expect(size({ kw: 400 })).toMatchObject({ status: 'outOfRange', of: 'cable', breaker: { amps: 630 } });
    expect(size({ kw: 5000 })).toMatchObject({ status: 'outOfRange', of: 'breaker' });
    // No cable holds the drop over 20 km.
    expect(size({ kw: 50, lengthM: 20000 })).toMatchObject({ status: 'outOfRange', of: 'cable' });
  });
});

describe('NEC', () => {
  it('125 % of the load, 60 °C column up to 100 A', () => {
    // 1.5 kW at 120 V: 12.5 A, 15.6 A with 125 %: 20 A and #12.
    expect(nec({ kw: 1.5, volts: 120, phases: 1 })).toMatchObject({ breaker: { amps: 20 }, cable: { text: '2 #12 AWG + 1 #12 AWG G', unit: 'AWG', ampacity: 20 } });
    // 30 kW at 480 V: 36.1 A, 45.1 A: 50 A, #6 (55 A), ground #10.
    const r = nec({ kw: 30 });
    expect(r.designAmps).toBeCloseTo(45.1, 1);
    expect(r).toMatchObject({ breaker: { amps: 50 }, cable: { text: '4 #6 AWG + 1 #10 AWG G', ampacity: 55 }, assumptions: { insulation: '60C' } });
    expect(r.breaker.curve).toBeUndefined();
  });
  it('75 °C above 100 A', () => {
    // 120 kW: 144.3 A, 180.4 A: 200 A, 3/0 (200 A), ground #6.
    expect(nec({ kw: 120 })).toMatchObject({ breaker: { amps: 200 }, cable: { text: '4 #3/0 AWG + 1 #6 AWG G', ampacity: 200 }, assumptions: { insulation: '75C' } });
    expect(nec({ kw: 160 }).cable!.text).toBe('4×250 kcmil + 1 #4 AWG G');
  });
  it('a motor by its tables: 10 hp at 460 V', () => {
    // FLC 14 A: conductor for 17.5 A is #12, breaker at most 35 A.
    // Ground #10 by the table, but never above the line conductors.
    const r = nec({ hp: 10, kw: 7.457, loadKind: 'async-motor' });
    expect(r).toMatchObject({ designAmps: 17.5, breaker: { amps: 35 }, cable: { text: '3 #12 AWG + 1 #12 AWG G' }, warnings: [], assumptions: { shortCircuitOnly: true, marginFor: 'nec-motor' } });
  });
  it('enlarges the ground with the conductors (250.122(B))', () => {
    const r = nec({ kw: 1.5, volts: 120, phases: 1, lengthM: 60 });
    expect(r.cable!.section).not.toBe('12');
    expect(r.cable!.text).toBe(`2 #${r.cable!.section} AWG + 1 #${r.cable!.section} AWG G`);
    expect(r.drop!.percent).toBeLessThanOrEqual(3);
  });
});

it('what it writes is a size the wire field takes, with its unit', () => {
  expect(wireParams('iec').some((f) => f.name === 'size')).toBe(true);
  expect(withSizeUnit('5G2.5', 'iec')).toBe('5G2.5 mm²');
  expect(withSizeUnit('4×120+1×70', 'iec')).toBe('4×120+1×70 mm²');
  expect(withSizeUnit('2 #12 AWG + 1 #12 AWG G', 'ansi')).toBe('2 #12 AWG + 1 #12 AWG G');
});

const motor = (kw: number, more: object = {}) => ({ kw, loadKind: 'async-motor', ...more });

describe('several loads on one device, each by its own rule', () => {
  it('IEC: every motor with its losses', () => {
    // 4 × 24.06 A × 1.25 = 120.3 A
    const r = sized({ loads: Array(4).fill(motor(15)) });
    expect(r).toMatchObject({ amps: expect.closeTo(96.2, 1), designAmps: expect.closeTo(120.3, 1), breaker: { amps: 125 } });
    expect(r.cable!.text).toBe('3×70+1×35');
    // One that has its current on the nameplate counts with that.
    expect(sized({ loads: [motor(15), motor(15, { ratedAmps: 28 })] }).designAmps).toBeCloseTo(30.07 + 28, 1);
    // A heater beside it has no losses to add, and needs a neutral.
    const mixed = sized({ loads: [motor(7.5), { kw: 10, loadKind: 'heater' }] });
    expect(mixed.designAmps).toBeCloseTo(15.04 + 14.43, 1);
    expect(mixed.cable!.text).toMatch(/^5G/);
  });
  it('one in a list is the same as one', () => {
    for (const standard of ['iec', 'ansi'] as const) {
      const one = size({ standard, volts: 480, cosphi: undefined, ...motor(7.5) });
      expect(size({ standard, volts: 480, loads: [motor(7.5)] })).toEqual(one);
    }
  });
  it('NEC: 125 % of the largest and the others, breaker by 430.62', () => {
    // 10 hp and 20 hp at 480 V: 14 and 27 A.
    const r = nec({ loads: [motor(7.457, { hp: 10 }), motor(14.914, { hp: 20 })] });
    expect(r.designAmps).toBeCloseTo(1.25 * 27 + 14);
    // 250 % of 27 A is 67.5, so 60; with 14 more 74, so 70.
    expect(r.breaker.amps).toBe(70);
    expect(r.cable).toMatchObject({ section: '6', ampacity: 55 });
    expect(r.assumptions).toMatchObject({ marginFor: 'nec-motor', shortCircuitOnly: true });
  });
  it('takes the share of each that runs at the same time', () => {
    expect(sized({ loads: [motor(15), motor(15, { demand: 0.5 })] }).designAmps).toBeCloseTo(30.07 * 1.5, 1);
    expect(sized({ kw: 20, demand: 0.5 }).amps).toBeCloseTo(sized({ kw: 10 }).amps);
  });
  it('says so when one of them gives no power', () => {
    expect(size({ loads: [motor(15), { loadKind: 'heater' }] })).toEqual({ status: 'missing', missing: ['power'] });
    expect(size({ loads: [] })).toEqual({ status: 'missing', missing: ['power'] });
  });
});

describe('an American motor', () => {
  const ten = motor(7.457, { hp: 10 });
  it('gets the cable of its current, whatever breaker is on it', () => {
    for (const breaker of [30, 40, 100, 110, 200]) expect(nec({ ...ten, fixed: { breaker } }).cable!.section, `${breaker}`).toBe('12');
  });
  it('no larger breaker makes any cable smaller', () => {
    for (const load of [{ kw: 60 }, { kw: 66 }, { kw: 75 }, motor(45)]) {
      let least = 0;
      for (const breaker of [90, 100, 110, 125, 150, 175, 200, 225, 250]) {
        const { cable } = nec({ ...load, fixed: { breaker } });
        const rank = ['14', '12', '10', '8', '6', '4', '3', '2', '1', '1/0', '2/0', '3/0', '4/0', '250', '300', '350', '400'].indexOf(cable!.section);
        expect(rank, `${load.kw} kW behind ${breaker} A`).toBeGreaterThanOrEqual(least);
        least = rank;
      }
    }
  });
  it('warns above what 430.52 allows, the next standard rating over 250 %', () => {
    expect(nec({ ...ten, fixed: { breaker: 35 } }).warnings).toEqual([]);
    expect(nec({ ...ten, fixed: { breaker: 40 } }).warnings).toEqual(['device-above-limit']);
    // 14 A × 3 = 42, so a fuse up to 45.
    expect(nec({ ...ten, fuse: true, fixed: { breaker: 45 } }).warnings).toEqual([]);
    expect(nec({ ...ten, fuse: true, fixed: { breaker: 50 } }).warnings).toEqual(['device-above-limit']);
  });
});

it('has nothing to say against what it picked itself', () => {
  const kws = [0.5, 1, 2.2, 5.5, 7.5, 11, 15, 22, 30, 37, 45, 55, 75, 90, 110];
  for (const standard of ['iec', 'ansi'] as const) for (const loadKind of ['load', 'heater', 'async-motor', 'ev-charger']) for (const fuse of [false, true]) for (const kw of kws) {
    const input = { standard, volts: standard === 'ansi' ? 480 : 400, phases: 3 as const, loadKind, kw, fuse, lengthM: 40 };
    const r = sizeCircuit(input);
    if (r.status !== 'sized') continue;
    const again = sizeCircuit({ ...input, fixed: { breaker: r.breaker.amps, size: r.cable!.text } });
    expect(again, JSON.stringify(input)).toMatchObject({ status: 'sized', warnings: [], cable: { section: r.cable!.section, ampacity: r.cable!.ampacity } });
  }
});

describe('vehicle chargers', () => {
  const charger = (kw: number, more: Partial<SizingInput> = {}) => sized({ cosphi: undefined, kw, loadKind: 'ev-charger', ...more });
  it('take their power at power factor 1, and the device made for them', () => {
    expect(charger(11, { lengthM: 25 })).toMatchObject({ breaker: { amps: 20 }, cable: { text: '5G2.5' } });
    expect(charger(22)).toMatchObject({ breaker: { amps: 40 }, cable: { text: '5G10' } });
    // 32.17 A by its rounded power: one of 32 A.
    expect(charger(7.4, { volts: 230, phases: 1 })).toMatchObject({ designAmps: 40, breaker: { amps: 40 } });
    expect(charger(7.4, { volts: 230, phases: 1, fixed: { breaker: 32 } }).warnings).toEqual([]);
    expect(charger(11.5, { standard: 'ansi', volts: 240, phases: 1 })).toMatchObject({ breaker: { amps: 60 } });
  });
  it('one with its power factor on the drawing keeps it', () => {
    expect(charger(11, { cosphi: 0.9 }).breaker.amps).toBe(25);
  });
});

it('rubber and aluminium cables are not read, and none is made up for them', () => {
  for (const cableType of ['H07RN-F', 'H05RR-F', 'NAYY-J', 'YJLV']) {
    expect(cableAmpacity('5G2.5', { phases: 3, type: cableType })).toBeUndefined();
    const auto = sized({ kw: 11, cableType });
    expect(auto).not.toHaveProperty('cable');
    expect(auto).toMatchObject({ breaker: { amps: 16 }, warnings: ['cable-unread'] });
    expect(sized({ kw: 11, cableType, fixed: { size: '5G4' } }).warnings).toEqual(['cable-unread']);
  }
  expect(cableAmpacity('5G2.5', { phases: 3, type: 'H07V-K' })).toBe(20);
});

it('aluminium loses more along the way: 0.036 Ω·mm²/m', () => {
  const at = { amps: 100, lengthM: 50, phases: 3 as const, cosphi: 1 };
  expect(voltageDrop('4×50', { ...at, type: 'NAYY' })! / voltageDrop('4×50', at)!).toBeCloseTo(0.036 / 0.0225);
  // The American tables here are for copper.
  expect(voltageDrop('#4/0 AWG', { ...at, type: 'AL' })).toBeUndefined();
});

it('no trip curve above 125 A', () => {
  expect(sized({ kw: 80 }).breaker).toEqual({ amps: 125, curve: 'C' });
  expect(sized({ kw: 90 }).breaker).toEqual({ amps: 160 });
});
