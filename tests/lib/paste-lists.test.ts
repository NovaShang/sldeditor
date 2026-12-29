/**
 * Lists of loads the way people keep them, and what each has to come to. The
 * lists are made up. What stands beside them was written by hand, not taken
 * from a run: a circuit is "tag | load | kW | phases | breaker | cable | m |
 * demand", with what the list does not give left out.
 */

import { describe, expect, it } from 'vitest';
import type { Locale } from '../../src/i18n';
import { eachBy, otherTotal, readGrid, readRows, readTable, spreadCounts, unused, type PastedRow, type PasteField } from '../../src/lib/table-paste';

const T = (s: string) => s.trim().split('\n').map((l) => l.split('|').map((c) => c.trim()).join('\t')).join('\n');

interface Told {
  locale?: Locale;
  ansi?: boolean;
  /** Columns the user says, by their place. */
  say?: Record<number, PasteField>;
  three?: Record<number, 'group' | 'decimal'>;
  kv?: number;
  /** As it is, not cells between bars. */
  raw?: true;
}
function read(list: string, { locale = 'zh', ansi = false, say = {}, three = {}, kv, raw }: Told = {}) {
  const table = readTable(readGrid(raw ? list : T(list)), locale, ansi);
  for (const [i, field] of Object.entries(say)) Object.assign(table.columns[Number(i)], { field, sure: true, picked: true });
  for (const [i, is] of Object.entries(three)) table.columns[Number(i)].three = is;
  const rows = readRows(table, { kv: kv ?? (ansi ? 0.208 : 0.4), phases: 3, high: false, dc: false }, ansi ? ['A', 'B', 'C'] : ['L1', 'L2', 'L3'], locale, ansi);
  const kept = rows.filter((r) => r.is === 'circuit' || r.is === 'nameless');
  return {
    table,
    circuits: kept.map(line),
    /** "row.column: why" */
    asks: [...table.columns.flatMap((c, i) => (c.sure ? [] : [`${i}: ${c.why}`])), ...rows.filter((r) => r.is !== 'total' && r.is !== 'empty').flatMap((r) => r.doubts.flatMap((d) => (d.why === 'part' ? [] : [`${r.at}.${d.col}: ${d.why}`])))],
    out: rows.filter((r) => !kept.includes(r)).map((r) => r.is),
    unused: unused(table, rows, new Set(kept.map((r) => r.at))),
    rows,
  };
}
const line = ({ tag, circuit: c, demand, count }: PastedRow): string =>
  [
    tag, c.name, c.kw !== undefined && `${c.kw}`, c.phase ?? (c.poles ? `${c.poles}P` : c.phases && `${c.phases}~`),
    c.breaker !== undefined && `${c.tripCurve ?? ''}${c.breaker}A`, c.size && [c.cableType, c.size].filter(Boolean).join(' '), c.metres !== undefined && `${c.metres}m`,
    demand !== undefined && `×${demand}`, count > 1 && `${count} of it`,
  ]
    .filter(Boolean)
    .join(' | ');

