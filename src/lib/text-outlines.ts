/**
 * Text a PDF can set with its built-in fonts.
 *
 * Those fonts know Windows-1252 and nothing else: no Δ, Ω, ≥, √ or →, which is
 * everyday text on an electrical drawing. A page holding a single one could
 * not be written as text, so the whole page became a picture. Here such a sign
 * is drawn as an outline at the spot the font would have put it; everything
 * around it stays text that can be selected and searched.
 *
 * Scripts with their own alphabet (Chinese, Cyrillic, Arabic…) are left alone:
 * those need a font.
 */

import { OUTLINES, WIDTHS } from './text-outline-data';

/** The same sign under another code, or one nobody can tell from it. */
const TWINS: Readonly<Record<string, string>> = {
  '\u03bc': '\u00b5', // Greek mu: micro
  '\u2126': 'Ω', // ohm sign: capital omega
  '\u2206': 'Δ', // increment
  '\u25b3': 'Δ', // white triangle, the delta winding
  '\u2212': '\u2013', // minus
  '\u2010': '-',
  '\u2011': '-',
  '\u2032': "'",
  '\u2033': '"',
  '\u2300': 'Ø', // diameter
  '\u2205': 'Ø',
  '\u22c5': '·',
  '\u2219': '·',
  '\u223c': '~',
  '\u2103': '°C',
  '\u03d5': 'φ',
  '\u2002': ' ',
  '\u2003': ' ',
  '\u2007': ' ',
  '\u2009': ' ',
  '\u200a': ' ',
  '\u202f': ' ',
  '\u200b': '',
  '\u200e': '',
  '\u200f': '',
  '\ufeff': '',
};

const ADVANCE: ReadonlyMap<string, number> = new Map(
  WIDTHS.flatMap(([w, chars]) => [...chars].map((c) => [c, w] as const)),
);

/** Bold sets a little wider; only a frame's name is ever bold. */
const BOLD = 1.06;

type Piece = { text: string; w: number } | { d: string; w: number };

/** Text split into runs the PDF fonts have and signs to draw; null when there
 *  is nothing to draw, or a character has no outline. */
function pieces(text: string): Piece[] | null {
  const out: Piece[] = [];
  let drawn = false;
  for (const ch of text) {
    const known = ADVANCE.get(ch);
    if (known !== undefined) {
      const last = out[out.length - 1];
      if (last && 'text' in last) {
        last.text += ch;
        last.w += known;
      } else out.push({ text: ch, w: known });
      continue;
    }
    const o = Object.hasOwn(OUTLINES, ch) ? OUTLINES[ch] : undefined;
    if (!o) return null;
    out.push({ w: o[0], d: o[1] });
    drawn = true;
  }
  return drawn ? out : null;
}

const attrsOf = (s: string): Record<string, string> =>
  Object.fromEntries([...s.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

/** What only lays out text; the rest (fill, transform…) goes on every piece. */
const TEXT_ONLY = /^(x|y|text-anchor|font-.*)$/;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_m, e: string) => ENTITIES[e]);
const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Rewrite the `<text>` elements of an exported SVG that the built-in PDF fonts
 * cannot set. Works on the markup `buildExportSvg` writes: plain text content,
 * numeric `x` / `y`, the type size on the element or on a group around it.
 */
export function outlinePdfText(svg: string): string {
  const inherited: Record<string, string>[] = [{}];
  return svg.replace(
    /<text\b([^>]*)>([^<]*)<\/text>|<g\b([^>]*?)(\/?)>|<\/g>/g,
    (whole: string, textAttrs?: string, content?: string, groupAttrs?: string, closed?: string) => {
      if (textAttrs === undefined) {
        if (groupAttrs === undefined) inherited.pop();
        else if (!closed) inherited.push({ ...inherited[inherited.length - 1], ...attrsOf(groupAttrs) });
        return whole;
      }
      const raw = unescapeXml(content ?? '');
      const text = Array.from(raw, (c) => TWINS[c] ?? c).join('');
      const parts = pieces(text);
      if (!parts) return text === raw ? whole : `<text${textAttrs}>${escapeXml(text)}</text>`;

      const own = attrsOf(textAttrs);
      const all = { ...inherited[inherited.length - 1], ...own };
      const k = (parseFloat(all['font-size'] ?? '16') / 1000) * (all['font-weight'] === 'bold' ? BOLD : 1);
      const total = parts.reduce((sum, p) => sum + p.w, 0) * k;
      const anchor = all['text-anchor'];
      const y = Number(own.y ?? 0);
      let x = Number(own.x ?? 0) - (anchor === 'middle' ? total / 2 : anchor === 'end' ? total : 0);

      const list = (keep: (name: string) => boolean) =>
        Object.entries(own)
          .filter(([name]) => keep(name))
          .map(([name, v]) => ` ${name}="${v}"`)
          .join('');
      const shared = list((n) => !TEXT_ONLY.test(n));
      const type = list((n) => n.startsWith('font-'));
      return parts
        .map((p) => {
          let at = x;
          x += p.w * k;
          if ('d' in p) return `<path d="${place(p.d, at, y, k)}"${shared}/>`;
          // A leading space would be collapsed: step over it instead.
          const lead = p.text.length - p.text.trimStart().length;
          at += lead * SPACE * k;
          const run = p.text.trim();
          return run && `<text x="${round(at)}" y="${y}" text-anchor="start"${type}${shared}>${escapeXml(run)}</text>`;
        })
        .join('');
    },
  );
}

const SPACE = ADVANCE.get(' ')!;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** An outline at its place in the drawing: real coordinates, no transform, so
 *  an inherited halo keeps its width. */
function place(d: string, x: number, y: number, k: number): string {
  let isX = false;
  return d.replace(/-?\d+/g, (n) => {
    isX = !isX;
    return String(round(Number(n) * k + (isX ? x : y)));
  });
}
