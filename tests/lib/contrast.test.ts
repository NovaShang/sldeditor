/** Text and signs of the interface can be read in both themes (WCAG AA). */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../src/styles.css'), 'utf8');
const block = (from: string) => css.slice(css.indexOf(from), css.indexOf('}', css.indexOf(from)));
const themes = { light: block('  .ole-root {\n    /* Safe-area'), dark: block('  .dark .ole-root,') };

function luminance(theme: string, token: string): number {
  const hex = new RegExp(`--${token}:\\s*#([0-9a-f]{6});`).exec(theme)![1];
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe.each(Object.entries(themes))('%s theme', (_name, theme) => {
  const ratio = (a: string, b: string) => {
    const [hi, lo] = [luminance(theme, a), luminance(theme, b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };

  it.each([
    ['foreground', ['background', 'card', 'popover', 'muted', 'accent', 'canvas-bg']],
    ['muted-foreground', ['background', 'card', 'popover', 'muted', 'accent', 'canvas-bg']],
    ['primary-foreground', ['primary']],
    ['destructive', ['card', 'popover']],
    ['destructive-foreground', ['destructive']],
  ] as const)('%s reads as text', (text, surfaces) => {
    for (const s of surfaces) expect(ratio(text, s), `${text} on ${s}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['ring', ['background', 'card', 'accent', 'canvas-bg']],
    ['selection', ['canvas-bg']],
  ] as const)('%s shows as a line', (line, surfaces) => {
    for (const s of surfaces) expect(ratio(line, s), `${line} on ${s}`).toBeGreaterThanOrEqual(3);
  });
});

it('no text of the interface is thinned below that', () => {
  const files = import.meta.glob('../../src/{components,canvas}/**/*.tsx', { query: '?raw', import: 'default', eager: true });
  for (const [path, src] of Object.entries(files)) {
    expect(src, path).not.toMatch(/text-muted-foreground\/\d/);
  }
});
