/**
 * The words people put over the columns of a load list, in the languages of the
 * editor. Chinese and English thoroughly, the others as such lists have them.
 */

import type { LocaleKey } from '../i18n';
import { messages } from '../i18n/messages';

/** What a column of a pasted table is. */
export type PasteField =
  | 'name' | 'load' | 'power' | 'powerW' | 'hp' | 'powerVA' | 'powerKVA'
  /** A number alone is in watts where it is too large for kilowatts. */
  | 'powerMixed'
  | 'powerAll' | 'powerAllW' | 'count' | 'demand'
  /** 1, 2 and 3 are the lines; or 1 and 3 say how many phases. */
  | 'phase' | 'phaseLine' | 'phaseCount' | 'poles' | 'volts'
  | 'breaker' | 'rcd' | 'cable' | 'cableType' | 'length' | 'feet'
  /** The trip curve of the breaker: B, C, D. */
  | 'curve'
  /** How many cores the cable has, beside its cross-section. */
  | 'cores'
  /** The load on one line each: an American schedule, "PH A (KVA)". */
  | 'powerA' | 'powerB' | 'powerC'
  /** The load of three phases together, beside those. */
  | 'power3'
  /** Which lines it is on: a tick or a current under each. */
  | 'onA' | 'onB' | 'onC'
  /** The protective conductor of the cable beside it, in mm². */
  | 'earth'
  /** The board or busbar the circuit is on. */
  | 'board'
  /** Understood, and nothing the drawing takes: a serial number, a remark, a
   *  current, which is worked out. */
  | 'other'
  /** Nobody could tell. */
  | 'unknown';

type Word = Exclude<PasteField, 'powerW' | 'powerMixed' | 'powerAllW' | 'phaseLine' | 'hp' | 'feet' | 'unknown' | 'powerA' | 'powerB' | 'powerC' | 'power3' | 'onA' | 'onB' | 'onC'> | 'circuits' | 'each' | 'ask' | 'calc' | 'breakerSet' | 'breakerType' | 'breakerFrame';

