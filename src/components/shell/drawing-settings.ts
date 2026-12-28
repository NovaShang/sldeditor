/** Writing the settings that belong to the drawing: saved with it, the same in
 *  every export. A value at its default is not stored, so a drawing that never
 *  touched the setting is saved as before the setting existed. */

import { LABEL_FONT_SIZE, LABEL_FONT_SIZE_MAX, LABEL_FONT_SIZE_MIN, resolveLabelFontSize } from '../../lib/element-labels';
import type { DiagramMeta, LabelMode, SymbolStandard } from '../../model';
import { useEditorStore } from '../../store';

function setMeta(change: (meta: DiagramMeta) => void): void {
  useEditorStore.getState().dispatch((d) => {
    const meta = { ...(d.meta ?? {}) };
    change(meta);
    return { ...d, meta };
  });
}

export const setLabelMode = (next: LabelMode): void =>
  setMeta((m) => {
    m.labelMode = next;
  });

export const setSymbolStandard = (next: SymbolStandard): void =>
  setMeta((m) => {
    if (next === 'iec') delete m.symbolStandard;
    else m.symbolStandard = next;
  });

export const setWireHops = (on: boolean): void =>
  setMeta((m) => {
    if (on) m.wireHops = true;
    else delete m.wireHops;
  });

export const setLabelFontSize = (next: number): void =>
  setMeta((m) => {
    if (next === LABEL_FONT_SIZE) delete m.labelFontSize;
    else m.labelFontSize = next;
  });

/** Small, medium, large. Any other size is reached with the stepper. */
export const LABEL_SIZES = { s: LABEL_FONT_SIZE_MIN, m: LABEL_FONT_SIZE, l: 10 } as const;

const STEPS = [LABEL_FONT_SIZE_MIN, 6, LABEL_FONT_SIZE, 8, 9, 10, 12, 14, 16, 20, 24, 28, LABEL_FONT_SIZE_MAX];

export function stepLabelFontSize(dir: 1 | -1): void {
  const cur = resolveLabelFontSize(useEditorStore.getState().diagram.meta?.labelFontSize);
  const next = dir > 0 ? STEPS.find((s) => s > cur) : STEPS.filter((s) => s < cur).at(-1);
  if (next !== undefined) setLabelFontSize(next);
}
