/**
 * Whether the name of a device says that a supply comes in there, in the
 * languages of the editor. Of a line whose end is not drawn that is all there
 * is to go by, and it errs on the side of an incomer. Feeders keep their names
 * all the same: "Power supply", "Main pump" and "电源插座" are none, so a word
 * that is common in feeders has to be the whole name but for a number.
 */

/** A number or a letter that tells two of them apart: "2", "#2", "B", "II". */
const NUMBER = String.raw`(?:[\s\-_.#№(]*(?:\p{Nd}{1,2}|[a-d]|i{1,3})?[\s#)]*)`;
const BEFORE = String.raw`(?:[#№]?\p{Nd}{1,2}(?:st|nd|rd)?[\s#.\-]*|[a-z]{1,2}\p{Nd}{1,3}[\s:\-]+)?`;
const whole = (words: string) => new RegExp(`^${BEFORE}(?:${words})${NUMBER}$`, 'iu');

/** Enough wherever they stand. */
const ANYWHERE =
  /(?<![\p{L}\p{N}])(incom(er|ing)s?\d*|main(?= *(\d|$|cb|breaker|switch|supply|isolator|disconnect))|mains|utility(?! (room|closet|sink|area|socket|outlet|light))|(grid|utility|mains) (supply|connection|feed)|fed from|feed(er)? from|evu|einspeis\p{L}*|haupt(schalter|leistungsschalter|sicherung|zuleitung|versorgung)|zuleitung|netz(anschluss|zuleitung|einspeisung)|acometida|red (el[ée]ctrica|p[úu]blica)|alimentaci[óo]n (general|principal|desde)|(interruptor|disjuntor|seccionador) (general|geral|principal)|concession[áa]ria|arriv[ée]es?|disjoncteur (g[ée]n[ée]ral|principal)|alimentation (g[ée]n[ée]rale|principale|r[ée]seau|normale|depuis)|r[ée]seau (public|enedis|edf)|alimentação (geral|principal|da rede)|rede (el[ée]trica|p[úu]blica)|ввод\p{L}*|вводн\p{L}*|питание от|(فیدر|کلید|خط|تغذیه|برق) (ورودی|اصلی)|برق شهر|(قاطع|مفتاح|المفتاح|القاطع|مغذي) (ال)?رئيسي|(خط|قاطع|خلية) (ال)?(دخول|دخل|تغذية)|شبكة الكهرباء|(ال)?وارد|קו (כניסה|הזנה)|הזנה( ראשית)?|מפסק (ראשי|כניסה)|כניסת (רשת|חשמל|מתח)|חברת (ה)?חשמל)(?![\p{L}\p{N}])|进线|進線|受电|受電|来自|引自|市电|电源进|变低压|低压总|总开关|主开关|总断路器|主断路器|引込|主幹|商用電源|買電/iu;

/** Where the supply comes from, said first: "From MSB-B". */
const FROM = /^(from|desde|depuis|von|от|из|من|از)[\s:]+[\p{L}\p{N}#№]|^aus (nshv|hv|uv|trafo)|^(de|du|da|do) (la |le |l')?(tgbt|tgd|cgbt|qgbt|cgp|transfo|trafo|tr(?![\p{L}])|red(?![\p{L}])|rede|r[ée]seau)|^מ-/iu;

const WORDS = whole(
  [
    '(?:(?:main|grid|mains|utility|normal|emergency|standby|alternate|second|backup) )?supply|(?:utility )?grid|feed|line in',
    'general|geral|principal|entrada|entrée|main',
    '(?:diesel |standby |emergency )?(?:generator|gen-?set|dg|dgs)',
    'netz|speisung|versorgung|notstromaggregat|nea',
    'red|suministro|alimentación|generador|grupo electrógeno',
    'rede|alimentação|gerador|grupo gerador',
    'réseau|alimentation|groupe électrogène|générateur|génératrice',
    'сеть|питание|источник|генератор|дгу|дэс',
    'ورودی|اصلی|شبکه|تغذیه|منبع|(?:دیزل )?ژنراتور',
    'رئيسي|مدخل|(?:ال)?شبكة|(?:ال)?تغذية|(?:ال)?مصدر|(?:ال)?مولد',
    'ראשי|כניסה|רשת|מקור|(?:ה)?גנרטור',
  ].join('|'),
);
/** Without spaces between the words. "开关电源" and "消防电源" are feeders. */
const HAN = /^[\s\p{Nd}#号號A-DⅠⅡⅢI一二两三第路主备備用常应急応正外]*([电電]源|柴油发电机|[发発][电電]机|発電機|非常用発電機|柴发|发电)组?[\s\p{Nd}#号號A-DⅠⅡⅢI一二两三路段柜櫃盘盤出线]*$/iu;

/** On a low-voltage board the way to the transformer is the way in; on the
 *  high-voltage side it is a feeder. */
const TRANSFORMER = new RegExp(
  `${whole('transformer|transformator|trafo|transfo|transformateur|transformador|трансформатор|محول|(?:ال)?محول|ترانس|ترانسفورماتور|שנאי|変圧器|トランス|变压器|主变').source}|^(tm|tr)[\\s\\-]?\\p{Nd}{1,2}$|^[\\s\\p{Nd}#号]*(主?变压器|主变|変圧器)[\\s\\p{Nd}#号柜]*$`,
  'iu',
);

export const isIncomerName = (name: string, highVoltage = false): boolean => {
  const n = name.normalize('NFKC').trim();
  return ANYWHERE.test(n) || FROM.test(n) || WORDS.test(n) || HAN.test(n) || (!highVoltage && TRANSFORMER.test(n));
};
