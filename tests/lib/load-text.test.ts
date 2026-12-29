/** One typed line as a load, in the languages of the editor. */
import { describe, expect, it } from 'vitest';
import type { Locale } from '../../src/i18n';
import { readLoadText, type LoadText } from '../../src/lib/load-text';

const read = (text: string, locale: Locale = 'en') => readLoadText(text, locale);
const nothingOdd = { notUnderstood: [] };

describe('reads kind, name, power and length', () => {
  it.each<[Locale, string, Partial<LoadText>]>([
    ['zh', '充电桩 11 kW 25 米', { kind: 'ev-charger', name: '充电桩', kw: 11, metres: 25 }],
    ['zh', '充电桩11kW25米', { kind: 'ev-charger', name: '充电桩', kw: 11, metres: 25 }],
    ['zh', '充电桩 １１ｋＷ ２５ 米', { kind: 'ev-charger', name: '充电桩', kw: 11, metres: 25 }],
    ['zh', '照明 900W', { kind: 'luminaire', name: '照明', kw: 0.9 }],
    ['zh', '三相水泵 7.5千瓦 40米', { kind: 'async-motor', name: '水泵', kw: 7.5, metres: 40, phases: 3 }],
    ['zh', '单相 插座 3kW', { kind: 'socket-outlet', name: '插座', kw: 3, phases: 1 }],
    ['en', 'EV charger 11kW 25m', { kind: 'ev-charger', name: 'EV charger', kw: 11, metres: 25 }],
    ['en', '5 hp pump', { kind: 'async-motor', name: 'pump', hp: 5, kw: 3.729 }],
    ['en', '1/2 hp fan, 40 ft', { kind: 'async-motor', name: 'fan', hp: 0.5, kw: 0.3729, metres: 12.2 }],
    ['en', 'Water heater 3 kW three-phase 12 m', { kind: 'heater', name: 'Water heater', kw: 3, phases: 3, metres: 12 }],
    ['en', 'Oven 9kW 3ph', { kind: 'heater', name: 'Oven', kw: 9, phases: 3 }],
    ['de', '2,2 kW Lüfter 14 m', { kind: 'async-motor', name: 'Lüfter', kw: 2.2, metres: 14 }],
    ['de', 'Umwälzpumpe 1,5 kW dreiphasig 18 Meter', { kind: 'async-motor', name: 'Umwälzpumpe', kw: 1.5, phases: 3, metres: 18 }],
    ['es', 'Bomba de agua 1,5 kW trifásica 30 metros', { kind: 'async-motor', name: 'Bomba de agua', kw: 1.5, phases: 3, metres: 30 }],
    ['pt', 'Chuveiro elétrico 5500 W monofásico', { kind: 'heater', name: 'Chuveiro elétrico', kw: 5.5, phases: 1 }],
    ['fr', 'Borne de recharge 7,4 kW 20 mètres monophasé', { kind: 'ev-charger', name: 'Borne de recharge', kw: 7.4, metres: 20, phases: 1 }],
    ['fr', 'éclairage 600 W', { kind: 'luminaire', name: 'éclairage', kw: 0.6 }],
    ['ru', 'Насос 5,5 кВт 35 м трёхфазный', { kind: 'async-motor', name: 'Насос', kw: 5.5, metres: 35, phases: 3 }],
    ['ja', '照明 900W 三相 20m', { kind: 'luminaire', name: '照明', kw: 0.9, phases: 3, metres: 20 }],
    ['ja', '単相 コンセント 1.5kW 10メートル', { kind: 'socket-outlet', name: 'コンセント', kw: 1.5, phases: 1, metres: 10 }],
    ['fa', 'پمپ ۵٫۵ کیلووات ۲۵ متر سه فاز', { kind: 'async-motor', name: 'پمپ', kw: 5.5, metres: 25, phases: 3 }],
    ['ar', 'مضخة ٧٫٥ كيلوواط ٣٠ متر', { kind: 'async-motor', name: 'مضخة', kw: 7.5, metres: 30 }],
    ['he', 'משאבה 5.5 קילוואט 25 מטר תלת פאזי', { kind: 'async-motor', name: 'משאבה', kw: 5.5, metres: 25, phases: 3 }],
    // Another language than the one of the interface.
    ['en', '充电桩 11 kW', { kind: 'ev-charger', name: '充电桩', kw: 11 }],
    ['zh', 'Wallbox 22 kW', { kind: 'ev-charger', name: 'Wallbox', kw: 22 }],
  ])('%s: %s', (locale, text, want) => {
    expect(read(text, locale)).toEqual({ ...nothingOdd, ...want });
  });
});

