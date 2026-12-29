/** Lists of loads as they come out of spreadsheets. */

import { describe, expect, it } from 'vitest';
import { readHeader } from '../../src/lib/table-headers';
import { eachBy, readGrid, readRows, readTable, spreadCounts, unused } from '../../src/lib/table-paste';
import type { Locale } from '../../src/i18n';

const SUPPLY = { kv: 0.4, phases: 3 as const, high: false, dc: false };
const NAMES = ['L1', 'L2', 'L3'];
const read = (text: string, locale: Locale = 'zh', ansi = false) => {
  const table = readTable(readGrid(text), locale, ansi);
  const rows = readRows(table, SUPPLY, NAMES, locale, ansi);
  return { table, rows, fields: table.columns.map((c) => c.field), asks: table.columns.some((c) => !c.sure) || rows.some((r) => r.is !== 'total' && r.doubts.some((d) => !d.used || d.must)) || !eachBy(table, rows), circuits: rows.filter((r) => r.is === 'circuit').map((r) => r.circuit) };
};

describe('headers', () => {
  it.each([
    ['回路', 'name'], ['负荷名称', 'load'], ['功率', 'power'], ['功率(kW)', 'power'], ['功率/W', 'powerW'], ['安装容量 kW', 'power'], ['容量（kW）', 'power'], ['kW', 'power'],
    ['数量', 'count'], ['相', 'phase'], ['相序', 'phase'], ['电压 V', 'volts'], ['断路器/开关', 'breaker'], ['空开', 'breaker'], ['漏电保护', 'rcd'], ['需要系数', 'demand'], ['需要系数Kx', 'demand'],
    ['电缆', 'cable'], ['导线型号及规格', 'cable'], ['截面 mm²', 'cable'], ['长度/m', 'length'], ['长度（米）', 'length'], ['计算电流 A', 'other'], ['备注', 'other'], ['序号', 'other'], ['总功率', 'powerAll'],
    ['Circuit', 'name'], ['Load description', 'load'], ['Rated power [kW]', 'power'], ['Power, W', 'powerW'], ['HP', 'hp'], ['Qty', 'count'], ['Phase', 'phase'], ['Voltage', 'volts'],
    ['Breaker (A)', 'breaker'], ['MCB rating', 'breaker'], ['RCD', 'rcd'], ['Demand factor', 'demand'], ['Cable size (mm2)', 'cable'], ['Length (m)', 'length'], ['Length (ft)', 'feet'], ['Remarks', 'other'],
    ['Verbraucher', 'load'], ['Leistung [kW]', 'power'], ['Leitungslänge (m)', 'length'], ['Potencia (kW)', 'power'], ['Longitud', 'length'], ['Disjuntor', 'breaker'], ['Potência', 'power'],
    ['Puissance (kW)', 'power'], ['Câble', 'cable'], ['Мощность, кВт', 'power'], ['Длина, м', 'length'], ['Автомат', 'breaker'], ['負荷名称', 'load'], ['電力(kW)', 'power'], ['長さ', 'length'],
    ['توان (kW)', 'power'], ['طول کابل', 'length'], ['القدرة', 'power'], ['الطول', 'length'], ['הספק', 'power'], ['אורך', 'length'],
  ])('%s', (text, field) => expect(readHeader(text)).toMatchObject({ field, sure: true }));

  it('a unit right behind a Chinese word', () => {
    expect(readHeader('功率kW')).toEqual({ field: 'power', sure: true, unit: 'kW' });
    expect(readHeader('长度m', true)).toEqual({ field: 'length', sure: true });
    expect(readHeader('功率W')?.field).toBe('powerW');
  });

  it('asks where a word means more than one thing', () => {
    for (const w of ['额定电流', '容量', 'Rating', 'Type']) expect(readHeader(w)?.sure, w).toBe(false);
    expect(readHeader('Length', true)?.sure).toBe(false);
    expect(readHeader('Hersteller-Nr. XY')).toBeNull();
  });
});

