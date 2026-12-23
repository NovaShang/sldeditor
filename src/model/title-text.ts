/**
 * Text of a title-block cell, made to stay in it: smaller first, then on more
 * lines (at spaces, then inside a long word), and when that is not enough, cut
 * with an ellipsis. Only what is drawn: the drawing keeps the full text.
 *
 * Widths are estimates (the exporters have no page to measure in): of each
 * letter the widest of Arial, Segoe UI and DejaVu Sans, since the canvas uses
 * the system's own font.
 */

/** As small as a value may get on one line, of its usual size: 2.2 mm of 3. */
const LEAST = 0.73;
/** And at all: 1.8 mm of 3, what still prints. */
const LAST = 0.6;
const LINE = 1.15;

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;
/** Printable ASCII by width, in hundredths of the font size. */
const ASCII = new Map(
  Object.entries({
    29: "'Iijl", 34: ' !,.:;|', 41: '()-/[]\\`frt"', 53: 'JLsz^', 60: '*?Tcvxyk_F',
    64: '0123456789abdeghnopqu$ {}~', 73: 'ABCEHKPRSUVXYZ', 80: 'DGNOQ&', 84: '#+<=>w', 100: 'MW@%m',
  }).flatMap(([w, chars]) => [...chars].map((c) => [c, Number(w) / 100] as const)),
).set(' ', 0.34);

function em(sign: string): number {
  if (WIDE.test(sign)) return 1.02; // some browsers round it up
  const known = ASCII.get(sign);
  if (known !== undefined) return known;
  if (/\p{M}|[\u200B-\u200F\u2060-\u2069]/u.test(sign)) return 0;
  if (/[ЖШЩЮжшщю…—\u0633-\u0636]/.test(sign)) return 1.1;
  if (sign.codePointAt(0)! > 0xffff) return 1.3;
  return /\p{Lu}/u.test(sign) ? 0.85 : 0.72;
}

/** Drawn width of `text`, in font sizes. */
export function textEms(text: string): number {
  // A CAD font for Chinese or Japanese gives a Latin letter half a square.
  const least = WIDE.test(text) ? 0.5 : 0;
  let sum = 0;
  for (const ch of text) sum += /\p{M}/u.test(ch) ? 0 : Math.max(least, em(ch));
  return sum;
}

/** Signs a reader sees as one: a letter with its marks, a joined emoji. */
const signs = (text: string): string[] => text.match(/\P{M}(?:\p{M}|\u200D\P{M})*/gu) ?? [];

/** `text` on at most `max` lines of at most `width` ems; null when it does not
 *  go. `anywhere`: a word longer than a line is broken where the line ends. */
function wrap(text: string, width: number, max: number, anywhere: boolean): string[] | null {
  const out: string[] = [];
  let line = '';
  const end = () => {
    if (line.trim()) out.push(line.trim());
    line = '';
  };
  // A script without spaces breaks between any two signs.
  for (const word of text.match(/[^\s\u2E80-\uA4CF\uAC00-\uD7A3]+|[\u2E80-\uA4CF\uAC00-\uD7A3]|\s+/gu) ?? []) {
    if (textEms((line + word).trimEnd()) <= width) {
      line += word;
      continue;
    }
    if (textEms(word) <= width) {
      end();
      line = word.trimStart();
    } else {
      if (!anywhere) return null;
      for (const sign of signs(word)) {
        if (line && textEms(line + sign) > width) end();
        line += sign;
      }
    }
    if (out.length >= max) return null;
  }
  end();
  return out.length <= max ? out : null;
}

/** The longest start of `text` that goes, with an ellipsis. */
function cut(text: string, width: number, max: number): string[] {
  const all = signs(text);
  const upTo = (n: number) => `${all.slice(0, n).join('').trimEnd()}…`;
  let [lo, hi] = [0, all.length];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (wrap(upTo(mid), width, max, true)) lo = mid;
    else hi = mid - 1;
  }
  return wrap(upTo(lo), width, max, true) ?? ['…'];
}

export function layoutCellText(
  text: string,
  width: number,
  height: number,
  size: number,
  { lines = 3, last = LAST }: { lines?: number; last?: number } = {},
): { text: string; size: number }[] {
  const one = text.replace(/\s+/g, ' ').trim();
  if (!one) return [];
  const fits = Math.min(1, width / (textEms(one) * size));
  if (fits >= Math.max(LEAST, last)) return [{ text: one, size: size * fits }];
  const least = size * last;
  // The most lines of this size the cell is high enough for.
  const room = (s: number) => Math.max(1, Math.min(lines, Math.floor((height * 0.96) / (s * LINE) + 1e-9)));
  for (const anywhere of [false, true]) {
    for (let s = size; s >= least - 1e-9; s -= size * 0.05) {
      const set = wrap(one, width / s, room(s), anywhere);
      if (set) return set.map((t) => ({ text: t, size: s }));
    }
  }
  return cut(one, width / least, room(least)).map((t) => ({ text: t, size: least }));
}