describe('taken without a question', () => {
  it.each<[string, Told, string, string[], string[], string[]?]>([
    ['Russian', { locale: 'ru' }, `№ п/п|Наименование потребителя|Ру, кВт|Кс|cosφ|Iр, А|Фаза|Автомат|Марка и сечение кабеля|Длина, м
1|Освещение|1,2|0,9|0,95|5,7|A|C10 1P|ВВГнг(А)-LS 3х1,5|25
2|Розетки кухня|3,5|0,7|0,95|16,7|B|С25/1Р|ВВГнг-LS 3x2,5|30
3|Насос|7,5|0,8|0,85|13,4|ABC|D20 3P|ВВГнг-LS 5х4|42
|Итого|12,2|||||||`,
      ['Освещение | 1.2 | L1 | C10A | ВВГнг(А)-LS 3×1.5 | 25m | ×0.9', 'Розетки кухня | 3.5 | L2 | C25A | ВВГнг-LS 3×2.5 | 30m | ×0.7', 'Насос | 7.5 | 3~ | D20A | ВВГнг-LS 5×4 | 42m | ×0.8'],
      ['№ п/п', 'cosφ', 'Iр, А', 'Итого 12,2']],
    ['Spanish, thousands with a point', { locale: 'es' }, `Circuito|Descripción|Potencia (W)|Fases|Magnetotérmico|Longitud (m)
C1|Iluminación|1.200|Monofásico|10 A|15
C2|Tomas|3.450|1F+N|16 A|20
C3|Bomba|2.200|Trifásico|4P 16A C|35,5
TOTAL||6.850|||`,
      ['C1 | Iluminación | 1.2 | 1~ | 10A | 15m', 'C2 | Tomas | 3.45 | 1~ | 16A | 20m', 'C3 | Bomba | 2.2 | 4P | C16A | 35.5m'], ['TOTAL 6.850']],
    ['French, a thin space in the thousands', { locale: 'fr' }, `Repère|Désignation|Puissance (W)|Phase|Disjoncteur|Câble|Longueur
D1|Éclairage|1\u202f200|L1|10 A C|3G1,5|20 m
D2|Prises|3\u00a0500|L2|16A|3G2,5|25 m
D3|Four|7\u00a0200|Tri|C16|5G2,5 mm²|12 m`,
      ['D1 | Éclairage | 1.2 | L1 | C10A | 3G1.5 | 20m', 'D2 | Prises | 3.5 | L2 | 16A | 3G2.5 | 25m', 'D3 | Four | 7.2 | 3~ | C16A | 5G2.5 | 12m'], []],
    ['a German list in a Chinese editor', {}, `Bezeichnung|Leistung W|Absicherung|Leitung
Licht|1.200|B 10 A|NYM-J 3 x 1,5 mm²
Herd|11.000|3 x 16 A|NYM-J 5 x 2,5 mm²`,
      ['Licht | 1.2 | B10A | NYM-J 3×1.5', 'Herd | 11 | 3~ | 16A | NYM-J 5×2.5'], []],
    ['a decimal comma in an English editor', { locale: 'en' }, `Bezeichnung|Leistung kW|Absicherung
Licht|1,2|B 10 A
Herd|11,0|3 x 16 A
Motor|7,500|16A`,
      ['Licht | 1.2 | B10A', 'Herd | 11 | 3~ | 16A', 'Motor | 7.5 | 16A'], []],
    ['thousands in four ways', {}, `名称|功率(W)
照明|1,500
空调|12,000
插座|2 500
水泵|7,500.00`, ['照明 | 1.5', '空调 | 12', '插座 | 2.5', '水泵 | 7.5'], []],
    ['1, 2 and 3 under 相序 are the lines', {}, `回路|负荷|功率kW|相序
W1|照明|1|1
W2|插座|2|2
W3|空调|3|3`, ['W1 | 照明 | 1 | L1', 'W2 | 插座 | 2 | L2', 'W3 | 空调 | 3 | L3'], []],
    ['the setting before the type', {}, `回路|负荷|功率(kW)|断路器型号|整定电流(A)|电缆型号|截面
W1|照明|2|NXB-63|16|BV|3×2.5
W2|水泵|11|NXM-125S|32|YJV|5×6`, ['W1 | 照明 | 2 | 16A | BV 3×2.5', 'W2 | 水泵 | 11 | 3~ | 32A | YJV 5×6'], ['断路器型号'], ['1.6: cores']],
    ['the setting before the frame', {}, `回路|负荷|功率(kW)|断路器框架电流(A)|断路器整定电流(A)
W1|照明|2|63|16
W2|水泵|11|125|32`, ['W1 | 照明 | 2 | 16A', 'W2 | 水泵 | 11 | 32A'], ['断路器框架电流(A)']],
    ['a header over two lines', {}, `回路|负荷名称|功率(kW)||电缆|
||安装|计算|型号|截面
W1|照明|2|1.6|BV|3×2.5
W2|水泵|11|9|YJV|5×6`, ['W1 | 照明 | 2 | BV 3×2.5', 'W2 | 水泵 | 11 | 3~ | YJV 5×6'], ['计算功率(kW)'], ['1.5: cores']],
    ['totals are whole words', {}, `名称|功率kW
总照明|3
总配电箱|20
计算机房|5
计
合计功率|28`, ['总照明 | 3', '总配电箱 | 20', '计算机房 | 5'], ['计', '合计功率 28']],
    ['and in English', { locale: 'en' }, `Load|kW
Total station charger|1
Summer kitchen|3
Sump pump|1.1
Subtotal|5.1`, ['Total station charger | 1', 'Summer kitchen | 3', 'Sump pump | 1.1'], ['Subtotal 5.1']],
    ['and in German', { locale: 'de' }, `Verbraucher|kW
Gesamtbeleuchtung|1
Summerkreis|3
Summe|4`, ['Gesamtbeleuchtung | 1', 'Summerkreis | 3'], ['Summe 4']],
    ['a remark is no total', {}, `负荷|kW|备注
照明|1|合计3路
空调|3|小计见附表`, ['照明 | 1', '空调 | 3'], ['备注']],
    ['installed power, not the calculated one', {}, `名称|计算功率(kW)|安装功率(kW)
锅炉房|24|30
厨房|11|22`, ['锅炉房 | 30', '厨房 | 22'], ['计算功率(kW)']],
    ['breakers as they are written', {}, `负荷|kW|断路器
a|1|C型16A
b|2|16A C型
c|30|250A/3P(整定200A)
d|18.5|CDM3-100F/3300-50A
e|3|C20/2P+N`, ['a | 1 | C16A', 'b | 2 | C16A', 'c | 30 | 3~ | 200A', 'd | 18.5 | 50A', 'e | 3 | 2P | C20A'], ['250A', 'CDM3-100F/3300']],
    ['cables as they are written', {}, `负荷|kW|电缆
a|2|3(1×4)+PE4
b|90|2(YJV-4×70)
c|90|YJV-2(4×70)
d|1|ZR-BV-2.5`, ['a | 2 | 3~ | 3×(1×4)+PE4', 'b | 90 | 3~ | YJV 2×(4×70)', 'c | 90 | 3~ | YJV 2×(4×70)', 'd | 1 | ZR-BV 2.5'], [], ['0.2: cores']],
    ['figures under the total are no loads', {}, `名称|kW|断路器
照明|3|C16
水泵|5|C20
合计|8|
进线电流|15|
同时系数|0.8|`, ['照明 | 3 | C16A', '水泵 | 5 | C20A'], ['合计 8', '进线电流 15', '同时系数 0.8']],
    ['nor is a demand without a total', { locale: 'fr' }, `Repère|Désignation|Puissance (kW)|Disjoncteur
A|Four|3,2|C20
B|Salle|3|C16
Puissance foisonnée||5|`, ['A | Four | 3.2 | C20A', 'B | Salle | 3 | C16A'], ['Puissance foisonnée 5']],
    ['Nr holds the numbers, Stromkreis the loads', { locale: 'de' }, `Nr|Stromkreis|Leistung kW|LS
F1|Licht|1|B10
F2|Herd|9|B16/3`, ['F1 | Licht | 1 | B10A', 'F2 | Herd | 9 | 3~ | B16A'], []],
    ['a breaker that fits the large power', {}, `名称|kW|断路器
照明|1|C10
风机|2|C16
冷水机组|250|500A
消防泵|75|160A`, ['照明 | 1 | C10A', '风机 | 2 | C16A', '冷水机组 | 250 | 500A', '消防泵 | 75 | 160A'], []],
    ['2 and 2a, A and A1 are neighbours', { locale: 'en' }, `Ref|Load|kW
2|Pump|5
2a|Fan|5
A|Oven|9
A1|Lights|2`, ['2 | Pump | 5', '2a | Fan | 5', 'A | Oven | 9', 'A1 | Lights | 2'], []],
    ['a residual current in the breaker cell', {}, `名称|kW|断路器
甲|2|C16/2P/0.03A
乙|2|RCBO B16 30mA A`, ['甲 | 2 | 2P | C16A', '乙 | 2 | B16A'], []],
    ['a power that is a lot for its kind is said', {}, `名称|kW|断路器
照明|20|C10
办公照明|10|C20
插座|20|C16
水泵|15|C40`, ['照明 | 20 | C10A', '办公照明 | 10 | C20A', '插座 | 20 | C16A', '水泵 | 15 | C40A'], [], ['0.1: size', '2.1: size']],
    ['without a breaker as well', {}, `名称|kW
照明|20
插座|20
水泵|15`, ['照明 | 20', '插座 | 20', '水泵 | 15'], [], ['0.1: size', '1.1: size']],
    ['a small motor on three cores is on one phase', {}, `名称|kW|断路器|电缆
水泵|0.75|C10|3G1.5
排污泵|1.1|C16|BV-3×2.5
风机盘管|0.1|C10|3×1.5
补水泵|1.5|D10/3P|3×2.5
热水器|3|C16|3×4`, ['水泵 | 0.75 | 1~ | C10A | 3G1.5', '排污泵 | 1.1 | 1~ | C16A | BV 3×2.5', '风机盘管 | 0.1 | 1~ | C10A | 3×1.5', '补水泵 | 1.5 | 3~ | D10A | 3×2.5', '热水器 | 3 | C16A | 3×4'], [], ['0.3: cores', '1.3: cores', '2.3: cores']],
    ['+PE is a core, and a breaker carries one or three', {}, `名称|kW|断路器|电缆
泵1|3|D10|YJV-3×2.5+PE
泵2|3|D10|3×2.5+E
泵3|3|D10|3x1.5+N+PE
泵4|5.5|D16|3x4
泵5|7.5|D20|3x4
泵6|11|D25|3x6
泵7|3|D10|3×2.5
泵8|2.2|D10|3×2.5
泵9 380V|2.2|D10|3×2.5
泵10|7.5|D20/3P|3x4
泵11|5.5|D32|3G6
加热器|3|C10|3×2.5`, [
      '泵1 | 3 | 3~ | D10A | YJV 3×2.5+PE', '泵2 | 3 | 3~ | D10A | 3×2.5+E', '泵3 | 3 | 3~ | D10A | 3×1.5+N+PE',
      '泵4 | 5.5 | 3~ | D16A | 3×4', '泵5 | 7.5 | 3~ | D20A | 3×4', '泵6 | 11 | 3~ | D25A | 3×6', '泵7 | 3 | 3~ | D10A | 3×2.5',
      '泵8 | 2.2 | 1~ | D10A | 3×2.5', '泵9 380V | 2.2 | 3~ | D10A | 3×2.5', '泵10 | 7.5 | 3~ | D20A | 3×4', '泵11 | 5.5 | 1~ | D32A | 3G6', '加热器 | 3 | 3~ | C10A | 3×2.5',
    ], [], ['0.3: cores', '1.3: cores', '2.3: cores', '3.2: three', '4.2: three', '5.2: three', '6.2: three', '7.3: cores', '10.3: cores', '11.2: three']],
    ['nor is it with 400 V', {}, `名称|kW|电压|电缆
水泵|0.75|380V|3×1.5`, ['水泵 | 0.75 | 3~ | 3×1.5'], []],
    ['one letter over its parts', { locale: 'en' }, `Ref|Load|kW
A|Kitchen|16.2
A1|Oven|3.2
A2|Hob|7
B|Hall|3`, ['A | Kitchen | 16.2', 'A1 | Oven | 3.2', 'A2 | Hob | 7', 'B | Hall | 3'], [], ['0.2: parts']],
    ['added below the total', {}, `名称|kW
照明|3
插座|5
合计|8
充电桩|7
备用20%|1.6`, ['照明 | 3', '插座 | 5', '充电桩 | 7'], ['合计 8', '备用20% 1.6']],
    ['no word of a breaker', {}, `名称|kW|断路器
甲|2|40/0,03
乙|2|RCBO 40A 30mA
丙|2|2xC16`, ['甲 | 2 | 40A', '乙 | 2 | 40A', '丙 | 2'], [], ['0.2: rcbo', '2.2: unread']],
    ['a list that runs to the right', {}, `负荷|照明|插座|水泵
功率kW|2|3|7.5
断路器|16A|20A|25A`, ['照明 | 2 | 16A', '插座 | 3 | 20A', '水泵 | 7.5 | 25A'], []],
  ])('%s', (_, told, list, circuits, left, asks = []) => {
    const got = read(list, told);
    expect(got.asks).toEqual(asks);
    expect(got.circuits).toEqual(circuits);
    expect(got.unused).toEqual(left);
  });
});