describe('a pasted list', () => {
  it('Chinese headers, units in cells and in headers, blanks', () => {
    const { circuits, asks, rows } = read('负荷名称\t功率(kW)\t相\t断路器\t电缆\t长度/m\r\n和面机\t2.2\tL2\tC16\t3G2.5\t14\r\n醒发箱\t1800 W\t\t\t\t16米\r\n洗碗机\t６．０\t三相\t\t5×4\t\r\n排油烟机\t\t—\t\t\t19\r\n');
    // Watts under a header of kilowatts: read as they stand, and asked.
    expect(asks).toBe(false);
    expect(rows.flatMap((r) => r.doubts)).toEqual([{ col: 1, why: 'unit', used: true }]);
    expect(circuits).toEqual([
      { name: '和面机', kw: 2.2, phases: 1, phase: 'L2', breaker: 16, tripCurve: 'C', size: '3G2.5', metres: 14 },
      { name: '醒发箱', kw: 1.8, metres: 16 },
      { name: '洗碗机', kw: 6, phases: 3, size: '5×4' },
      { name: '排油烟机', metres: 19 },
    ]);
    expect(rows.every((r) => !r.unread.length)).toBe(true);
  });

  it('English headers, volts, a total and a title', () => {
    const { table, circuits, asks, rows } = read('Panel DB-1\t\t\t\t\nNo.\tLoad\tPower (W)\tVoltage\tLength\n1\tOven\t9,000\t400\t15\n2\tFridge\t1,500\t230 V\t18\nTotal\t\t10,500\t\t', 'en');
    expect(asks).toBe(false);
    expect(circuits).toMatchObject([{ name: 'Oven', kw: 9, phases: 3, metres: 15 }, { name: 'Fridge', kw: 1.5, phases: 1, metres: 18 }]);
    expect(unused(table, rows, new Set([0, 1]))).toEqual(['No.', 'Total 10,500', 'Panel DB-1']);
  });

  it('decimal commas in CSV with semicolons, quotes and line breaks in cells', () => {
    expect(read('Verbraucher;Leistung [kW];Länge\nLüfter;2,2;14\nPumpe;1,5;20', 'de').circuits).toMatchObject([{ name: 'Lüfter', kw: 2.2, metres: 14, kind: 'async-motor' }, { kw: 1.5 }]);
    expect(readGrid('"a ""b""\nc"\t1\n1/2" pipe\t2')).toEqual([['a "b" c', '1'], ['1/2" pipe', '2']]);
    expect(readGrid('Fan,"2.2",14\nPump,1.5,20')).toEqual([['Fan', '2.2', '14'], ['Pump', '1.5', '20']]);
    expect(readGrid('Lüfter 2,2 kW\nPumpe 1,5 kW')).toEqual([['Lüfter 2,2 kW'], ['Pumpe 1,5 kW']]);
  });

  it('without a header takes what says itself what it is, and asks about the rest', () => {
    const a = read('和面机\t2.2 kW\tL2\t14 m\n醒发箱\t1.8kW\tL1\t16m');
    // Without a header it is looked at first, with nothing left to decide.
    expect([a.fields, a.asks, a.table.columns.every((c) => c.sure)]).toEqual([['load', 'power', 'phase', 'length'], false, true]);
    const b = read('和面机\t2.2\t14\n醒发箱\t1.8\t16');
    expect([b.fields, b.asks]).toEqual([['load', 'unknown', 'unknown'], true]);
    expect(b.circuits[0]).toEqual({ name: '和面机' });
    expect(read('WL1\t照明\tC10\nWL2\t插座\tC16').fields).toEqual(['name', 'load', 'breaker']);
  });

  it('lines of text, one load to a line', () => {
    const { circuits, asks, rows } = read('充电桩 11 kW 25 米\n水泵 4kW 三相 30米');
    expect([asks, rows.flatMap((r) => r.doubts)]).toEqual([false, []]);
    expect(circuits).toMatchObject([{ kind: 'ev-charger', name: '充电桩', kw: 11, metres: 25 }, { name: '水泵', kw: 4, phases: 3, metres: 30 }]);
    expect(read('水泵 4\n风机 5').asks).toBe(true);
  });

  it('asks about unknown columns, cells and headings, and says which', () => {
    const { table, rows, asks } = read('负荷\t功率 kW\t编码\n一层\t\t\n空调\t2.5\tX1\n风机\tabc\tX2');
    expect(asks).toBe(true);
    expect(table.columns[2]).toEqual({ title: '编码', field: 'unknown', sure: false, why: 'header' });
    expect(rows.map((r) => r.is)).toEqual(['heading', 'circuit', 'circuit']);
    expect(rows[2].unread).toEqual([1]);
    expect(rows[2].circuit.kw).toBeUndefined();
    // Watts under a bare "功率".
    expect(read('负荷\t功率\n空调\t2500\n风机\t1100').fields[1]).toBe('unknown');
  });

  it('several of one thing: so many circuits, or one with all of the power', () => {
    const { rows, asks } = read('设备\t数量\t功率 kW\n空调\t3\t2.5\n烤箱\t1\t9');
    expect(asks).toBe(true);
    expect(spreadCounts(rows, 'each').map((r) => [r.circuit.name, r.circuit.kw])).toEqual([['空调 1', 2.5], ['空调 2', 2.5], ['空调 3', 2.5], ['烤箱', 9]]);
    expect(spreadCounts(rows, 'one').map((r) => [r.circuit.name, r.circuit.kw])).toEqual([['空调', 7.5], ['烤箱', 9]]);
    const all = read('设备\t数量\t总功率 kW\n空调\t3\t7.5');
    expect(spreadCounts(all.rows, 'one')[0].circuit.kw).toBe(7.5);
  });

  it('demand factor and residual current have a place of their own', () => {
    const { rows, table } = read('负荷\t功率 kW\t需要系数\t漏电\t断路器\n空调\t2.5\t0.8\t30 mA A\tNXB-63 C16/1P\n');
    expect(rows[0]).toMatchObject({ demand: 0.8, rcd: { mA: 30, type: 'A' }, circuit: { breaker: 16, phases: 1 }, left: ['NXB-63'] });
    expect(unused(table, rows, new Set([0]))).toEqual(['NXB-63']);
  });
});
