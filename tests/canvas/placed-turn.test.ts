/** PV and battery go down with a pin towards what they will be wired to. */
import { beforeEach, describe, expect, it } from 'vitest';
import { dropElement } from '../../src/canvas/drop-on-bus';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
const empty = (extra: Partial<DiagramFile> = {}) => S().setDiagram({ version: '1', elements: [], ...extra } as DiagramFile);
const facing = (id: string) =>
  S().internal.elementToTerminals.get(id)!.map((r) => S().internal.terminals.get(r)!).filter((t) => !t.role).map((t) => t.orientation).sort();

beforeEach(() => empty());

describe('placing by hand', () => {
  it('points a PV module up, a battery up and down', () => {
    expect(facing(dropElement('pv', [500, 500]).newElementId)).toEqual(['n']);
    expect(facing(dropElement('battery', [900, 500]).newElementId)).toEqual(['n', 's']);
  });

  it('points it at the bus it hangs from, on either side', () => {
    empty({ buses: [{ id: 'B1', layout: { at: [0, 0], span: 400 } }] });
    const below = dropElement('pv', [0, 24]);
    const above = dropElement('pv', [100, -24]);
    expect([below.attachedToBus, above.attachedToBus]).toEqual([true, true]);
    expect(facing(below.newElementId)).toEqual(['n']);
    expect(facing(above.newElementId)).toEqual(['s']);
  });

  it('leaves other symbols, and circuit diagrams, as they were', () => {
    const q = dropElement('breaker', [0, 500]).newElementId;
    expect(S().diagram.layout![q].rot ?? 0).toBe(0);
    empty({ meta: { diagramType: 'circuit' } });
    const p = dropElement('battery', [0, 0]).newElementId;
    expect(S().diagram.layout![p].rot ?? 0).toBe(0);
  });

  it('does not touch what is added through the store', () => {
    const p = S().addElement('pv', [0, 0]);
    expect(S().diagram.layout![p].rot ?? 0).toBe(0);
  });
});
