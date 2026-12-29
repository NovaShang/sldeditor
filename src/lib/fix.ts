import type { DiagramFile, ElementId } from '../model';

/**
 * One change the editor proposes: "Q1 to 50 A". There is one only where the
 * outcome could be worked out; where it could not, there is no fix, never a
 * guess. All texts are translated already.
 */
export interface Fix {
  id: string;
  /** On the button: "Change to 50 A". */
  label: string;
  /** What is changed, from what to what: "Q1: C40 → C50". */
  change: string;
  /** What comes of it, and what it costs: "Carries 43.6 A. Incomer cable stays." */
  result?: string;
  /** What it changes or adds, to be marked in the preview. */
  targets: ElementId[];
  /** The drawing after it. Pure: the same call serves the preview and the change. */
  apply: (d: DiagramFile) => DiagramFile;
}