describe('American panel schedules', () => {
  const us = { locale: 'en', ansi: true } as const;
  it('VA, BKR and POLE; the numbers of the other poles are no circuits', () => {
    const got = read(`CKT|DESCRIPTION|VA|POLE|BKR|WIRE
1|LIGHTING OFFICE|1,200|1|20|12
5|RTU-1|9,600|3|40|8
7|||||
9|||||
2|WATER HEATER|4,500|2|30|10
6|SPARE||1|20|
TOTAL||15,300|||`, us);
    // Apparent power at 0.9, a heater at 1.
    expect(got.circuits).toEqual(['1 | LIGHTING OFFICE | 1.08 | 1P | 20A | 12', '5 | RTU-1 | 8.64 | 3~ | 40A | 8', '2 | WATER HEATER | 4.5 | 2P | 30A | 10', '6 | SPARE | 1P | 20A']);
    expect(got.unused).toEqual(['7', '9', 'TOTAL 15,300']);
    expect(got.rows.map((r) => !!r.va)).toEqual([true, true, false, false, true, false, false]);
  });

  it('Load (VA), 20/1, feet', () => {
    const got = read(`Ckt No.|Load Description|Load (VA)|Bkr Amps/Poles|Length (ft)
1|Lighting|1,200|20A/1P|80 ft
3|Receptacles|1,500|20/1|100'
5|RTU-1|9,600|40/3|150 ft
2|Water heater|4.5 kW|30A-2P|60`, us);
    expect(got.asks).toEqual([]);
    expect(got.circuits).toEqual(['1 | Lighting | 1.08 | 1P | 20A | 24.4m', '3 | Receptacles | 1.35 | 1P | 20A | 30.5m', '5 | RTU-1 | 8.64 | 3~ | 40A | 45.7m', '2 | Water heater | 4.5 | 2P | 30A | 18.3m']);
  });

  it('both halves, the odd circuits left and the even ones right', () => {
    const got = read(`CKT|LOAD|KVA|BKR|P|A|B|C|P|BKR|KVA|LOAD|CKT
1|Lights|1.2|20|1|X|||1|20|1.5|Recept|2
3|RTU|3.0|40|3||X||2|30|2.4|WH|4`, us);
    expect(got.circuits).toEqual(['1 | Lights | 1.08 | 1P | 20A', '2 | Recept | 1.35 | 1P | 20A', '3 | RTU | 2.7 | 3~ | 40A', '4 | WH | 2.16 | 2P | 30A']);
  });

  it('240 V does not say how many lines, 120 V and 208 V 3PH do', () => {
    const got = read(`Description|Watts|Volts|Breaker
Dryer|5000|240|30A
Lighting|1200|120|20/1
Panel LP|24000|208V 3PH|100A/3P`, us);
    expect(got.asks).toEqual(['0.2: poles']);
    expect(got.circuits).toEqual(['Dryer | 5 | 30A', 'Lighting | 1.2 | 1P | 20A', 'Panel LP | 24 | 3~ | 100A']);
    expect(got.rows[0].open).toEqual(['phase']);
  });
});

describe('asked first', () => {
  it.each<[string, Told, string, string[], string[]]>([
    ['bare numbers that cannot all be kilowatts', {}, `名称|功率
照明|600
插座|2000
水泵|7.5`, ['1: unit'], ['照明', '插座', '水泵']],
    ['60, 40 and 90 kW of lamps and sockets', {}, `名称|功率
灯|60
排风扇|40
插座|90`, ['1: unit'], ['灯', '排风扇', '插座']],
    ['watts in a column of kilowatts', {}, `设备|功率(kW)
灯|300W
泵|3000
风机|2.2`, ['0.1: unit', '1.1: size'], ['灯 | 0.3', '泵', '风机 | 2.2']],
    ['1,500 beside 2.2 and 2,2', { locale: 'en' }, `Load|kW
Light|1,500
Pump|2.2
Oven|2,2`, ['0.1: two'], ['Light', 'Pump | 2.2', 'Oven | 2.2']],
    ['only 1 and 3 under 相别', {}, `回路|负荷|kW|相别
1|灯|1|1
2|泵|3|3`, ['3: phase'], ['灯 | 1', '泵 | 3']],
    ['cells against each other', {}, `负荷|功率kW|相|断路器
烤箱|9|L1|C16/3P
灯|1|三相|C10/1P
泵|2.2|三相|C10/2P`, ['0.2: against', '0.3: against', '1.2: against', '1.3: against', '2.2: against', '2.3: against'], ['烤箱 | 9 | C16A', '灯 | 1 | C10A', '泵 | 2.2 | C10A']],
    ['nothing but the calculated power', {}, `名称|计算功率(kW)
锅炉房|24
厨房|11`, ['1: calc'], ['锅炉房', '厨房']],
    ['a current that may be the load or the breaker', {}, `负荷|额定电流(A)|电缆
泵|32|YJV-5×6
灯|16|BV-3×2.5`, ['1: header', '0.2: cores'], ['泵 | 3~ | YJV 5×6', '灯 | BV 3×2.5']],
    ['errors, dates and a zero', {}, `回路|名称|功率kW|长度m|断路器
W1|照明|#REF!|25|C16
W2|插座|2|3月5日|C20
W3|空调|3|20|1-16
W4|泵|0|-|C25`, ['0.2: unread', '1.3: unread', '2.4: unread', '3.2: unread'], ['W1 | 照明 | C16A | 25m', 'W2 | 插座 | 2 | C20A', 'W3 | 空调 | 3 | 20m', 'W4 | 泵 | C25A']],
    ['a cable with a bracket too many', {}, `负荷|kW|电缆
泵|3|2(YJV-4×70`, ['0.2: unread'], ['泵 | 3']],
    ['a range of a motor breaker, and two powers', {}, `负荷|kW|断路器
泵|5.5|GV2-ME16C 9-14A
双速风机|4/6.5|C25`, ['0.2: unread', '1.1: unread'], ['泵 | 5.5', '双速风机 | C25A']],
  ])('%s', (_, told, list, asks, circuits) => {
    const got = read(list, told);
    expect(got.asks).toEqual(asks);
    expect(got.circuits).toEqual(circuits);
  });

  it('and taken as the user says', () => {
    const watts = `名称|功率
照明|600
插座|2000
水泵|7.5`;
    expect(read(watts, { say: { 1: 'powerMixed' } }).circuits).toEqual(['照明 | 0.6', '插座 | 2', '水泵 | 7.5']);
    expect(read(watts, { say: { 1: 'powerW' } }).circuits[1]).toBe('插座 | 2');
    const three = `Load|kW
Light|1,500
Pump|2.2
Oven|2,2`;
    expect(read(three, { locale: 'en', three: { 1: 'decimal' } }).circuits[0]).toBe('Light | 1.5');
    expect(read(three, { locale: 'en', three: { 1: 'group' }, say: { 1: 'power' } }).circuits[0]).toBe('Light | 1500');
    const phases = `负荷|kW|相别
灯|1|1
泵|3|3`;
    expect(read(phases, { say: { 2: 'phaseCount' } }).circuits).toEqual(['灯 | 1 | 1~', '泵 | 3 | 3~']);
    expect(read(phases, { say: { 2: 'phaseLine' } }).circuits).toEqual(['灯 | 1 | L1', '泵 | 3 | L3']);
  });

  it('floors are headings, a remark under the list is no circuit', () => {
    const got = read(`回路|负荷|功率kW|断路器
一层|||
W1|照明|2|16A
二层|||
W2|备用||16A
注：按规范取值|||`);
    expect(got.circuits).toEqual(['W1 | 照明 | 2 | 16A', 'W2 | 备用 | 16A']);
    expect(got.unused).toEqual(['一层', '二层', '注：按规范取值']);
  });

  it('several of one thing', () => {
    const got = read(`编号|设备名称|台数|单台功率(W)|总功率(W)|相别
1|LED灯|20|18|360|A相
4|水泵(一用一备)|2|7500|15000|ABC`);
    expect(got.asks).toEqual([]);
    expect(got.circuits).toEqual(['LED灯 | 0.018 | L1 | 20 of it', '水泵(一用一备) | 7.5 | 3~ | 2 of it']);
  });
});

/** What a list says of the residual current and the board as well. */
const whole = (r: PastedRow): string => {
  const rcd = r.noRcd ? 'none' : r.rcd && [r.rcd.mA && `${r.rcd.mA}mA`, r.rcd.type].filter(Boolean).join(' ');
  const text = line({ ...r, ...(r.tags ? { tag: r.tags.join('+') } : {}), ...(r.open.includes('phase') ? { circuit: { ...r.circuit, phase: 'open' } } : {}) });
  return (r.board ? `${r.board}: ` : '') + (rcd ? text.replace(/(\| [BCD]?[\d.]+A)(?= \||$)/, `$1 ${rcd}`) : text);
};

