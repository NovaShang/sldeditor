/** The drawing itself, without anything to take hold of: what the editor and
 *  the viewer both show, and what a fix is previewed in. */

import type { ReactNode } from 'react';
import { EditorStoreContext } from '../store';
import { useFixPreview } from '../store/fix-preview';
import { AnnotationLayer } from './AnnotationLayer';
import { BusLayer } from './BusLayer';
import { BusNameLayer, ContactIndexLayer, PinLabelLayer, SolderDotLayer } from './CircuitMarksLayer';
import { ElementLayer } from './ElementLayer';
import { FreeAnnotationLayer } from './FreeAnnotationLayer';
import { HighlightLinks } from './HighlightLayer';
import { JunctionLayer } from './JunctionLayer';
import { FixPreviewContext, useShownHighlight } from './lit';
import { SheetLayer } from './SheetLayer';
import { WireLayer } from './WireLayer';

export function DrawnLayers() {
  const shown = useShownHighlight();
  return (
    <g className="ole-drawn" data-dim={shown?.dim ? (shown.dimLess ? 'less' : '') : undefined}>
      <SheetLayer />
      <BusLayer />
      <WireLayer />
      <JunctionLayer />
      <SolderDotLayer />
      <ElementLayer />
      <AnnotationLayer />
      <PinLabelLayer />
      <ContactIndexLayer />
      <BusNameLayer />
      <FreeAnnotationLayer />
      <HighlightLinks />
    </g>
  );
}

/** What is in it draws the previewed fix while there is one. */
export function FixPreviewed({ children }: { children: ReactNode }) {
  const preview = useFixPreview((s) => s.preview);
  return (
    <FixPreviewContext.Provider value={preview}>
      <EditorStoreContext.Provider value={preview?.store ?? null}>{children}</EditorStoreContext.Provider>
    </FixPreviewContext.Provider>
  );
}