/** `ask`: a word that means now one thing and now another. */
const WORDS: Record<Word, string> = {
  name: `bmk|betriebsmittelkennzeichen|betriebsmittel|回路|回路号|回路编号|回路名|支路|支路编号|出线回路|配电回路|线路编号|编号|回路序号|迴路|circuit|circuit no|circuit number|circuit id|circuit ref|ckt|ckt no|cct|way|way no|feeder|feeder no|tag|ref
    |circuito|n circuito|número de circuito|num circuito|circuito nº|départ|n de circuit|repère|stromkreis|stromkreisnummer|stromkreis nr|abgang|kreis|回路番号|回路no|分岐|цепь|номер цепи|линия|№ линии|группа|№ группы|отходящая линия|مدار|شماره مدار|فیدر|الدائرة|رقم الدائرة|دائرة|دارة|מעגל|מספר מעגל|מס מעגל
    |circuito n|dép|départ n|№ гр|гр|номер группы|設備編號|设备编号|用电设备编号|回路番號|equipment no|equipment id|equipment tag|tag no|tag number|item no|item tag|kreis nr|linea`,
  load: `负荷|负载|负荷名称|负载名称|负荷类型|用电设备|用电负荷|用电设备名称|设备|设备名称|名称|用途|回路用途|回路名称|回路说明|供电范围|供电对象|说明|描述|电器|负荷描述|負荷|設備|設備名稱|名稱
    |load|load name|load description|description|desc|name|equipment|equipment name|device|device name|appliance|item|served|area served|load served|circuit description|circuit name|purpose|usage|consumer|machine
    |carga|cargas|descripción|descripcion|nombre|equipo|receptor|uso|descrição|descricao|nome|equipamento|charge|récepteur|désignation|designation|nom|équipement|équipements|libellé|usage
    |verbraucher|bezeichnung|benennung|gerät|last|beschreibung|name der last|負荷名称|負荷名|名称|機器|機器名|設備名|用途|нагрузка|наименование|потребитель|электроприемник|электроприёмник|оборудование|назначение|описание
    |наименование потребителя|назначение линии|наименование нагрузки|потребители|service|serves|serving|utilisation|utilización|utilização|utenza|utenze|descrizione|carico|nombre del circuito|connected equipment|room name|荷重名
    |بار|نام بار|تجهیز|تجهیزات|شرح|نام|مصرف کننده|الحمل|اسم الحمل|الوصف|الجهاز|المعدة|المعدات|الاسم|عומס|עומס|שם העומס|תיאור|ציוד|שם|צרכן`,
  each: `每回路功率|每回路容量|每路功率|每路容量|单回路功率|单回路容量|单路功率|每迴路功率|kw per circuit|power per circuit|load per circuit|kw circuit|leistung je stromkreis|puissance par circuit|potencia por circuito|potência por circuito|мощность на линию|мощность одной линии|回路当たり容量`,
  power: `功率|额定功率|设备功率|单台功率|单机功率|单台容量|安装功率|安装容量|设备容量|负荷功率|负荷容量|电功率|有功功率|用电量|装机容量|功率 pe|功率 pn|pe|pn|p|ps|pr|定格出力|額定功率|設備容量
    |power|rated power|rating kw|load kw|connected load|installed power|installed load|rated load|power rating|unit power|power per unit|kw|kw each|watts|wattage|kilowatts
    |potencia|potencia nominal|potencia instalada|potencia unitaria|potência|potência nominal|potência instalada|puissance|puissance nominale|puissance installée|puissance unitaire|leistung|nennleistung|bemessungsleistung|anschlussleistung|anschlusswert|einzelleistung
    |電力|定格電力|消費電力|負荷容量|出力|容量 kw|мощность|номинальная мощность|установленная мощность|руст|р уст|potenza|potenza nominale|potenza installata|rated kw|rating kw|motor kw|motor rating|定格容量|мощность ру|ру|рн|квт|توان|توان نامی|قدرت|القدرة|القدرة الاسمية|القدرة المركبة|الاستطاعة|הספק|הספק נקוב|הספק מותקן|קוט|קילוואט`,
  powerAll: `pot total|pot tot|p total|p tot|p totale|ptot|总功率|合计 kw|总计 kw|小计 kw|合計 kw|total kw|summe kw|gesamt kw|итого квт|合计功率|功率合计|总容量|合计容量|容量合计|小计功率|total power|total kw|total load|power total|total connected load|potencia total|potência total|puissance totale|gesamtleistung|leistung gesamt|合計電力|合計容量|総容量|общая мощность|суммарная мощность|توان کل|القدرة الكلية|إجمالي القدرة|הספק כולל`,
  circuits: `回路数|回路数量|迴路數|路数|支路数|出线回路数|no of circuits|number of circuits|nos of circuits|circuits|qty circuits|circuit qty|anzahl stromkreise|stromkreise|nombre de circuits|nb circuits|nb de circuits|número de circuitos|nº de circuitos|n de circuitos|nº circuitos|n circuitos|circuitos|количество линий|кол во линий|число линий|تعداد مدار|عدد الدوائر|מספר מעגלים`,
  count: `数量|台数|个数|件数|设备数量|套数|數量|臺數|qty|quantity|count|no of|no of units|number of|number|units|nos|pcs|pieces|cantidad|cant|unidades|número|quantidade|qtd|qtde|quantité|qté|qte|nombre|nb|anzahl|menge|stück|stk|数|個数|台|количество|кол во|колво|кол|шт|تعداد|عدد|العدد|الكمية|כמות|מספר יחידות`,
  demand: `需要系数|需用系数|需要系数 kx|需用系数 kx|kx|kd|需要率|需要係數|demand factor|demand|df|diversity factor|diversity|g|coef simult|coef simultaneidad|coeficiente de simultaneidad|factor de simultaneidad|fator de simultaneidade|coef simultanéité|coefficient de simultanéité|facteur de simultanéité|gleichzeitigkeit|gleichzeitigkeitsfaktor|gleichzeitigkeitsgrad|同时系数|同時係數|utilisation factor|utilization factor|ku|factor de demanda|coeficiente de demanda|fator de demanda|facteur de demande|facteur d utilisation|bedarfsfaktor|需要率|коэффициент спроса|кс|ضریب تقاضا|ضریب مصرف|معامل الطلب|מקדם ביקוש`,
  phase: `供电方式|供電方式|供电制式|配电方式|接线方式|supply system|supply type|system of supply|netzform|相|相别|相位|相序|相线|所接相|接相|phase|ph|line|fase|phase s|außenleiter|фаза|فاز|الطور|الفاز|פאזה|מופע`,
  phaseCount: `相数|相數|phases|no of phases|number of phases|fases|n fases|nombre de phases|nb phases|phasen|phasenzahl|фазы|число фаз|кол во фаз|تعداد فاز|الأطوار|عدد الأطوار|פאזות|מספר פאזות`,
  poles: `极数|極數|極数|极|poles|pole|no of poles|number of poles|polos|pôles|nombre de pôles|polzahl|pole zahl|полюса|полюсов|число полюсов|پل|تعداد پل|عدد الأقطاب|מספר קטבים`,
  curve: `曲线|特性|特性曲线|脱扣曲线|脱扣特性|跳闸曲线|跳闸特性|断路器曲线|断路器特性|脫扣曲線|特性曲線|curve|char|charact|kurve|auslösechar|trip curve|tripping curve|breaker curve|mcb curve|curve type|characteristic|trip characteristic|tripping characteristic
    |courbe|courbe de déclenchement|courbe disj|curva|curva de disparo|tipo de curva|curva de desligamento|curva d intervento|caratteristica|kennlinie|auslösekennlinie|charakteristik|auslösecharakteristik|トリップ特性|動作特性|характеристика|х ка|хар ка|кривая|тип характеристики|кривая отключения|منحنی|منحنی قطع|المنحنى|منحنى الفصل|אופיין|עקומה`,
  cores: `根数|芯数|线芯数|导线根数|电缆芯数|线芯|根數|芯數|cores|no of cores|number of cores|core count|cable cores|wires per phase|adern|aderzahl|aderanzahl|nº conductores|número de conductores|n de conductores|nombre de conducteurs|nb conducteurs|nº de condutores|número de condutores|жил|число жил|количество жил|кол во жил|心数|線心数|芯線数|تعداد رشته|تعداد هسته|عدد الأسلاك|عدد القلوب|מספר גידים`,
  breakerSet: `af at|at|断路器额定电流|开关额定电流|空开额定电流|断路器电流|breaker rated current|breaker rating a|protection in|calibre in|整定电流|整定值|整定|脱扣电流|脱扣器整定电流|脱扣器额定电流|断路器整定电流|断路器整定|长延时整定|長延時整定|trip|trip rating|trip setting|trip amps|setting|ir|breaker setting|set current|einstellstrom|einstellwert|réglage|courant de réglage|regulación|ajuste|уставка|ток уставки|уставка автомата|整定電流|設定電流`,
  breakerType: `断路器型号|开关型号|保护电器型号|断路器品牌型号|breaker type|breaker model|mcb type|schaltertyp|modelo de interruptor|тип автомата`,
  breakerFrame: `框架电流|壳架电流|壳架等级|壳架等级电流|壳架|断路器框架电流|断路器壳架电流|框架|frame|frame size|frame amps|frame rating|af|gehäuse|baugröße|calibre du cadre|フレーム|定格フレーム`,
  powerVA: `va|load va|volt amps|volt amperes|volt-amps`,
  powerKVA: `kva|load kva|视在功率|视在容量|視在功率|apparent power|potencia aparente|potência aparente|puissance apparente|scheinleistung|полная мощность|皮相電力`,
  calc: `pges|after diversity|after diversity kw|diversified load|ррасч|р расч|расчетная|absorbed|absorbed kw|absorbed power|shaft power|running kw|demand load w|计算有功功率|计算功率|计算负荷|计算容量|計算功率|計算負荷|pjs|pc|calculated power|calculated load|design load|demand load|demand kw|demand power|potencia de cálculo|potencia calculada|potência de cálculo|puissance d utilisation|puissance de calcul|puissance foisonnée|gleichzeitige leistung|расчетная мощность|расчётная мощность|рр|توان محاسباتی`,
  volts: `电压|额定电压|工作电压|電壓|voltage|volts|v|rated voltage|un|supply voltage|tensión|tension|voltaje|tensão|tension nominale|spannung|nennspannung|電圧|定格電圧|напряжение|uн|ولتاژ|الجهد|الفولتية|מתח`,
  breaker: `断路器|开关|空开|空气开关|微断|微型断路器|塑壳|保护电器|保护开关|保护|断路器规格|开关规格|断路器型号规格|断路器型号及规格|开关型号规格|断路器开关|脱扣器|熔断器|保护开关规格|斷路器|開關|空氣開關|無熔絲開關
    |breaker|circuit breaker|breaker size|breaker rating|mcb|mccb|cb|cb size|cb rating|ocpd|protection|protective device|overcurrent device|fuse|fuse size|switch|bkr|bkr size|bkr rating|bkr amps|bkr amps poles|breaker amps|breaker amps poles|amps poles|brkr|cb amps
    |interruptor|interruptor automático|magnetotérmico|pia|protección|térmica|disjuntor|proteção|disjoncteur|protection|calibre|calibre disjoncteur|fusible|leitungsschutzschalter|interruttore|magnetotermico|protezione|protección magnetotérmica|disjuntores|disjoncteurs|aparato de protección|sicherungen|sicherung|ls schalter|ls|absicherung|schutzschalter|schutzorgan
    |遮断器|ブレーカ|ブレーカー|配線用遮断器|автомат|автоматический выключатель|выключатель|защита|аппарат защиты|номинал автомата|کلید|فیوز|کلید مینیاتوری|حفاظت|القاطع|قاطع|قاطع الدائرة|الحماية|מפסק|מאמת|מאז|מפסק זרם|הגנה`,
  rcd: `漏电|漏保|漏电保护|漏电保护器|漏电动作电流|剩余电流|剩余电流保护|漏電|漏電保護|rcd|rcbo|rccb|gfci|gfi|elcb|residual current|earth leakage|rcd type|diferencial|interruptor diferencial|dr|idr|différentiel|ddr|fi|fi ls|rcd ls|fi schalter|rcd typ|fehlerstrom|漏電遮断器|感度電流|узо|дифзащита|диф ток|дифавтомат|کلید جریان باقیمانده|محافظ جان|rccb|قاطع التسرب|قاطع التسريب|التسرب الأرضي|פחת|ממסר פחת|מפסק פחת`,
  cable: `电缆|导线|线缆|电线|电缆规格|导线规格|电缆截面|导线截面|线径|截面|截面积|电缆型号及规格|电缆型号规格|导线型号及规格|导线型号规格|导线型号|线缆规格|线缆型号规格|配线|线规|電纜|導線|電線|線徑
    |cable|wire|conductor|conductors|cable size|wire size|conductor size|cross section|cross sectional area|csa|section|awg|wiring|cable spec|feeder size|cable type and size|live mm²|live mm2|section ph n pe|section ph pe|section ph n|zuleitungskabel
    |cable sección|sección|seccion|conductor sección|cable y sección|cabo|seção|secção|secao|condutor|câble|section câble|conducteur|section conducteur|kabel|leitung|querschnitt|leiterquerschnitt|kabeltyp und querschnitt|leitungstyp
    |cavo|cavi|sezione|sezione cavo|linea in cavo|conduttori|seção dos condutores|zuleitung|zuleitungen|section des conducteurs|導線規格及敷設|导线规格及敷设|导线型号及敷设方式|电缆型号及敷设|марка и сечение кабеля|сечение провода
    |ケーブル|電線|配線|線種|サイズ|断面積|кабель|провод|сечение|марка и сечение|марка сечение|сечение кабеля|марка кабеля и сечение|کابل|سیم|سطح مقطع|مقطع|سایز کابل|الكابل|الكيبل|السلك|المقطع|مقطع الكابل|مساحة المقطع|כבל|חתך|מוליך|חתך כבל|חתך מוליך`,
  earth: `cpc|cpc size|earth|earth size|earth wire|ground|grnd|gnd|ground wire|protective conductor|pe线|接地线|保护线|pe线截面|接地线截面|schutzleiter|erde|tierra|conductor de protección|terra|condutor de proteção|terre|conducteur de protection|接地線|アース線|заземление|زمین|الأرضي|תיל הארקה`,
  cableType: `电缆型号|线缆型号|电线型号|电缆类型|cable type|wire type|conductor type|insulation|tipo de cable|tipo de cabo|type de câble|kabeltyp|leitungsart|ケーブル種類|марка кабеля|марка провода|тип кабеля|марка|نوع کابل|نوع الكابل|סוג כבל`,
  length: `long|long m|lg|lunghezza|lunghezza linea|length of cable|l|长度|线长|电缆长度|线路长度|导线长度|距离|敷设长度|供电距离|長度|線長|距離|length|len|cable length|run length|run|distance|route length|one way length|circuit length|wire length|longitud|distancia|largo|comprimento|distância|longueur|distance|longueur câble|länge|kabellänge|leitungslänge|entfernung|長さ|亘長|ケーブル長|длина|длина линии|длина кабеля|расстояние|طول|طول کابل|فاصله|الطول|طول الكابل|المسافة|אורך|אורך כבל|מרחק`,
  board: `配电箱|配电箱号|配电箱编号|配电箱名称|所属配电箱|箱号|箱名|箱体编号|柜号|配电柜|盘号|母线|母线段|母线编号|所属母线|所在母线|上级配电箱|配電箱|配電盤|盤號|匯流排
    |panel|panel name|panel no|panelboard|board|board name|board ref|distribution board|db|db no|db name|switchboard|busbar|bus|bus section|fed from|supplied from
    |cuadro|cuadro eléctrico|tablero|barra|embarrado|quadro|quadro elétrico|barramento|tableau|tableau électrique|coffret|armoire|jeu de barres|verteiler|verteilung|unterverteilung|unterverteiler|schaltschrank|sammelschiene
    |盤|盤名|盤名称|分電盤|母線|щит|щиток|шкаф|номер щита|шина|секция шин|تابلو|نام تابلو|شینه|باسبار|اللوحة|لوحة|لوحة التوزيع|اسم اللوحة|القضيب|לוח|לוח חשמל|שם הלוח|פס צבירה`,
  other: `i|主幹 分岐|主幹分岐|bs en|zs|zs ω|max zs|ijs|ic|is|ijs a|根部|点数|點數|灯具数量|插座数量|区域|區域|分区|轴线|楼号|所属区域|points|no of points|number of points|outlets|zone|area name|flc|fla a|starter|starter type|starting|starting method|duty|standby|duty standby|corrente nominale|corrente|note di posa|caduta di tensione|breaking capacity|icu|ics|ka|分断能力|极限分断能力|punti|puntos|pontos|poste|posa
    |序号|序|行号|备注|附注|电流|计算电流|负荷电流|工作电流|载流|载流量|电缆载流量|电缆载流|压降|电压降|电压损失|限值|压降限值|检查|状态|功率因数|功率因数cosφ|无功功率|位置|安装位置|楼层|房间|敷设方式|穿管|管径|序號|備註|電流|价格|单价|品牌|厂家
    |no|nr|n|sn|s n|sr no|sl no|serial no|index|row|remark|remarks|note|notes|comment|comments|current|load current|design current|full load current|fla|ib|amps|amperes|ampacity|iz|voltage drop|drop|vd|limit|check|status|power factor|pf|cos|cosφ|cos φ|cosphi|kvar|location|room|floor|area|conduit|installation method|price|brand|manufacturer
    |observaciones|notas|corriente|intensidad|caída de tensión|observações|corrente|queda de tensão|remarque|remarques|observations|courant|intensité|chute de tension|bemerkung|bemerkungen|strom|betriebsstrom|strombelastbarkeit|spannungsfall|lfd nr|pos|leistungsfaktor
    |iр|iрасч|ip|備考|番号|電流値|許容電流|電圧降下|力率|примечание|примечания|ток|расчетный ток|расчётный ток|потеря напряжения|падение напряжения|п п|№ п п|№|коэффициент мощности|ملاحظات|توضیحات|ردیف|جریان|افت ولتاژ|التيار|هبوط الجهد|الرقم|م|ضریب توان|הערות|הערה|זרם|מפל מתח|מס|מקדם הספק|#`,
  // The load's or the breaker's; a name for the machine or the cable; a power
  // that is real or apparent.
  ask: `额定电流|型号|规格|型号规格|类型|容量|额定值|參數|参数|rated current|rating|type|size|model|spec|specification|capacity|in|a|corriente nominal|corrente nominal|tipo|modelo|courant nominal|type|modèle|nennstrom|bemessungsstrom|typ|größe|定格電流|定格|型式|容量|номинальный ток|тип|модель|جریان نامی|مدل|نوع|التيار الاسمي|النوع|السعة|זרם נקוב|סוג|דגם`,
};

