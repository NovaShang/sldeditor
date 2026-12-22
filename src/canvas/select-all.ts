/**
 * Select everything drawn, across both selection channels: devices, buses and
 * junctions, plus the free annotations (text, frames, enclosures, tables). The
 * same set a marquee around the whole drawing catches, so copy / paste and
 * delete after it are complete. Wires follow the objects they join and drawing
 * sheets are their own single-target selection, exactly as with the marquee.
 */

import { useEditorStore } from '../store';

export function selectAll(): void {
  const { diagram, setSelection } = useEditorStore.getState();
  setSelection(
    [...diagram.elements, ...(diagram.buses ?? []), ...(diagram.junctions ?? [])].map((x) => x.id),
    (diagram.annotations ?? []).map((a) => a.id),
  );
}
