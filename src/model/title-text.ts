/**
 * Text of a title-block cell, made to fit: smaller first, then on two lines.
 * Widths are estimates (the exporters have no page to measure in), on the wide
 * side of what Arial and Helvetica take.
 */

/** As small as a value may get, of its usual size: 2.2 mm of 3. */
const LEAST = 0.73;
/** And when there is nothing else left: 1.8 mm of 3, what still prints. */
const LAST = 0.6;

const WIDE = /[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/;

/** Drawn width of `text`, in font sizes. */
export function textEms(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (WIDE.test(ch)) em += 1;
    else if (/[mwMW@%]/.test(ch)) em += 0.89;
    else if (/[ijl.,:;'|!()[\] /-]/.test(ch)) em += 0.33;
    else if (/\p{Lu}/u.test(ch)) em += 0.72;
    else em += 0.56;
  }
  return em;
}

/** `text` on at most `max` lines of at most `width` ems; null when it does not go. */
function wrap(text: string, width: number, max: number): string[] | null {
  const out: string[] = [];
  let line = '';
  // A script without spaces breaks between any two signs.
  for (const word of text.match(/[^\s\u2E80-\uA4CF\uAC00-\uD7A3]+|[\u2E80-\uA4CF\uAC00-\uD7A3]|\s+/gu) ?? []) {
    if (textEms((line + word).trimEnd()) <= width) {
      line += word;
      continue;
    }
    if (line.trim()) out.push(line.trim());
    line = word.trimStart();
    if (textEms(line) > width || out.length >= max) return null;
  }
  if (line.trim()) out.push(line.trim());
  return out.length <= max ? out : null;
}

export function layoutCellText(
  text: string,
  width: number,
  height: number,
  size: number,
  { lines = 2 }: { lines?: number } = {},
): { text: string; size: number }[] {
  const one = text.replace(/\s+/g, ' ').trim();
  if (!one) return [];
  const need = textEms(one) * size;
  const fits = Math.min(1, width / need);
  if (fits >= LEAST) return [{ text: one, size: size * fits }];
  for (let f = 1; f >= LAST - 1e-9; f -= 0.05) {
    const s = size * f;
    // The most lines of this size the cell is high enough for.
    const max = Math.min(lines, Math.floor(height / (s * 1.15) + 1e-9));
    const set = max > 1 ? wrap(one, width / s, max) : null;
    if (set) return set.map((t) => ({ text: t, size: s }));
  }
  return [{ text: one, size: size * Math.max(LAST, fits) }];
}