describe('24 lists of a second reader', () => {
  // Last: what is asked, or shown.
  it.each<[string, Told, string, string[], string[]]>([
    ['the load after a calculation, and a breaker with a residual current', {}, `序号|回路编号|相序|Pe(kW)|Kx|cosφ|Pjs(kW)|Ijs(A)|保护开关|导线规格及敷设|用途
1|N1|L1|0.8|1|0.9|0.8|4.04|iC65N-C16A/1P|WDZ-BYJ-3x2.5-JDG20-CC|一层走道照明
2|N2|L2、N|2.4|0.8|0.85|1.92|10.3|iC65N-C20A/2P+Vigi30mA|WDZ-BYJ-3x4-JDG20-WC|办公插座
3|N3|L1L2L3|15|1|0.8|15|28.5|NSX100F-TMD40/3P|WDZ-YJY-4x10+1x10-SC40|多联机外机
4|N4|L3|1.2|1|0.9|1.2|6.06|iC65N-C16A/1P|WDZ-BYJ-3x2.5-JDG20-CC|应急照明
5|N5||||||||iC65N-C16A/1P||备用`,
      ['N1 | 一层走道照明 | 0.8 | L1 | C16A | WDZ-BYJ 3×2.5 | ×1', 'N2 | 办公插座 | 2.4 | L2 | C20A 30mA | WDZ-BYJ 3×4 | ×0.8', 'N3 | 多联机外机 | 15 | 3~ | 40A | WDZ-YJY 4×10+1×10 | ×1', 'N4 | 应急照明 | 1.2 | L3 | C16A | WDZ-BYJ 3×2.5 | ×1', 'N5'], ['11: header', '4.9: unread']],
    ['the place of a breaker is no rating', { say: { 4: 'powerMixed' } }, `空开位置|用途|空开|线径|最大功率
1|总开关|2P 63A|10平方|
2|厨房插座|1P+N 20A 漏保|4平方|4400W
3|空调客厅|1P 25A|4平方|3匹
4|普通照明|1P10A|1.5平方|500
5|卫生间插座x2|1P+N 16A 漏保|2.5平方|3500`,
      ['总开关 | 2P | 63A | 10', '厨房插座 | 4.4 | 1P | 20A | 4', '空调客厅 | 2.237 | 1P | 25A | 4', '普通照明 | 0.5 | 1P | 10A | 1.5', '卫生间插座x2 | 3.5 | 1P | 16A | 2.5'], []],
    ['Italian', { locale: 'en' }, `Circuito|Descrizione|Potenza [kW]|Interruttore|Cavo|Lunghezza [m]
L1|Luci piano terra|0,8|1P+N C10|FG16OR16 3G1,5|25
P1|Prese cucina|3|1P+N C16|FG16OR16 3G2,5|18
M1|Pompa di calore|5,5|4P C25|FG16OR16 5G4|32
F1|Forno|3,2|1P+N C20|FG16OR16 3G4|14`,
      ['L1 | Luci piano terra | 0.8 | 1P | C10A | FG16OR16 3G1.5 | 25m', 'P1 | Prese cucina | 3 | 1P | C16A | FG16OR16 3G2.5 | 18m', 'M1 | Pompa di calore | 5.5 | 4P | C25A | FG16OR16 5G4 | 32m', 'F1 | Forno | 3.2 | 1P | C20A | FG16OR16 3G4 | 14m'], []],
    ['British: curve, rating, live and earth, points', { locale: 'en' }, `Way|Description|Type|Rating (A)|Cable (mm²)|RCD (mA)|Points
1L1|Lighting ground floor|B|6|1.5/1.0|30|12
1L2|Sockets ring|B|32|2.5/1.5|30|14
1L3|Shower 9.5kW|B|50|10/4|30|1
2|Heat pump 3ph|C|20|5 x 4.0 SWA|100|1
3L1|Spare|B|16|||`,
      ['1L1 | Lighting ground floor | L1 | B6A 30mA | 1.5/1', '1L2 | Sockets ring | L2 | B32A 30mA | 2.5/1.5', '1L3 | Shower | 9.5 | L3 | B50A 30mA | 10/4', '2 | Heat pump 3ph | 3~ | C20A 100mA | 5×4.0', '3L1 | Spare | L1 | B16A'], []],
    ['American: the load on each line', { locale: 'en', ansi: true }, `CKT|DESCRIPTION|BKR|POLES|PH A (KVA)|PH B (KVA)|PH C (KVA)|WIRE SIZE|CONDUIT
1|LTG - OPEN OFFICE|20|1|1.2|||12|3/4"
3|REC - BREAK ROOM|20|1||0.9||12|3/4"
5|AHU-1|60|3|5.5|5.5|5.5|6|1"
7||||||||
9||||||||
2|WATER HEATER|30|2|2.25|2.25||10|3/4"`,
      ['1 | LTG - OPEN OFFICE | 1.08 | A | 20A | 12', '3 | REC - BREAK ROOM | 0.81 | B | 20A | 12', '5 | AHU-1 | 14.85 | 3~ | 60A | 6', '2 | WATER HEATER | 4.5 | 2P | 30A | 10'], []],
    ['Brazilian: two of three lines are open', { locale: 'pt', kv: 0.22 }, `Circuito|Descrição|Tensão (V)|Potência (VA)|Fases|Disjuntor|Seção dos condutores (mm²)
1|Iluminação social|127|1200|R|1x10A|1,5
2|TUG cozinha|127|1.900|S|1x20A|2,5
3|Chuveiro|220|5500|RS|2x32A|6
4|Ar condicionado|220|1.400|ST|2x16A|2,5`,
      ['Iluminação social | 1.08 | L1 | 10A | 1.5', 'TUG cozinha | 1.71 | L2 | 20A | 2.5', 'Chuveiro | 5.5 | open | 32A | 6', 'Ar condicionado | 1.26 | open | 16A | 2.5'], ['2.4: lines', '3.4: lines']],
    ['Japanese: frame and trip, a diameter and a cross-section', { locale: 'ja' }, `回路番号|負荷名称|負荷容量(VA)|配線用遮断器|電線
1|1F 事務室 照明|1,200|MCCB 2P 50AF/20AT|VVF2.0-3C
2|1F コンセント|1,500|ELB 2P 50AF/20AT 30mA|VVF2.0-3C
3|空調機 3φ200V|5,500|MCCB 3P 50AF/30AT|CV5.5sq-3C`,
      ['1F 事務室 照明 | 1.08 | 2P | 20A | VVF 3×3.14', '1F コンセント | 1.35 | 2P | 20A 30mA | VVF 3×3.14', '空調機 3φ200V | 4.95 | 3~ | 30A | CV 3×5.5'], ['0.4: round', '1.4: round']],
    ['a list of motors, cores with a C', { locale: 'en' }, `Tag No.|Service|Duty/Standby|Rated kW|Absorbed kW|FLC (A)|Starter|Cable size|Cable length (m)
P-101A|Feed pump A|D|45|38.2|82|SD|3C x 35 + E|120
P-101B|Feed pump B|S|45|38.2|82|SD|3C x 35 + E|125
K-201|Compressor|D|132|118|230|VSD|2 x 3C x 70|85
M-301|Mixer|D|5.5|4.1|11|DOL|4C x 4|60`,
      ['P-101A | Feed pump A | 45 | 3~ | 3×35+E | 120m', 'P-101B | Feed pump B | 45 | 3~ | 3×35+E | 125m', 'K-201 | Compressor | 132 | 3~ | 2×(3×70) | 85m', 'M-301 | Mixer | 5.5 | 3~ | 4×4 | 60m'], []],
    ['Russian: the curve in words', { locale: 'ru' }, `№ гр.|Назначение|Руст, кВт|Ррасч, кВт|Iрасч, А|Аппарат защиты|Кабель|L, м
Гр.1|Освещение 1 этаж|0,65|0,6|2,9|ВА47-29 1P 10А х-ка C|ВВГнг(А)-LS 3х1,5|34
Гр.2|Розетки|2,2|1,8|8,6|АВДТ32 C16 30мА|ВВГнг(А)-LS 3х2,5|28
Гр.3|Электроплита|7|7|31,8|ВА47-29 2P 40А|ВВГнг(А)-LS 3х6|12
Гр.4|Вентиляция|3,0|2,4|4,6|ВА47-29 3P 10А х-ка D|ВВГнг(А)-LS 5х2,5|41`,
      ['Гр.1 | Освещение 1 этаж | 0.65 | 1P | C10A | ВВГнг(А)-LS 3×1.5 | 34m', 'Гр.2 | Розетки | 2.2 | C16A 30mA | ВВГнг(А)-LS 3×2.5 | 28m', 'Гр.3 | Электроплита | 7 | 2P | 40A | ВВГнг(А)-LS 3×6 | 12m', 'Гр.4 | Вентиляция | 3 | 3~ | D10A | ВВГнг(А)-LS 5×2.5 | 41m'], []],
    ['three numbers for three pumps, a board', {}, `配电箱编号|回路|设备|功率（KW）|电缆型号规格|断路器|数量|备注
2AP1|WP1~WP3|污水泵|2.2|WDZN-YJY-4×2.5|MA1-63D/3P 10A|3|两用一备
|WP4|电动卷帘门|0.75|WDZN-YJY-4×2.5|MA1-63C/3P 10A|1|
|WP5|风机控制箱 1AC1|18.5/6.5|WDZN-YJY-3×16+2×10|MM1-100/3P 50A|1|双速
|WE1|插座|1|WDZN-BYJ-3×2.5|MA1L-63C/2P 16A 30mA|1|`,
      ['2AP1: WP1+WP2+WP3 | 污水泵 | 2.2 | 3~ | 10A | WDZN-YJY 4×2.5 | 3 of it', '2AP1: WP4 | 电动卷帘门 | 0.75 | 3~ | 10A | WDZN-YJY 4×2.5', '2AP1: WP5 | 风机控制箱 1AC1 | 3~ | 50A | WDZN-YJY 3×16+2×10', '2AP1: WE1 | 插座 | 1 | 2P | 16A 30mA | WDZN-BYJ 3×2.5'], ['2.3: unread']],
    ['French: the curve in a column', { locale: 'fr' }, `Dép.|Désignation|P (kW)|U (V)|Cos φ|Ib (A)|Protection In (A)|Courbe|DDR|Câble U1000 R2V|L (m)
Q1|Éclairage bureaux|1,8|230|0,95|8,2|10|C|30 mA|3G1,5|42
Q2|PC informatique|3,5|230|0,9|16,9|20|C|30 mA type A|3G2,5|35
Q3|CTA|7,5|400|0,85|12,7|16|D|300 mA|5G2,5|60`,
      ['Q1 | Éclairage bureaux | 1.8 | 1~ | C10A 30mA | 3G1.5 | 42m', 'Q2 | PC informatique | 3.5 | 1~ | C20A 30mA A | 3G2.5 | 35m', 'Q3 | CTA | 7.5 | 3~ | D16A 300mA | 5G2.5 | 60m'], []],
    ['a Markdown table', { raw: true }, `| 回路 | 负荷 | 功率(kW) | 长度(m) |
|---|---|---|---|
| W1 | 照明 | 1.2 | 30 |
| W2 | 插座 | 2.5 | 25 |`,
      ['W1 | 照明 | 1.2 | 30m', 'W2 | 插座 | 2.5 | 25m'], []],
    ['B, B and C under Type are curves', { locale: 'en' }, `Circuit|Description|kW|Type|Rating
C1|Lighting|1.2|B|10A
C2|Sockets|3|B|32A
C3|Compressor|7.5|C|25A`,
      ['C1 | Lighting | 1.2 | B10A', 'C2 | Sockets | 3 | B32A', 'C3 | Compressor | 7.5 | C25A'], []],
    ['lamps and a small fan are not in kilowatts', {}, `名称|功率
走道灯|18
排气扇|35
灯箱|24`,
      ['走道灯', '排气扇', '灯箱'], ['1: unit']],
    ['type, cores and cross-section', {}, `回路|负荷|功率(kW)|导线型号|根数|截面(mm²)|管径
W1|照明|1|BV|3|2.5|PC20
W2|空调|5|BV|3|4|PC25`,
      ['W1 | 照明 | 1 | BV 3×2.5', 'W2 | 空调 | 5 | 1~ | BV 3×4'], ['1.5: cores']],
    ['connected and demand load', { locale: 'en' }, `Load|Connected Load (W)|Demand Load (W)|Breaker
Kitchen|12,000|7,800|3P 32A
Laundry|6,500|4,200|2P 32A`,
      ['Kitchen | 12 | 3~ | 32A', 'Laundry | 6.5 | 2P | 32A'], []],
    ['German volts and a raised two', { locale: 'de' }, `Nr|Verbraucher|Anschlusswert kW|Spannung|Sicherung|Zuleitung
1|Backofen|10,5|3x400 V|3x16 A gG|5x2,5²
2|Kühlzelle|1,8|230 V|C16|3x1,5²
3|Spülmaschine|9,0|3/N/PE 400V|NH00 25A|H07RN-F 5G4`,
      ['Backofen | 10.5 | 3~ | 16A | 5×2.5', 'Kühlzelle | 1.8 | 1~ | C16A | 3×1.5', 'Spülmaschine | 9 | 3~ | 25A | H07RN-F 5G4'], []],
    ['the poles of the breaker beside its rating', {}, `回路编号|用途|容量(kW)|断路器极数|断路器额定电流|电缆
B1|水泵房|22|3P|63|YJV-4×16
B2|值班照明|0.5|1P|16|BV-3×2.5`,
      ['B1 | 水泵房 | 22 | 3~ | 63A | YJV 4×16', 'B2 | 值班照明 | 0.5 | 1P | 16A | BV 3×2.5'], []],
    ['Spanish: horsepower and kilowatts, III', { locale: 'es' }, `Receptor|CV|kW|Nº fases|Sección|PIA
Bomba|3|2,2|III|4x2,5+TT|C16 III
Alumbrado||1,1|I|2x1,5+TT|C10 II`,
      ['Bomba | 2.2 | 3~ | C16A | 4×2.5+PE', 'Alumbrado | 1.1 | 2P | C10A | 2×1.5+PE'], []],
    ['areas with sums between them', {}, `区域|设备名称|功率(kW)|台数|合计(kW)
厨房|蒸饭柜|12|2|24
|消毒柜|3|1|3
|小计|||27
餐厅|空调|2.5|4|10
|小计|||10
总计||||37`,
      ['蒸饭柜 | 12 | 2 of it', '消毒柜 | 3', '空调 | 2.5 | 4 of it'], []],
    ['the current of the load is not the breaker', {}, `名称|计算电流A|整定值A|电缆
1#泵|42|63|YJV-4*16+E16
2#泵|21|32|YJV-4*6+E6`,
      ['1#泵 | 3~ | 63A | YJV 4×16+E16', '2#泵 | 3~ | 32A | YJV 4×6+E6'], ['0.3: cores', '1.3: cores']],
    ['two ratings, 4C 95mm2', { locale: 'en' }, `Item|Rating (kW)|Rating (A)|Cable
Chiller|90|200|4C 95mm2 XLPE
AHU|11|32|4C 6mm2`,
      ['Chiller | 90 | 3~ | 4×95', 'AHU | 11 | 3~ | 4×6'], ['2: header']],
    ['three phases and five wires', {}, `设备|功率|供电方式|距离|备注
注塑机|45KW|三相五线|60米|
冷水机|18.5kw|三相四线|约40m|
办公照明|2000w|单相|25|`,
      ['注塑机 | 45 | 3~ | 60m', '冷水机 | 18.5 | 3~', '办公照明 | 2 | 1~ | 25m'], ['1.3: unread']],
    ['of two breakers the lower one', {}, `回路|负荷|功率kW|上级开关|下级开关|电缆
W1|1#电梯|15|63A|40A|YJV-5×10
W2|消防泵|37|160A|100A|YJV-3×35+2×16`,
      ['W1 | 1#电梯 | 15 | 3~ | 40A | YJV 5×10', 'W2 | 消防泵 | 37 | 3~ | 100A | YJV 3×35+2×16'], []],
  ])('%s', (_, told, list, circuits, asks) => {
    const got = read(list, told);
    expect(got.rows.filter((r) => r.is === 'circuit' || r.is === 'nameless').map(whole)).toEqual(circuits);
    expect(got.asks).toEqual(asks);
  });
});

