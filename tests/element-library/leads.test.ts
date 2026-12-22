/**
 * A wire ends on the terminal point, so the symbol's own ink has to reach it:
 * a gap between the two prints as a broken connection.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/compiler';

/** Distance allowed: a hairline, and the 1 unit some capacitor and resistor
 *  leads stop short by, which their stroke covers. */
const SLACK = 1;

type Pt = [number, number];
function toSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function segments(svg: string): [Pt, Pt][] {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, 'image/svg+xml');
  const out: [Pt, Pt][] = [];
  const chain = (pts: Pt[]) => pts.slice(1).forEach((p, i) => out.push([pts[i], p]));
  for (const el of doc.querySelectorAll('*')) {
    const n = (k: string) => Number(el.getAttribute(k) ?? 0);
    if (el.tagName === 'line') out.push([[n('x1'), n('y1')], [n('x2'), n('y2')]]);
    if (el.tagName === 'rect') {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
      chain([[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]);
    }
    if (el.tagName === 'polyline' || el.tagName === 'polygon') {
      const v = el.getAttribute('points')!.trim().split(/[\s,]+/).map(Number);
      const pts = v.filter((_, i) => i % 2 === 0).map((x, i): Pt => [x, v[2 * i + 1]]);
      chain(el.tagName === 'polygon' ? [...pts, pts[0]] : pts);
    }
    if (el.tagName === 'path') {
      // The end points of each command: a lead ends in one.
      for (const m of el.getAttribute('d')!.matchAll(/(-?[\d.]+)[ ,]+(-?[\d.]+)(?=\s*(?:[A-Za-z]|$))/g)) {
        const at: Pt = [Number(m[1]), Number(m[2])];
        out.push([at, at]);
      }
    }
    if (el.tagName === 'circle' || el.tagName === 'ellipse') {
      const [rx, ry] = [n('r') || n('rx'), n('r') || n('ry')];
      chain(Array.from({ length: 73 }, (_, i): Pt => [n('cx') + rx * Math.cos((i * Math.PI) / 36), n('cy') + ry * Math.sin((i * Math.PI) / 36)]));
    }
  }
  return out;
}

describe('leads reach the terminals', () => {
  // Symbols turned by the build script carry a transform; their source is
  // drawn with its leads.
  const entries = [...LIBRARY.values()].filter((e) => !e.stretchable && !e.svg.includes('transform='));
  for (const e of entries) {
    const drawings = [['iec', e.svg] as const, ...Object.entries(e.variants ?? {}).map(([k, v]) => [k, v!.svg] as const)];
    for (const [std, svg] of drawings) {
      it(`${e.id} (${std})`, () => {
        const segs = segments(svg);
        for (const t of e.terminals) {
          const gap = Math.min(...segs.map(([a, b]) => toSegment([t.x, t.y], a, b)));
          expect(gap, t.id).toBeLessThanOrEqual(SLACK);
        }
      });
    }
  }
});
