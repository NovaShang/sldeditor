import type { LibraryEntry } from '../model/library';
import { thumbViewBox } from '../lib/symbol-thumb';

/** A library symbol as a small picture: the device fills the slot, and its
 *  lines are equally strong whatever the symbol's real size. */
export function SymbolThumb({ entry, width, height }: { entry: LibraryEntry; width: number; height: number }) {
  return (
    <svg
      aria-hidden
      viewBox={thumbViewBox(entry, width, height)}
      width={width}
      height={height}
      className="ole-symbol ole-symbol-thumb shrink-0"
      preserveAspectRatio="xMidYMid meet"
      dangerouslySetInnerHTML={{ __html: entry.svg }}
    />
  );
}