describe('34 lists of a third reader', () => {
  /** What the dialog starts with: circuits, what is asked ("each": what several
   *  of one thing are), the lines left out, kilowatts, another total. */
  interface Start {
    circuits: string[];
    asks?: string[];
    out?: string[];
    kw?: number;
    n?: number;
    theirs?: number;
  }
  it.each<[string, Told, string, Start]>([
    ['无, / and a bare 30 under RCD', {}, `回路编号|负荷名称|功率kW|断路器|漏电保护|电缆|长度m
N1|照明|1.5|C16/1P|无|BV-3×2.5|20
N2|普通插座|2.5|C20/2P|30mA|BV-3×4|25
N3|卫生间插座|2|C20/2P|30mA A型|BV-3×4|18
N4|厨房插座|3|C25/2P|30|BV-3×6|15
N5|中央空调|9|D25/3P|/|YJV-5×6|30
N6|电热水器|3|C20/2P|10mA|BV-3×4|12`, {
      circuits: ['N1 | 照明 | 1.5 | 1P | C16A none | BV 3×2.5 | 20m', 'N2 | 普通插座 | 2.5 | 2P | C20A 30mA | BV 3×4 | 25m', 'N3 | 卫生间插座 | 2 | 2P | C20A 30mA A | BV 3×4 | 18m', 'N4 | 厨房插座 | 3 | 2P | C25A 30mA | BV 3×6 | 15m', 'N5 | 中央空调 | 9 | 3~ | D25A none | YJV 5×6 | 30m', 'N6 | 电热水器 | 3 | 2P | C20A 10mA | BV 3×4 | 12m'],
      kw: 21,
    }],
    ['a British schedule: TP, the CPC, no RCD', { locale: 'en' }, `Way|Phase|Circuit description|OCPD type|BS EN|Rating (A)|kA|Live mm²|CPC mm²|RCD mA|Length m|Zs
1|L1|Lights GF|B|60898|6|6|1.5|1.0|30|22|1.2
1|L2|Lights 1F|B|60898|6|6|1.5|1.0|30|28|1.4
1|L3|Smoke alarms|B|60898|6|6|1.5|1.0|no|15|1.1
2|TP|Air conditioning|C|60898|25|10|4|4|none|34|0.6
3|L1|Kitchen ring|B|61009|32|6|2.5|1.5|30 A|40|0.7
3|L2|Cooker 10.5kW|B|60898|45|6|10|4.0|-|9|0.3`, {
      circuits: ['Lights GF | L1 | B6A 30mA | 1.5/1 | 22m', 'Lights 1F | L2 | B6A 30mA | 1.5/1 | 28m', 'Smoke alarms | L3 | B6A none | 1.5/1 | 15m', 'Air conditioning | 3~ | C25A none | 4/4 | 34m', 'Kitchen ring | L1 | B32A 30mA A | 2.5/1.5 | 40m', 'Cooker | 10.5 | L2 | B45A | 10/4 | 9m'],
    }],
    ['American: volts and one or three phases', { locale: 'en', ansi: true }, `Circuit No|Load Served|Volts|Phase|Amps|OCP|Wire|Ground|Conduit
1|Exhaust fan EF-1|120|1|4.4|15/1|12|12|3/4"
2,4|Unit heater UH-1|208|1|14.4|20/2|12|12|3/4"
6,8,10|Rooftop RTU-3|208|3|42|60/3|6|10|1"
12|Exit signs|120|1|0.8|20/1|12|12|3/4"`, {
      circuits: ['1 | Exhaust fan EF-1 | 1P | 15A | 12', '2,4 | Unit heater UH-1 | 2P | 20A | 12', '6,8,10 | Rooftop RTU-3 | 3~ | 60A | 6', '12 | Exit signs | 1P | 20A | 12'],
      asks: ['3: phase'],
    }],
    ['German: a load on each line, FI/LS', { locale: 'de' }, `Stromkreis|Verbraucher|L1 [kW]|L2 [kW]|L3 [kW]|Sicherung|FI/LS|Kabel
F1|Licht Büro|0,6|||B10|30mA Typ A|NYM-J 3x1,5
F2|Steckdosen||2,0||B16|30 mA Typ F|NYM-J 3x2,5
F3|Durchlauferhitzer|7|7|7|3xB32|-|NYM-J 5x6
F4|Server|||1,2|C16|nein|NYM-J 3x2,5`, {
      circuits: ['F1 | Licht Büro | 0.6 | L1 | B10A 30mA A | NYM-J 3×1.5', 'F2 | Steckdosen | 2 | L2 | B16A 30mA F | NYM-J 3×2.5', 'F3 | Durchlauferhitzer | 21 | 3~ | B32A | NYM-J 5×6', 'F4 | Server | 1.2 | L3 | C16A none | NYM-J 3×2.5'],
      kw: 24.8,
    }],
    ['a current under each line', {}, `回路|负荷|L1(A)|L2(A)|L3(A)|开关|电缆
W1|照明|8.2|||16A|BV-3×2.5
W2|空调||14.5||20A|BV-3×4
W3|水泵|22|22|22|40A/3P|YJV-4×10`, { circuits: ['W1 | 照明 | L1 | 16A | BV 3×2.5', 'W2 | 空调 | L2 | 20A | BV 3×4', 'W3 | 水泵 | 3~ | 40A | YJV 4×10'] }],
    ['a PDF, columns by spaces', { raw: true }, `回路  负荷名称  功率(kW)  断路器  电缆
WL1  公共照明  1.2  C16/1P  BV-3×2.5
WL2  风机  2.2  D10/3P  YJV-4×2.5
WL3  插座  2  C20/2P  BV-3×4`, { circuits: ['WL1 | 公共照明 | 1.2 | 1P | C16A | BV 3×2.5', 'WL2 | 风机 | 2.2 | 3~ | D10A | YJV 4×2.5', 'WL3 | 插座 | 2 | 2P | C20A | BV 3×4'], kw: 5.4 }],
    ['a PDF, one space and no header', { raw: true }, `WL1 公共照明 1.2 C16/1P BV-3×2.5
WL2 风机 2.2 D10/3P YJV-4×2.5
WL3 插座 2 C20/2P BV-3×4`, { circuits: ['WL1 | 公共照明 | 1P | C16A | BV 3×2.5', 'WL2 | 风机 | 3~ | D10A | YJV 4×2.5', 'WL3 | 插座 | 2P | C20A | BV 3×4'], asks: ['2: header'] }],
    ['Spanish: simultaneity, the current, a total', { locale: 'es' }, `Nº|Receptor|Pot. (W)|Cos φ|Coef. simult.|I (A)|Sección|Protección|Dif.
1|Alumbrado|1.850|0,95|1|8,5|3G1,5|10A|30mA AC
2|Tomas corriente|3.680|1|0,6|16|3G2,5|16A|30mA AC
3|Ascensor|7.500|0,85|1|12,7|5G6|4x25A C|300mA A
Total||13.030||||||`, {
      circuits: ['Alumbrado | 1.85 | 1~ | 10A 30mA AC | 3G1.5 | ×1', 'Tomas corriente | 3.68 | 1~ | 16A 30mA AC | 3G2.5 | ×0.6', 'Ascensor | 7.5 | 4P | C25A 300mA A | 5G6 | ×1'],
      out: ['total'], kw: 13.03,
    }],
    ['French: kVA, Long.', { locale: 'fr' }, `Repère|Libellé|Puissance (kVA)|Nb pôles|Calibre|Type câble|Section|Long.
C1|Chauffage bureau|2,5|2|16|U1000R2V|3G2,5|22
C2|Onduleur|10|4|32|U1000R2V|5G6|15
C3|Eclairage|0,4|2|10|U1000R2V|3G1,5|48`, { circuits: ['C1 | Chauffage bureau | 2.5 | 2P | 16A | U1000R2V 3G2.5 | 22m', 'C2 | Onduleur | 9 | 4P | 32A | U1000R2V 5G6 | 15m', 'C3 | Eclairage | 0.36 | 2P | 10A | U1000R2V 3G1.5 | 48m'], kw: 11.86 }],
    ['Japanese: frame and trip, 100 V, 無', { locale: 'ja', kv: 0.2 }, `盤名|回路No.|負荷名称|電圧(V)|相|容量(kVA)|主幹/分岐|極数|AF/AT|漏電
L-1|1|電灯 1F|100|1φ|1.2|分岐|1|50/20|無
|2|コンセント 1F|100|1φ|1.5|分岐|1|50/20|30mA
|3|エアコン|200|3φ|5.0|分岐|3|50/30|30mA`, { circuits: ['L-1: 電灯 1F | 1.08 | 1P | 20A none', 'L-1: コンセント 1F | 1.35 | 1P | 20A 30mA', 'L-1: エアコン | 4.5 | 3~ | 30A 30mA'], kw: 6.93 }],
    ['a number alone between W and kW', {}, `设备名称|数量|功率|电压|备注
射灯|30|7W|220V|餐区
冰柜|2|350|220V|后厨
电磁炉|1|15kW|380V|后厨
排烟风机|1|4|380V|屋面
POS机|3|50W|220V|`, { circuits: ['射灯 | 0.007 | 1~ | 30 of it', '冰柜 | 1~ | 2 of it', '电磁炉 | 15 | 3~', '排烟风机 | 3~', 'POS机 | 0.05 | 1~ | 3 of it'], asks: ['1.2: mixed', '3.2: mixed', 'each'] }],
    ['sections with their sums, a number of circuits', {}, `序号|名称|安装容量kW|回路数|总容量kW
一|照明部分|||12
1|一层照明|2|3|6
2|二层照明|2|3|6
二|动力部分|||26
3|水泵|11|1|11
4|电梯|15|1|15
|合计|||38`, { circuits: ['一层照明 | 2 | 3 of it', '二层照明 | 2 | 3 of it', '水泵 | 11', '电梯 | 15'], out: ['section', 'section', 'total'], n: 8, kw: 38 }],
    ['In beside Ir, a section with N and PE', { locale: 'fr' }, `Départ|Utilisation|In|Ir|Section Ph/N/PE
D1|TGBT annexe|100|80|4x25+16
D2|Pompe à chaleur|40|32|5G10
D3|Prises atelier|20|20|3G2,5`, { circuits: ['D1 | TGBT annexe | 3~ | 80A | 4×25+16', 'D2 | Pompe à chaleur | 3~ | 32A | 5G10', 'D3 | Prises atelier | 1~ | 20A | 3G2.5'], asks: ['0.4: cores', '1.4: cores'] }],
    ['a row without a name', {}, `回路|名称|kW|开关|长度
1|办公室照明|1.20|16|35.0
2||3.00|20|42.0
3|会议室空调|5.50|25|28.0
4|备用||16|`, { circuits: ['办公室照明 | 1.2 | 16A | 35m', '3 | 20A | 42m', '会议室空调 | 5.5 | 3~ | 25A | 28m', '备用 | 16A'], asks: ['2.3: three'], kw: 9.7 }],
    ['diversity, and the load after it', { locale: 'en' }, `Load|Qty|Unit load kW|Total kW|Diversity|After diversity kW|Phase
EV charger 7.4kW|4|7.4|29.6|0.5|14.8|1
Lighting|1|6|6|0.9|5.4|3
AHU|2|5.5|11|0.8|8.8|3`, { circuits: ['EV charger 7.4kW | 7.4 | ×0.5 | 4 of it', 'Lighting | 6 | ×0.9', 'AHU | 5.5 | ×0.8 | 2 of it'], asks: ['6: phase'], n: 7, kw: 46.6 }],
    ['ticks under A, B and C', {}, `回路|用途|A|B|C|功率|开关
W1|照明|√|||1.2|C16
W2|插座||√||2|C20
W3|空调|√|√|√|9|C20/3P`, { circuits: ['W1 | 照明 | 1.2 | L1 | C16A', 'W2 | 插座 | 2 | L2 | C20A', 'W3 | 空调 | 9 | 3~ | C20A'], kw: 12.2 }],
    ['the load on a line, or on all three', {}, `回路|用途|A相(kW)|B相(kW)|C相(kW)|三相(kW)|断路器
W1|照明|1.2||||16A
W2|插座||2|||20A
W3|空调||||9|25A/3P`, { circuits: ['W1 | 照明 | 1.2 | L1 | 16A', 'W2 | 插座 | 2 | L2 | 20A', 'W3 | 空调 | 9 | 3~ | 25A'], kw: 12.2 }],
    ['the power there was and the one added', {}, `名称|原有功率|新增功率|断路器
照明|3|1.5|C16
插座|4|2|C20`, { circuits: ['照明 | C16A', '插座 | C20A'], asks: ['1: header', '2: header'] }],
    ['German: Nennstrom and Char.', { locale: 'de' }, `Pos.|Bezeichnung|Nennstrom|Char.|Pole|Leitung
1|Licht Flur|10|B|1|3x1,5
2|Herd|16|B|3|5x2,5
3|Wallbox 11 kW|20|C|3|5x4
4|Reserve|16|B|1|`, { circuits: ['Licht Flur | 1P | B10A | 3×1.5', 'Herd | 3~ | B16A | 5×2.5', 'Wallbox | 11 | 3~ | C20A | 5×4', 'Reserve | 1P | B16A'], kw: 11 }],
    ['numbers under Load beside a description', { locale: 'en' }, `Circuit|Description|Load|Breaker
1|Lighting|1.2|10A
2|Sockets|3|20A
3|Pump|5.5|16A`, { circuits: ['Lighting | 10A', 'Sockets | 20A', 'Pump | 16A'], asks: ['2: unit'] }],
    ['1 over 1.1 and 1.2', {}, `编号|用电设备|功率(kW)|备注
1|生活水泵房|30|
1.1|1#水泵|15|
1.2|2#水泵|15|备用
2|空调|60|
2.1|冷水机组|45|
2.2|冷冻泵|15|`, { circuits: ['1.1 | 1#水泵 | 15', '1.2 | 2#水泵 | 15', '2.1 | 冷水机组 | 45', '2.2 | 冷冻泵 | 15'], out: ['section', 'section'], kw: 90 }],
    ['the power of each circuit', {}, `用途|回路数|每回路功率(kW)|断路器|电缆
照明|4|1.2|C16/1P|BV-3×2.5
插座|6|2|C20/2P|BV-3×4`, { circuits: ['照明 | 1.2 | 1P | C16A | BV 3×2.5 | 4 of it', '插座 | 2 | 2P | C20A | BV 3×4 | 6 of it'], n: 10, kw: 16.8 }],
    ['frames and trip units', {}, `负荷|功率(kW)|断路器
a|15|100A/40A
b|15|3P-63
c|15|100/3P 整定50A
d|15|NSX160N TM125D
e|15|63A(50A)`, { circuits: ['a | 15 | 40A', 'b | 15 | 3~ | 63A', 'c | 15 | 3~ | 50A', 'd | 15 | 125A', 'e | 15 | 50A'], kw: 75 }],
    ['cables in other orders', {}, `负荷|功率(kW)|电缆
a|2|2.5mm²×3
b|15|3*16+2*10
c|15|4x1c16
d|30|YJV-0.6/1kV-3x25+2x16
e|2|BV2.5
f|30|YJV-4x35+E16`, { circuits: ['a | 2 | 3×2.5', 'b | 15 | 3~ | 3×16+2×10', 'c | 15 | 3~ | 4×(1×16)', 'd | 30 | 3~ | YJV-0.6/1kV 3×25+2×16', 'e | 2 | BV 2.5', 'f | 30 | 3~ | YJV 4×35+E16'], kw: 94 }],
    ['American wires with their conduit', { locale: 'en', ansi: true }, `CKT|Load|VA|BKR|Wire
1|Lighting|1200|20/1|3-#12, 3/4"C
3|Panel A|18000|60/3|4-#4, 1-#10G, 1-1/4"C
2|Receptacles|1080|20/1|2#12,1#12G
4|Copier|1500|20/1|#10 CU`, { circuits: ['1 | Lighting | 1.08 | 1P | 20A | 3-#12, 3/4"C', '3 | Panel A | 16.2 | 3~ | 60A | 4-#4, 1-#10G, 1-1/4"C', '2 | Receptacles | 0.972 | 1P | 20A | 2#12,1#12G', '4 | Copier | 1.35 | 1P | 20A | #10 CU'] }],
    ['half a horsepower', { locale: 'en', ansi: true }, `Load|HP|Length (ft)|Breaker
Pump|5|120|30A/3P
Fan|1/2|60|15A/1P
Mixer|7 1/2|80|40A/3P`, { circuits: ['Pump | 3.729 | 3~ | 30A | 36.6m', 'Fan | 0.3729 | 1P | 15A | 18.3m', 'Mixer | 5.593 | 3~ | 40A | 24.4m'] }],
    ['a number and nothing but the total', {}, `名称|数量|总功率(kW)
灯具|40|1.6
水泵|2|15
风机|3|6.6`, { circuits: ['灯具 | 0.04 | 40 of it', '水泵 | 7.5 | 2 of it', '风机 | 2.2 | 3 of it'], asks: ['each'], kw: 23.2 }],
    ['24 lamps of 12 W', { locale: 'en' }, `Item|Qty|Watts each|Total watts
Downlight|24|12|288
Oven|2|3500|7000
Fridge|1|400|400`, { circuits: ['Downlight | 0.012 | 24 of it', 'Oven | 3.5 | 2 of it', 'Fridge | 0.4'], asks: ['each'], kw: 7.688 }],
    ['a sum without a word', {}, `负荷|功率(kW)|断路器
照明|1|16A
插座|2|20A
|3|`, { circuits: ['照明 | 1 | 16A', '插座 | 2 | 20A'], out: ['total'], kw: 3 }],
    ['German: g and Pges', { locale: 'de' }, `Verbraucher|Leistung [kW]|g|Pges [kW]|Absicherung
Maschine 1|22|0,7|15,4|50 A
Maschine 2|15|0,7|10,5|35 A
Licht|3.500|1|3,5|16 A`, { circuits: ['Maschine 1 | 22 | 50A | ×0.7', 'Maschine 2 | 15 | 35A | ×0.7', 'Licht | 16A | ×1'], asks: ['2.1: two'], kw: 37 }],
    ['Russian: twelve lamps', { locale: 'ru' }, `Наименование|Кол-во|Мощность, Вт|Напряжение|Автомат
Светильник|12|36|220|10А
Насос|1|5500|380|16А
Кондиционер|2|2200|220|16А`, { circuits: ['Светильник | 0.036 | 1~ | 10A | 12 of it', 'Насос | 5.5 | 3~ | 16A', 'Кондиционер | 2.2 | 1~ | 16A | 2 of it'], asks: ['each'] }],
    ['10 kV on a board of 400 V', {}, `回路|负荷|电压|容量(kVA)|开关
G1|1#变压器|10kV|1000|630A
G2|2#变压器|10kV|1000|630A`, { circuits: ['G1 | 1#变压器 | 900 | open | 630A', 'G2 | 2#变压器 | 900 | open | 630A'], asks: ['0.2: unread', '1.2: unread'] }],
    ['between A and B', {}, `负荷|功率(kW)|相别|断路器
电焊机|10|AB|C40/2P
灯|1|A|C10
炉|6|B|C32/1P
泵|4|ABC|C16/3P`, { circuits: ['电焊机 | 10 | open | C40A', '灯 | 1 | L1 | C10A', '炉 | 6 | L2 | C32A', '泵 | 4 | 3~ | C16A'], asks: ['0.2: lines'], kw: 21 }],
    ['French: a column of curves, non', { locale: 'fr' }, `Circuit|Désignation|Puissance (W)|Disjoncteur|Courbe|Différentiel|Section (mm²)|Longueur (m)
1|Éclairage|1 500|10|B|30 mA AC|1,5|25
2|Prises|3 500|20|C|30 mA A|2,5|30
3|Four|7 000|32|C|non|6|12`, { circuits: ['Éclairage | 1.5 | B10A 30mA AC | 1.5 | 25m', 'Prises | 3.5 | C20A 30mA A | 2.5 | 30m', 'Four | 7 | 3~ | C32A none | 6 | 12m'], asks: ['2.3: three'], kw: 12 }],
    ['American: a title, notes and the connected load', { locale: 'en', ansi: true }, `PANEL LP-1 208Y/120V 3PH 4W|||||
CKT|DESCRIPTION|LOAD (VA)|TRIP|POLES|PHASE
1|Lighting|960|20|1|A
3|Lighting|840|20|1|B
2|Dishwasher|1800|20|1|A
4,6|Dryer|5000|30|2|BC
NOTES: 1. ALL WIRE CU|||||
CONNECTED LOAD|8600||||`, { circuits: ['1 | Lighting | 0.864 | A | 20A', '3 | Lighting | 0.756 | B | 20A', '2 | Dishwasher | 1.62 | A | 20A', '4,6 | Dryer | 4.5 | 2P | 30A'], out: ['heading', 'total'], kw: 7.74 }],
  ])('%s', (_, told, list, want) => {
    const { rows, asks, table } = read(list, told);
    const kept = rows.filter((r) => r.is === 'circuit' || r.is === 'nameless');
    const each = eachBy(table, kept);
    const adds = spreadCounts(kept, each ?? 'each');
    expect(kept.map(whole)).toEqual(want.circuits);
    expect([...asks, ...(each ? [] : ['each'])]).toEqual(want.asks ?? []);
    expect(rows.filter((r) => !kept.includes(r)).map((r) => r.is)).toEqual(want.out ?? []);
    if (want.kw !== undefined) expect(adds.reduce((sum, r) => sum + (r.circuit.kw ?? 0), 0)).toBeCloseTo(want.kw, 3);
    if (want.n !== undefined) expect(adds).toHaveLength(want.n);
    // Whatever total there is agrees.
    expect(otherTotal(rows, adds)).toBe(null);
  });
});

