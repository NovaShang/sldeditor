/** What a new drawing starts with. An existing drawing never comes through
 *  here: it keeps what its own file says. */

import type { DiagramFile, DiagramType, SymbolStandard } from './types';
import { regionOf } from './region';

/** Countries whose drawings use ANSI / IEEE symbols as a rule. This line is
 *  the choice: an empty set makes every new drawing IEC again. */
const ANSI_REGIONS: ReadonlySet<string> = new Set(['US', 'CA', 'PR']);

/** The symbol standard a new drawing starts with, from the user's region. */
export function defaultSymbolStandard(languages?: readonly string[], timeZone?: string): SymbolStandard {
  const region = regionOf(languages, timeZone);
  return region !== undefined && ANSI_REGIONS.has(region) ? 'ansi' : 'iec';
}

/**
 * The empty drawing. It hops its wire crossings; a drawing that predates the
 * setting keeps the look it was made with (absent = off). Type and standard
 * are written only where they differ from what absent means.
 */
export function newDrawing(type: DiagramType = 'sld', standard: SymbolStandard = defaultSymbolStandard()): DiagramFile {
  return {
    version: '1',
    meta: {
      ...(type === 'sld' ? {} : { diagramType: type }),
      ...(standard === 'ansi' ? { symbolStandard: standard } : {}),
      wireHops: true,
      ...(type === 'circuit' ? { contactIndex: true } : {}),
    },
    elements: [],
  };
}
