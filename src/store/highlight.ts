/**
 * What the canvas lights up besides the selection: a supply path, the contacts
 * of a coil, the devices of a row. Never stored and never printed.
 */

import { create } from 'zustand';

export interface HighlightTag {
  /** Element, bus, wire or note it stands beside. */
  at: string;
  /** In bold, and what follows it: "P7", "222 / 200 A". */
  name?: string;
  text: string;
  /** `unsure` and `wrong` are numbers: a disc. */
  tone?: 'accent' | 'bad' | 'plain' | 'unsure' | 'wrong';
  /** Only while the printed names can be read: seen from far it says too much. */
  near?: boolean;
  /** Makes it a button. */
  onPress?: () => void;
  /** What the button is called for those who do not see it. */
  label?: string;
}

export interface HighlightLink {
  from: string;
  to: string;
  /** On one sheet: a curve from side to side, clear of the wires that leave
   *  both above and below. */
  curved?: boolean;
}

export interface Highlight {
  /** Who set it. Only the owner takes it away again. */
  owner: string;
  /** Elements, buses, junctions and wires that are lit. */
  lit: readonly string[];
  bad?: readonly string[];
  /** Lit as not certain, dashed; they do not fade either. */
  maybe?: readonly string[];
  /** Everything else fades. */
  dim?: boolean;
  /** Only a little: the rest is still read, as in a circuit whose contacts are
   *  understood by what is around them. */
  dimLess?: boolean;
  /** Labels never stand on printed names, however small these are. */
  clearOfNames?: boolean;
  /** Labels never stand on another device either: smaller, or left out where
   *  there is no room. For what the card says too. */
  yielding?: boolean;
  /** Labels of the same size at every zoom. */
  tags?: readonly HighlightTag[];
  /** Dashed lines between things no wire connects, as between two sheets. */
  links?: readonly HighlightLink[];
}

interface HighlightState {
  highlight: Highlight | null;
  show: (h: Highlight) => void;
  clear: (owner: string) => void;
}

export const useHighlight = create<HighlightState>((set) => ({
  highlight: null,
  show: (highlight) => set({ highlight }),
  clear: (owner) => set((s) => (s.highlight?.owner === owner ? { highlight: null } : s)),
}));
