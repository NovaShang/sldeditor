/**
 * Touch wording for hints that describe a mouse.
 *
 * "Click", "right-click", "scroll to zoom", "hold Space", "the library on the
 * left" are wrong on a phone or tablet: there is no right button, no wheel,
 * no Space bar, and the library is a sheet, not a column on the left. Each
 * such hint has a touch twin; components ask for the key through `touchKey`
 * on a coarse primary pointer, and the mouse wording stays exactly as it was.
 * Composes with `termKey` (apply that first): the circuit wording has touch
 * twins of its own.
 */

import type { LocaleKey } from './messages';

const TOUCH_TERMS: Partial<Record<LocaleKey, LocaleKey>> = {
  'onboard.step1.body': 'onboard.step1.bodyTouch',
  'onboard.step2.body': 'onboard.step2.bodyTouch',
  'onboard.step3.body': 'onboard.step3.bodyTouch',
  'onboard.rail.body': 'onboard.rail.bodyTouch',
  'mode.placeNoKind': 'mode.placeNoKindTouch',
  'mode.selectEmpty': 'mode.selectEmptyTouch',
  'mode.selectWithSel': 'mode.selectWithSelTouch',
  'mode.pan': 'mode.panTouch',
  'mode.placeNormal': 'mode.placeNormalTouch',
  'mode.placeNormalCircuit': 'mode.placeNormalCircuitTouch',
  'mode.junction': 'mode.junctionTouch',
  'mode.text': 'mode.textTouch',
  'mode.escOther': 'mode.escOtherTouch',
  'mode.escSelect': 'mode.escSelectTouch',
};

/** The key to show for `key` when the primary pointer is (not) a finger. */
export function touchKey(key: LocaleKey, coarse: boolean): LocaleKey {
  return (coarse && TOUCH_TERMS[key]) || key;
}