/** Of the words above, a current. */
const RATED_AMPS: ReadonlySet<string> = new Set(['额定电流', 'rated current', 'in', 'corriente nominal', 'corrente nominal', 'courant nominal', 'nennstrom', 'bemessungsstrom', '定格電流', 'номинальный ток', 'جریان نامی', 'التيار الاسمي', 'זרם נקוב']);

const tidy = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200e\u200f\u200c]/g, '')
    .replace(/["'`״׳’]/g, '')
    .replace(/[\s_:：;,，、./\\|+&()（）[\]【】<>=*-]+/g, ' ')
    .trim();

/** By the word; the first to claim one keeps it. */
const BY_WORD = new Map<string, Word>();
/** Over the editor's own table, in all its languages: what is copied from it can
 *  be pasted into it. */
const OWN: Partial<Record<LocaleKey, Word>> = {
  'tbl.circuit': 'name', 'circ.load': 'load', 'circ.power': 'power', 'tbl.demand': 'demand', 'circ.phase': 'phase', 'circ.breaker': 'breaker', 'tbl.rcd': 'rcd',
  'circ.cable': 'cable', 'circ.length': 'length', 'circ.current': 'other', 'tbl.ampacity': 'other', 'feed.drop': 'other', 'tbl.limit': 'other', 'tbl.check': 'other',
};
for (const [key, word] of Object.entries(OWN) as [LocaleKey, Word][]) {
  for (const m of Object.values(messages) as Partial<Record<LocaleKey, string>>[]) if (m[key]) BY_WORD.set(tidy(m[key]), word);
}
for (const word of Object.keys(WORDS) as Word[]) {
  for (const w of WORDS[word].split('|')) {
    const key = tidy(w);
    if (key && !BY_WORD.has(key)) BY_WORD.set(key, word);
  }
}
/** Chinese and Japanese with a space in the middle, or without the one here. */
const COMPACT = new Map([...BY_WORD].filter(([w]) => /[\p{Script=Han}\p{Script=Katakana}]/u.test(w)).map(([w, word]) => [w.replace(/ /g, ''), word]));
const LONGEST = [...BY_WORD].sort((a, b) => b[0].length - a[0].length);
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

const UNITS: readonly [RegExp, string][] = [
  [/^(?:kw|квт|千瓦|кіловат|كيلو ?واط|ك ?و|کیلو ?وات|קוט|קו?״?ט|キロワット|kilowatts?)$/iu, 'kW'],
  [/^(?:w|вт|瓦|瓦特|ワット|واط|وات|ואט|watts?)$/iu, 'W'],
  [/^(?:hp|匹|马力|馬力|л ?с|اسب ?بخار|حصان|כס|cv|ps|ch)$/iu, 'hp'],
  [/^(?:kva|ква)$/iu, 'kVA'],
  [/^(?:va|ва)$/iu, 'VA'],
  [/^mva$/iu, 'MVA'],
  [/^(?:m|м|米|公尺|metres?|meters?|מ|م|متر|メートル)$/iu, 'm'],
  [/^(?:ft|feet|foot|英尺)$/iu, 'ft'],
  [/^(?:mm ?\^?2|mm²|sq ?mm|мм ?2|мм²|平方|平方毫米|awg|awg kcmil|kcmil)$/iu, 'mm²'],
  [/^(?:a|а|安|安培|amps?|امپر|أمبير|אמפר|アンペア)$/iu, 'A'],
  [/^(?:ma|ма|毫安)$/iu, 'mA'],
  [/^(?:v|kv|в|кв|伏|伏特|volts?|ولت|فولت|וולט)$/iu, 'V'],
  [/^(?:台|个|個|套|只|盏|шт|pcs|nos)$/iu, 'pcs'],
  [/^%$/, '%'],
];
export const unitOfText = (text: string): string | undefined => {
  const s = text.normalize('NFKC').replace(/[()（）[\]【】"'״׳.:/,，]/g, ' ').replace(/\s+/g, ' ').trim();
  return UNITS.find(([re]) => re.test(s))?.[1];
};

export interface Heading {
  field: PasteField;
  /** Not a word of the lists: one was found in it, or in the cells. */
  loose?: true;
  /** Numbers of things: counts only where nothing else is one. */
  weak?: true;
  /** It counts circuits, not things. */
  circuits?: true;
  /** The power of one of them. */
  each?: true;
  /** A rated current, of the load or of its breaker. */
  amps?: true;
  /** Certain enough to go ahead without a question. */
  sure: boolean;
  /** A power by calculation, with the demand taken off. */
  calc?: true;
  /** Of several columns about the breaker, what this one gives. */
  breaker?: 'set' | 'type' | 'frame' | 'up' | 'down';
  /** The unit it names. */
  unit?: string;
}

/** As the table writes them behind its labels. */
const OWN_UNIT: Partial<Record<LocaleKey, string>> = { 'circ.power': 'kW', 'circ.length': 'm', 'circ.current': 'A', 'tbl.ampacity': 'A', 'feed.drop': '%', 'tbl.limit': '%' };

/** The table's own header, word for word in one of its languages: which
 *  columns. Null for a list that only uses some of the same words. */
export function ownHeader(cells: readonly string[]): LocaleKey[] | null {
  if (cells.length < 4) return null;
  for (const m of Object.values(messages) as Partial<Record<LocaleKey, string>>[]) {
    const keys = cells.flatMap((c) => (Object.keys(OWN) as LocaleKey[]).find((k) => m[k] && c.trim() === [m[k], OWN_UNIT[k]].filter(Boolean).join(' ')) ?? []);
    if (keys.length === cells.length && new Set(keys).size === keys.length && keys.includes('tbl.circuit')) return keys;
  }
  return null;
}

/** What a header says its column is; null when no word of it is known. */
export function readHeader(text: string, ansi = false): Heading | null {
  const head = meaningOf(text, ansi);
  if (!head) return null;
  const { exact, ...is } = head;
  return exact ? is : { ...is, loose: true };
}

/** What else a header says of the thing it names: "空开位置" is no rating. */
const PLACE = /位置|所在|安装处|(?<!\p{L})(?:location|position|place|ubicación|emplacement|ort|posizione|место)(?!\p{L})|設置場所/u;
const NUMBER_OF = /编号|編號|回路号|序号|番号|\p{Script=Han}号$|(?<!\p{L})(?:no|nr|nº|n|num|number|ref|id|tag|№)(?!\p{L})/u;
const POLE_WORD = /极数|極数|極數|(?<!\p{L})(?:poles?|polos|pôles|polzahl|poli|полюс\p{L}*)(?!\p{L})/u;
const ASIDE = /数量|台数|品牌|厂家|价|分断|外径|(?<!\p{L})(?:qty|quantity|anzahl|cantidad|quantité|количество|brand|make|manufacturer|price|breaking|ka|icu|ics|pdc|diameter|od|sheath)(?!\p{L})/u;
const UP = /上级|上級|上口|进线|(?<!\p{L})(?:upstream|incoming|incomer|vorsicherung|vorgeschaltet|amont|aguas arriba|a montante|вышестоящ\p{L}*|вводн\p{L}*)(?!\p{L})/u;
const DOWN = /下级|下級|下口|本级|出线|(?<!\p{L})(?:downstream|outgoing|aval|aguas abajo|a jusante|отходящ\p{L}*)(?!\p{L})/u;
const RATED = /额定|额電|定格|整定|设定|(?<!\p{L})(?:rated|rating|setting|set|nennstrom|einstell\p{L}*|calibre|номинал\p{L}*|ном|уставк\p{L}*)(?!\p{L})/u;
const KIND = /型号|型號|类型|(?<!\p{L})(?:type|typ|tipo|model|modelo|modèle|тип)(?!\p{L})/u;

function meaningOf(text: string, ansi: boolean): (Heading & { exact: boolean }) | null {
  // Over the breakers of an American schedule.
  if (ansi && /^p$/i.test(text.trim())) return { field: 'poles', sure: true, exact: true };
  const raw = text.normalize('NFKC').trim();
  // "2.2 kW" is a value.
  if (!raw || /^[+-]?\p{N}/u.test(raw)) return null;
  // "功率(kW)", "Power [kW]", "Length, m", "长度/m", "功率 kW", "功率kW"
  let unit: string | undefined;
  let words = raw.replace(/[([【]\s*([^)\]】]*)\s*[)\]】]/g, (all, inner: string) => {
    const u = unitOfText(inner);
    if (!u) return all;
    unit = u;
    return ' ';
  });
  if (!unit) {
    const tail = /^(.+?)(?:\s*[/,，]\s*|\s+|(?<=\p{Script=Han})(?!\p{Script=Han}))([\p{L}²^\d]+)$/u.exec(words.trim());
    const u = tail && unitOfText(tail[2]);
    if (u) [words, unit] = [tail![1], u];
  }
  const said = tidy(words);
  // "三相(kW)" beside one for each line.
  if (unit && ['kW', 'W', 'kVA', 'VA'].includes(unit) && /^(?:三相|3相|3 ?ph(?:ase)?s?|three phase|3 fases|trifásic[ao]|triphasé|3 phasig|drehstrom|l1 l2 l3|abc)$/.test(said)) return { field: 'power3', sure: true, unit, exact: true };
  // "PH A (KVA)", "L2 kW"
  const line = unit && ['kW', 'W', 'kVA', 'VA'].includes(unit) ? /^(?:(?:ph(?:ase)?|fase|line|相) ?)?(?:([abc])|l ?([123]))(?: ?(?:ph(?:ase)?|相))?(?: load)?$/.exec(said) : null;
  if (line) return { field: (['powerA', 'powerB', 'powerC'] as const)[line[1] ? 'abc'.indexOf(line[1]) : Number(line[2]) - 1], sure: true, unit, exact: true };
  const alone = unitOfText(raw);
  const known = BY_WORD.get(said) ?? COMPACT.get(said.replace(/ /g, '')) ?? ((unit === 'kW' || unit === 'W') && /^(?:合计|总计|小计|合計|小計|total|totals|summe|gesamt|итого|всего|suma|totale|المجموع|جمع)$/.test(said) ? 'powerAll' : undefined);
  const word = known ?? wordIn(said);
  const is = byWord(word, !!known, said, unit, alone, ansi);
  if (!is) return null;
  return { ...is, exact: !word || !!known };
}

function byWord(found: Word | undefined, exact: boolean, said: string, unit: string | undefined, alone: string | undefined, ansi: boolean): Heading | null {
  let word = found;
  if (word && !exact) {
    const about = word.startsWith('breaker') ? 'breaker' : word;
    if (['breaker', 'load', 'cable', 'power', 'length', 'count'].includes(about) && (PLACE.test(said) || (about !== 'load' && ASIDE.test(said)))) return { field: 'other', sure: true };
    if (about === 'breaker' && POLE_WORD.test(said)) return { field: 'poles', sure: true };
    if (about !== 'length' && about !== 'count' && about !== 'power' && NUMBER_OF.test(said) && !(about === 'cable' && /(?<!\p{L})(?:ph|l)(?: \d)?(?: n)?(?: pe)?$/u.test(said))) return about === 'cable' ? { field: 'other', sure: true } : ['breaker', 'load', 'name'].includes(about) ? { field: 'name', sure: true, weak: true } : { field: 'unknown', sure: false };
    if (word === 'breaker' || word === 'breakerSet') {
      const which = UP.test(said) ? 'up' : DOWN.test(said) ? 'down' : RATED.test(said) ? 'set' : KIND.test(said) && !/规格|規格/.test(said) ? 'type' : undefined;
      if (which && unit !== 'mA') return { field: 'breaker', sure: true, breaker: which };
    }
    if (word === 'breakerType' && /规格|規格/.test(said)) word = 'breaker';
  }
  if (!word || (alone && !exact)) {
    if (!alone) return unit ? byUnit(unit, ansi) : null;
    return byUnit(alone, ansi);
  }
  switch (word) {
    case 'load':
      // "Load (VA)", "Load kW"
      return unit && ['kW', 'W', 'hp', 'VA', 'kVA'].includes(unit) ? byUnit(unit, ansi) : { field: 'load', sure: true };
    case 'power':
    case 'powerAll':
      if (unit === 'MVA' || unit === 'A') return { field: 'unknown', sure: false };
      if (word === 'powerAll') return { field: unit === 'W' ? 'powerAllW' : unit && unit !== 'kW' ? 'unknown' : 'powerAll', sure: !unit || unit === 'kW' || unit === 'W', ...(unit ? { unit } : {}) };
      if (/\bwatt/.test(said)) return { field: 'powerW', sure: true, unit: 'W' };
      if (unit) return { ...byUnit(unit, ansi), unit };
      return { field: 'power', sure: true, ...(/kw|квт|קוט|кw|kilowatt|קילוואט/.test(said) ? { unit: 'kW' } : {}) };
    case 'each': {
      const is = byWord('power', true, said, unit, alone, ansi);
      return is && { ...is, each: true };
    }
    case 'circuits':
      return { field: 'count', sure: true, circuits: true };
    case 'earth':
      // The wires of an American cable are not counted here.
      return { field: ansi ? 'other' : 'earth', sure: true };
    case 'calc':
      return { field: unit === 'W' ? 'powerW' : unit === 'kVA' ? 'powerKVA' : 'power', sure: true, calc: true, ...(unit ? { unit } : {}) };
    case 'powerVA':
    case 'powerKVA':
      return { field: unit === 'VA' ? 'powerVA' : unit === 'kVA' ? 'powerKVA' : word, sure: true };
    case 'breakerSet':
      return unit === 'mA' ? { field: 'rcd', sure: true } : { field: 'breaker', sure: true, breaker: 'set' };
    case 'breakerType':
      return { field: 'breaker', sure: true, breaker: 'type' };
    case 'breakerFrame':
      return { field: 'breaker', sure: true, breaker: 'frame' };
    case 'length':
      if (said === 'l' && !unit) return { field: 'unknown', sure: false };
      // American lists are in feet, the drawing in metres.
      return unit === 'ft' ? { field: 'feet', sure: true } : unit === 'm' || !ansi ? { field: 'length', sure: true } : { field: 'unknown', sure: false };
    case 'ask': {
      const by = unit && byUnit(unit, ansi);
      return by && by.field !== 'other' && by.field !== 'unknown' ? by : { field: 'unknown', sure: false, ...(unit ? { unit } : {}), ...(unit === 'A' || RATED_AMPS.has(said) ? { amps: true as const } : {}) };
    }
    case 'demand':
      // "Demand kW" is a power, and not that of the device.
      return unit && unit !== '%' ? { field: 'unknown', sure: false } : { field: 'demand', sure: true };
    default:
      return { field: word, sure: true };
  }
}

function byUnit(unit: string, ansi: boolean): Heading {
  const field = ({ kW: 'power', W: 'powerW', VA: 'powerVA', kVA: 'powerKVA', hp: 'hp', m: 'length', ft: 'feet', 'mm²': 'cable', mA: 'rcd', V: 'volts', pcs: 'count' } as Partial<Record<string, PasteField>>)[unit];
  return field ? { field, sure: !(field === 'length' && ansi && unit !== 'm'), ...(field === 'power' ? { unit } : {}) } : { field: 'unknown', sure: false };
}

/** The longest known word in a header: "断路器型号规格 (A)", "Cable size used". */
function wordIn(said: string): Word | undefined {
  const spaced = ` ${said} `;
  const found = LONGEST.filter(([w]) => (SPACELESS.test(w) ? w.length > 1 && said.includes(w) : w.length > 2 && spaced.includes(` ${w} `)));
  // "Rating" of what, says the other word.
  return (found.find(([, field]) => field !== 'ask') ?? found[0])?.[1];
}
