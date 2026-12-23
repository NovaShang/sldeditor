import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('hover tints are never undone with `fill: inherit`, which paints outlines solid black', () => {
  const css = readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).not.toMatch(/fill:\s*inherit/);
  expect(css).toMatch(/@media \(hover: hover\) and \(pointer: fine\) \{\s*\.ole-element\.ole-hover-element-host/);
});