describe('lines over others, and cells to be decided', () => {
  const kinds = (list: string, told: Told = {}) => read(list, told).rows.map((r) => (r.doubts.some((d) => d.why === 'parts') ? 'parts?' : r.is));
  it.each<[string, string, string[]]>([
    ['not their sum: it is asked', `编号|名称|kW\n1|泵房|30\n1.1|泵|15\n1.2|泵|22`, ['parts?', 'circuit', 'circuit']],
    ['A over A1 and A2', `编号|名称|kW\nA|一层|5\nA1|灯|2\nA2|插座|3\nB|二层|4\nB1|灯|1\nB2|插座|3`, ['section', 'circuit', 'circuit', 'section', 'circuit', 'circuit']],
    ['numerals that number the circuits', `序号|名称|kW\n一|照明|2\n二|插座|3\n三|空调|5`, ['circuit', 'circuit', 'circuit']],
    ['1 is not over 11', `编号|名称|kW\n1|灯|2\n10|泵|1\n11|泵|1`, ['circuit', 'circuit', 'circuit']],
    ['a numeral before the name', `名称|kW|断路器\n一、照明|3|\n走道|1|C10\n大厅|2|C16\n二、动力|11|\n水泵|11|C32`, ['section', 'circuit', 'circuit', 'section', 'circuit']],
    ['nothing numbered, every line with its sum', `名称|kW|断路器\n照明|3|\n走道|1|C10\n大厅|2|C16\n动力|26|\n水泵|11|C32\n电梯|15|C40`, ['section', 'circuit', 'circuit', 'section', 'circuit', 'circuit']],
    ['the same without anything else to tell: by chance, for all one knows', `名称|kW\n照明|3\n走道|1\n大厅|2\n动力|26\n水泵|11\n电梯|15`, ['circuit', 'circuit', 'circuit', 'circuit', 'circuit', 'circuit']],
    ['a sum by chance is left alone', `名称|kW\n泵|4\n风机|2\n插座|2`, ['circuit', 'circuit', 'circuit']],
    ['a section that says another sum', `序号|名称|kW\n一|照明|9\n1|走道|1\n2|大厅|2`, ['section', 'circuit', 'circuit']],
  ])('%s', (_, list, want) => expect(kinds(list)).toEqual(want));

  it('set in under the line above', () => {
    const table = readTable(readGrid('Load\tkW\nGround floor\t5\n  Lights\t2\n  Sockets\t3', true), 'en');
    const rows = readRows(table, { kv: 0.4, phases: 3, high: false, dc: false }, ['L1', 'L2', 'L3'], 'en');
    expect(rows.map((r) => [r.is, r.circuit.name])).toEqual([['section', 'Ground floor'], ['circuit', 'Lights'], ['circuit', 'Sockets']]);
  });

  it('one far above the rest, and much on one phase', () => {
    expect(read('负荷|kW\n灯|1\n插座|2\n泵|550').asks).toEqual(['2.1: far']);
    const one = read('负荷|kW|相\n灯|1|L1\n炉|30|L2\n泵|30|三相');
    expect(one.asks).toEqual(['1.1: single']);
    expect(one.rows[1].doubts[0].must).toBe(true);
  });

  it('is taken once it is said to be right', () => {
    const table = readTable(readGrid('负荷\tkW\n泵\t3000\n灯\t1'), 'zh');
    const rows = (ok?: string[]) => readRows({ ...table, ok }, { kv: 0.4, phases: 3, high: false, dc: false }, ['L1', 'L2', 'L3'], 'zh');
    expect([rows()[0].circuit.kw, rows()[0].doubts.length]).toEqual([undefined, 1]);
    expect([rows(['0.1'])[0].circuit.kw, rows(['0.1'])[0].doubts.length]).toEqual([3000, 0]);
  });

  it('says it when the total of the list is another', () => {
    const { rows } = read('负荷|kW\n灯|1\n泵|11\n合计|90');
    expect(otherTotal(rows, rows.filter((r) => r.is === 'circuit'))).toEqual({ value: 90, va: false });
    const parts = read('区域|负荷|kW\n厨房|灶|3\n|灯|1\n|小计|4\n大厅|灯|2\n|小计|2').rows;
    expect(otherTotal(parts, parts.filter((r) => r.is === 'circuit'))).toBe(null);
  });

  it('a cable of which only a part is read is marked on its cell', () => {
    const { rows } = read('负荷|kW|电缆\n灯|1|BV-3×2.5-SC20');
    expect(rows[0].doubts).toEqual([{ col: 2, why: 'part', either: ['BV 3×2.5', 'SC20'], used: true }]);
  });
});
