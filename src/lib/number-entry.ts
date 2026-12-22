/**
 * Reading a number a person typed. The one parser behind every numeric field
 * of the editor, so a comma means the same thing everywhere, in every UI
 * language and every browser (`<input type="number">` does not: depending on
 * the browser's own language, "0,4" is read as 0.4, as 4, or not at all).
 *
 * The rules, for ratings that end up on an electrical drawing:
 *
 *  - One comma or one point is the decimal mark: `7,4` = `7.4`, `0,400` = 0.4.
 *  - Both marks: the last one is the decimal mark and the other one groups
 *    thousands: `1.250,5` = `1,250.5` = 1250.5. A repeated mark groups too:
 *    `1.250.000` = 1250000. Groups have to be well formed.
 *  - `1,250` can be 1250 or 1.25, and a wrong guess is wrong by a factor of
 *    1000, so it is not guessed: the result is `ambiguous`, with the two
 *    spellings that are clear. This holds in every language (Spanish alone is
 *    written both ways, depending on the country).
 *  - `1.250` is 1.25, since fields show their own values with a point. In the
 *    languages that group thousands with a point (`DOT_GROUPS`) it is
 *    ambiguous as well.
 *  - Anything else is not a number (null). Nothing is ever dropped from the
 *    text to make it fit.
 */

import type { Locale } from '../i18n';

export type NumberReading =
  | { value: number }
  /** The clear spellings of the two things the text can mean. */
  | { ambiguous: readonly [string, string] }
  | null;

/** UI languages in which "1.250" commonly means 1250. */
const DOT_GROUPS: ReadonlySet<Locale> = new Set<Locale>(['es', 'pt', 'de']);

/** Full-width, Arabic and Persian digits and marks → ASCII. */
function toAscii(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/\u2212/g, '-')
    .trim();
}

function finite(text: string): NumberReading {
  const value = Number(text);
  return Number.isFinite(value) ? { value } : null;
}

export function readNumber(text: string, locale?: Locale): NumberReading {
  const s = toAscii(text);
  // One decimal mark at most, optional exponent.
  const plain = /^([-+]?)(\d*)(?:([.,])(\d*))?(e[-+]?\d+)?$/i.exec(s);
  if (plain) {
    const [, sign, int, mark, frac = '', exp = ''] = plain;
    if (int === '' && frac === '') return null;
    if (
      !exp &&
      frac.length === 3 &&
      /^[1-9]\d{0,2}$/.test(int) &&
      (mark === ',' || (locale !== undefined && DOT_GROUPS.has(locale)))
    ) {
      const minus = sign === '-' ? '-' : '';
      const decimal = String(Number(`${int}.${frac}`));
      return {
        // A fourth decimal keeps "1.125" from being ambiguous itself.
        ambiguous: [`${minus}${int}${frac}`, minus + (/\.\d{3}$/.test(decimal) ? `${decimal}0` : decimal)],
      };
    }
    return finite(`${sign}${int || '0'}.${frac || '0'}${exp}`);
  }
  // Grouped thousands: "1.250,5", "1,250.5", "1.250.000", "1,250,000".
  const grouped =
    /^([-+]?[1-9]\d{0,2})((?:\.\d{3})+)(?:,(\d*))?$/.exec(s) ??
    /^([-+]?[1-9]\d{0,2})((?:,\d{3})+)(?:\.(\d*))?$/.exec(s);
  if (!grouped) return null;
  return finite(`${grouped[1]}${grouped[2].replace(/[.,]/g, '')}.${grouped[3] || '0'}`);
}

/** Splits a trailing unit off: "0,4 kV" → ["0,4", "kV"]. */
export function splitUnit(text: string): [string, string] {
  const m = /^(.*?)\s*([\p{L}%Ω°]*)$/su.exec(text.trim());
  return m ? [m[1], m[2]] : [text, ''];
}

/**
 * `readNumber` for a field that is labelled with `unit`: the unit itself may
 * be typed as well ("0,4 kV"); any other unit is not understood, rather than
 * read as if it were this one ("400 V" in a kV field).
 */
export function readNumberWithUnit(text: string, unit?: string, locale?: Locale): NumberReading {
  const [number, typed] = splitUnit(text);
  if (typed && typed.toLowerCase() !== unit?.toLowerCase()) return null;
  return readNumber(number, locale);
}
