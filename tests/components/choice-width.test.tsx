/** No layout here: that the list is as wide as its longest entry is held by the
 *  rule and the class it goes by. The widths were measured in a browser. */
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { Choice } from '../../src/components/shell/ShortFields';

it('a list to choose from is never narrower than what it says: "Auto 30 mA B"', () => {
  const html = renderToStaticMarkup(
    <Choice label="RCD" value={null} auto="Auto 30 mA B" options={[{ value: '30 mA B', label: '30 mA B' }]} onAuto={() => {}} onPick={() => {}} />,
  );
  expect(html).toMatch(/^<label class="row pick"><span>RCD<\/span><select class="ole-fi/);
  const css = readFileSync('src/shell.css', 'utf8');
  const rules = [...css.matchAll(/([^{}]*\.row\.pick > \.ole-fi[^{}]*)\{([^}]*)\}/g)].map((m) => m[2]);
  expect(rules.length).toBeGreaterThan(0);
  for (const r of rules) {
    expect(r).toMatch(/[^-]width: auto/);
    expect(r).not.toMatch(/max-width/);
  }
});
