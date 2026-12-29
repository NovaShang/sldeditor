/** Writing the settings that belong to the drawing: saved with it, the same in
 *  every export. A value at its default is not stored, so a drawing that never
 *  touched the setting is saved as before the setting existed. */

import { useGrid } from '../../canvas/grid';
import { libraryEntries } from '../../element-library';
import { useT } from '../../i18n';
import { useLibT } from '../../i18n/library';
import { LABEL_FONT_SIZE, LABEL_FONT_SIZE_MIN } from '../../lib/element-labels';
import { diagramTypeOf, type DiagramMeta, type LabelMode, type SymbolStandard } from '../../model';
import { entryFitsDiagramType } from '../../model/diagram-type';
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

export const setContactIndex = (on: boolean): void =>
  setMeta((m) => {
    if (on) m.contactIndex = true;
    else delete m.contactIndex;
  });

export const setLabelFontSize = (next: number): void =>
  setMeta((m) => {
    if (next === LABEL_FONT_SIZE) delete m.labelFontSize;
    else m.labelFontSize = next;
  });

/** Small, medium, large. Any other size is typed. */
export const LABEL_SIZES = { s: LABEL_FONT_SIZE_MIN, m: LABEL_FONT_SIZE, l: 10 } as const;

/** What another symbol standard changes. Read from the library, so it cannot
 *  promise more than there is. */
export function useStandardHint(): string {
  const t = useT();
  const libT = useLibT();
  const type = useEditorStore((s) => diagramTypeOf(s.diagram));
  const differing = libraryEntries
    .filter((e) => e.variants?.ansi && entryFitsDiagramType(e, type))
    .map((e) => libT(`${e.id}.name`, e.name).replace(/\s*[(（].*$/, ''));
  return t('view.standardHint', { names: differing.join(', ') });
}

/** Seeing the grid and snapping to it, both at once. */
export function setGrid(on: boolean): void {
  const { shown, snap, toggle } = useGrid.getState();
  if (shown !== on) toggle('shown');
  if (snap !== on) toggle('snap');
}
