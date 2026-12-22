/**
 * Drawings made with an earlier version open and export the same.
 *
 * Every rule that gives NEW devices something (a short designation, a rating
 * stamped on placement, a busbar name on the drawing) must leave the devices
 * of an existing document alone. These snapshots are the picture the previous
 * version drew: the example documents, and one document per drawing type with
 * every symbol of the library in it, the way old files carry them (ids such
 * as `make-contact1`, no name, no params) plus a named busbar.
 *
 * A diff here means somebody's finished drawing changed. Only update a
 * snapshot for a deliberate correction of a symbol, and say which one.
 *
 * Deliberate so far: the energy meter and the motor starter got the leads
 * between their frame and their terminals, a gap of 4 and 5 units that read
 * as a broken connection. Two short lines each; nothing else moved.
 *
 * Wires that read wrongly are routed round what they crossed; the snapshots do
 * not change for it, see `CORRECTED` and `corrected-wires.ts`.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/compiler';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg } from '../../src/lib/export-image';
import { entryFitsDiagramType, type DiagramFile, type DiagramType } from '../../src/model';
import { compileWithOldLines, type CorrectedWires } from './corrected-wires';
import { CIRCUIT_DIAGRAM } from '../../src/demo/circuit-diagram';

/** The library as it stood when the snapshots were written: symbols added
 *  since are not in any old drawing, so they are left out here. */
const KINDS_SINCE = new Set<string>([]);

function everySymbol(type: DiagramType): DiagramFile {
  const kinds = [...LIBRARY.values()]
    .filter((e) => e.id !== 'busbar' && entryFitsDiagramType(e, type) && !KINDS_SINCE.has(e.id))
    .map((e) => e.id)
    .sort();
  const at = (i: number): [number, number] => [(i % 10) * 200, Math.floor(i / 10) * 260 + 200];
  return {
    version: '1',
    meta: { title: `every symbol (${type})`, ...(type === 'circuit' ? { diagramType: type } : {}) },
    elements: kinds.map((kind) => ({
      id: `${kind}1`,
      kind,
      ...(kind === 'breaker' ? { params: { In: 16, poles: 1, Icu: 6 } } : {}),
    })),
    buses: [{ id: 'B1', name: '10 kV Bus A', params: { Un: 10 }, layout: { at: [900, 0], span: 1800 } }],
    wires: [
      { id: 'w1', ends: ['B1', 'breaker1.t1'] },
      { id: 'w2', ends: ['breaker1.t2', 'energy-meter1.t1'] },
    ],
    layout: Object.fromEntries(kinds.map((kind, i) => [`${kind}1`, { at: at(i) }])),
  };
}

const FIXTURES: [string, DiagramFile][] = [
  ['demo-circuit', CIRCUIT_DIAGRAM],
  ['every-symbol-sld', everySymbol('sld')],
  ['every-symbol-circuit', everySymbol('circuit')],
];

const CORRECTED: Record<string, CorrectedWires> = {
  'every-symbol-circuit': {
    // Ran down through the symbol placed below the breaker.
    'breaker1.t2 energy-meter1.t1': [[1400, 220], [1400, 480], [1600, 480], [1600, 686]],
  },
};

describe('an existing drawing exports as it did', () => {
  for (const [name, file] of FIXTURES) {
    it(`${name}: SVG`, async () => {
      const svg = buildExportSvg(compileWithOldLines(file, CORRECTED[name]), { title: name });
      await expect(svg).toMatchFileSnapshot(`__snapshots__/existing-drawings/${name}.svg`);
    });
    it(`${name}: DXF`, async () => {
      const dxf = buildExportDxf(compileWithOldLines(file, CORRECTED[name]), { title: name });
      await expect(dxf).toMatchFileSnapshot(`__snapshots__/existing-drawings/${name}.dxf`);
    });
  }
});
