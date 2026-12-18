/**
 * The palette on a single-line diagram, through every output: canvas, SVG
 * export (which PNG and PDF are rasterised / paged from) and DXF. Circuit
 * diagrams are covered by `circuit-render.test.ts`; this pins that the newer
 * names and the PE green-yellow work without `diagramType: 'circuit'`, and
 * that a colour this bundle does not know still renders.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OneLineViewer } from '../../src/OneLineViewer';
import { createStaticTagSource } from '../../src/runtime/tag-source';
import { compile } from '../../src/compiler';
import { buildExportSvg } from '../../src/lib/export-image';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { PE_STRIPE_DASHARRAY } from '../../src/lib/circuit-marks';
import { NAMED_COLORS, PE_STRIPE } from '../../src/lib/colors';
import type { DiagramColor, DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function doc(peColor: DiagramColor = 'green-yellow'): DiagramFile {
  return {
    version: '1',
    elements: [
      { id: 'Q1', kind: 'breaker', color: 'violet' },
      { id: 'Q2', kind: 'breaker', color: 'pink' },
    ],
    buses: [{ id: 'B1', layout: { at: [100, 0], span: 200 } }],
    wires: [
      { id: 'w1', ends: ['B1', 'Q1.t1'], color: 'brown' },
      { id: 'w2', ends: ['B1', 'Q2.t1'], color: peColor },
    ],
    layout: { Q1: { at: [40, 80] }, Q2: { at: [160, 80] } },
  };
}

const entities = (dxf: string) => dxf.slice(dxf.indexOf('ENTITIES'));
const yellowDashes = (dxf: string) => (dxf.match(/LINE\n8\nWIRES\n62\n2\n/g) ?? []).length;

describe('SVG export (and so PNG / PDF)', () => {
  it('stripes a green-yellow wire on a single-line diagram', () => {
    const svg = buildExportSvg(compile(doc()));
    expect(svg).toContain(`stroke="${NAMED_COLORS['green-yellow'].light}"`);
    expect(svg).toContain(`stroke="${PE_STRIPE.light}" stroke-dasharray="${PE_STRIPE_DASHARRAY}"`);
  });

  it('paints violet, pink and brown in their light ink', () => {
    const svg = buildExportSvg(compile(doc()));
    for (const c of ['violet', 'pink', 'brown'] as const) {
      expect(svg).toContain(NAMED_COLORS[c].light);
    }
  });

  it('draws no stripes for a plain green wire', () => {
    expect(buildExportSvg(compile(doc('green')))).not.toContain(PE_STRIPE.light);
  });

  it('renders a colour unknown to this bundle in default ink', () => {
    const svg = buildExportSvg(compile(doc('chartreuse' as DiagramColor)));
    expect(svg).not.toContain(PE_STRIPE.light);
    expect(svg).toContain('stroke="black"');
  });
});

describe('DXF export', () => {
  it('writes the green-yellow wire as green plus yellow dash LINEs', () => {
    const dxf = entities(buildExportDxf(compile(doc())));
    expect(dxf).toMatch(/POLYLINE\n8\nWIRES\n62\n3\n/);
    expect(yellowDashes(dxf)).toBeGreaterThan(0);
    expect(yellowDashes(entities(buildExportDxf(compile(doc('green')))))).toBe(0);
  });

  it('colours violet and pink symbols by their ACI index', () => {
    const dxf = entities(buildExportDxf(compile(doc())));
    expect(dxf).toContain(`\n8\nELEMENTS\n62\n${NAMED_COLORS.violet.aci}\n`);
    expect(dxf).toContain(`\n8\nELEMENTS\n62\n${NAMED_COLORS.pink.aci}\n`);
  });
});

describe('canvas', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('stripes a green-yellow wire and classes the new inks', async () => {
    await act(async () => {
      root.render(<OneLineViewer diagram={doc()} tags={createStaticTagSource({})} />);
    });
    expect(container.querySelectorAll('.ole-pe-stripe').length).toBeGreaterThan(0);
    expect(container.querySelector('.ole-wire.ole-ink-green-yellow')).not.toBeNull();
    expect(container.querySelector('.ole-wire.ole-ink-brown')).not.toBeNull();
    expect(container.querySelector('.ole-ink-violet')).not.toBeNull();
    expect(container.querySelector('.ole-ink-pink')).not.toBeNull();
  });
});
