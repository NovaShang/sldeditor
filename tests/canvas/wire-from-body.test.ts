import { expect, it } from 'vitest';
import { pinOfPressedDevice } from '../../src/canvas/wire-drag';
import { useEditorStore } from '../../src/store';

it('a wire pressed on a device starts at its nearest pin', () => {
  useEditorStore.getState().setDiagram({
    version: '1',
    elements: [{ id: 'QF1', kind: 'breaker' }],
    layout: { QF1: { at: [0, 0] } },
  });
  expect(pinOfPressedDevice(null, [-2, 10])).toMatchObject({ ref: 'QF1.t2', world: [0, 20], create: false });
  expect(pinOfPressedDevice(null, [3, -6])).toMatchObject({ ref: 'QF1.t1' });
  expect(pinOfPressedDevice(null, [40, 10])).toBeNull();
});
