import type { Bus } from '../model';

/**
 * A busbar from an older drawing says nothing about its label and is drawn
 * without one. Once the user writes its name or voltage they expect to see it,
 * so the label comes on in the same step. One hidden on purpose stays hidden.
 */
export function showEditedBus(bus: Bus, circuit: boolean): Partial<Bus> {
  return !circuit && bus.showName === undefined ? { showName: true } : {};
}