describe('separators', () => {
  it.each<[Locale, string]>([
    ...[',', '，', '、', ';', '；', '/', ', ', '， ', ' ; ', ' / ', '،'].map((c): [Locale, string] => ['zh', `充电桩${c}22kW${c}25米`]),
    ['zh', '充电桩(22kW)25米'],
    ['zh', '充电桩（22kW，25米）'],
    ['zh', '充电桩 功率22kW 线长25米'],
    ['zh', '22kW充电桩，长25米'],
  ])('%s: %s', (locale, text) => {
    expect(read(text, locale)).toEqual({ kind: 'ev-charger', name: '充电桩', kw: 22, metres: 25, notUnderstood: [] });
  });
  it('keeps the decimal comma', () => {
    expect(read('Pumpe,2,2 kW,14 m', 'de')).toMatchObject({ name: 'Pumpe', kw: 2.2, metres: 14, notUnderstood: [] });
    expect(read('Pumpe 2,2kW', 'de').kw).toBe(2.2);
    expect(read('EV charger,7.4kW,12.5m')).toMatchObject({ name: 'EV charger', kw: 7.4, metres: 12.5 });
  });
  it('says a number it cannot place, whatever stands before it', () => {
    for (const text of ['EV charger,22', 'EV charger 22', 'EV charger/22', '充电桩22', '充电桩，22']) {
      expect(read(text)).toMatchObject({ notUnderstood: ['22'] });
      expect(read(text).kw).toBeUndefined();
    }
  });
});

describe('phase, breaker and cable', () => {
  it.each<[string, Partial<LoadText>]>([
    ['Heater 2 kW L2', { name: 'Heater', kw: 2, phase: 'L2', phases: 1 }],
    ['Oven 9 kW L1 L2 L3', { name: 'Oven', kw: 9, phases: 3 }],
    ['照明，900W，L1，C16，3G2.5', { name: '照明', kw: 0.9, phase: 'L1', breaker: 16, tripCurve: 'C', size: '3G2.5 mm²' }],
    ['Sockets 3 kW 3x2,5 mm² 25m', { name: 'Sockets', kw: 3, size: '3×2.5 mm²', metres: 25 }],
    ['11kW EV', { kind: 'ev-charger', name: 'EV', kw: 11 }],
    ['Pump 4 kW 0.5km', { name: 'Pump', kw: 4, metres: 500 }],
    ['Pump .5 kW', { name: 'Pump', kw: 0.5 }],
    ['1#水泵 11kW', { name: '1#水泵', kw: 11 }],
  ])('%s', (text, want) => {
    expect(read(text)).toMatchObject({ ...nothingOdd, ...want });
  });
  it('a contradiction and a count are handed back', () => {
    expect(read('三相 充电桩 11kW L2')).toMatchObject({ phases: 3, notUnderstood: ['L2'] });
    expect(read('Pump 3x4 kW')).toMatchObject({ kw: 4, notUnderstood: ['3x'] });
    expect(read('Room B2 lighting 900 W')).toMatchObject({ name: 'Room B2 lighting', kw: 0.9 });
  });
});

describe('never assumes', () => {
  it.each(['Pump -5 kW', 'Pump −5 kW', 'Pump 1e3 kW', 'Pump 10-20 kW', 'Pump ,5 kW', 'Pump 0 kW'])('%s: no power', (text) => {
    const r = read(text);
    expect(r.kw).toBeUndefined();
    expect(r.notUnderstood).toHaveLength(1);
    expect(r.name).toBe('Pump');
  });
  it('has no power without a number, nor with a number that has no unit', () => {
    expect(read('Pump')).toEqual({ kind: 'async-motor', name: 'Pump', notUnderstood: [] });
    expect(read('EV charger 11 25m')).toEqual({ kind: 'ev-charger', name: 'EV charger', metres: 25, notUnderstood: ['11'] });
    expect(read('')).toEqual({ name: '', notUnderstood: [] });
  });
  it('keeps the name of a load it does not know, without a kind', () => {
    expect(read('Zorblax 4 kW')).toEqual({ name: 'Zorblax', kw: 4, notUnderstood: [] });
  });
  it('hands back what can be read two ways', () => {
    expect(read('Pump 1,250 W')).toMatchObject({ name: 'Pump', notUnderstood: ['1,250 W'] });
    expect(read('Pump 1,250 W').kw).toBeUndefined();
    expect(read('Pump 3 kW 5 kW')).toMatchObject({ kw: 3, notUnderstood: ['5 kW'] });
  });
  it('hands back other units and counts', () => {
    expect(read('Pump 2x 5 kW 400V')).toMatchObject({ name: 'Pump', kw: 5, notUnderstood: ['2x', '400V'] });
    expect(read('Heater 11 kVA')).toMatchObject({ name: 'Heater', notUnderstood: ['11 kVA'] });
  });
  it('takes an area or a cross-section for neither a length nor a power', () => {
    expect(read('Lighting 25 m² 900 W').metres).toBeUndefined();
    expect(read('Pump 4 kW 2.5 mm² 11kW25m').metres).toBe(25);
  });
  it('leaves numbers that belong to the name', () => {
    expect(read('Pump 2 5.5 kW 30 m')).toMatchObject({ name: 'Pump 2', kw: 5.5, metres: 30, notUnderstood: [] });
    expect(read('AHU-3 fan 4 kW')).toMatchObject({ name: 'AHU-3 fan', kw: 4, notUnderstood: [] });
  });
});
