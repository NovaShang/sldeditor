/**
 * Pub/sub for the in-progress wire target. WireTool publishes the current
 * candidate (a real terminal or a bus body projection); WirePreview
 * subscribes and renders an indicator so the user sees *where* a release
 * would land before they release.
 */

import type { WireEnd, WireId } from '../model';
import type { WireEndSpec } from '../store';

export interface WireTarget {
  /** Existing connectable ref, or null when this target will mint a junction. */
  ref: WireEnd | null;
  /** World-frame coords of where the connection will physically attach. */
  world: [number, number];
  /** True when the target is a bare bus id. */
  isBus: boolean;
  /** Set when releasing here mints a junction (empty space, or a wire tap). */
  create?: 'junction';
  /** How a release here resolves (`connectWire`), so the preview can draw the
   *  wire it would make. */
  spec?: WireEndSpec;
  /** The wires it would be joined to there, to light up. */
  hosts?: WireId[];
  /** Nothing the wire could end on: a release here changes nothing. */
  idle?: boolean;
  /** The route a release here would store, origin first, when it is not
   *  the straight line (a branch pulled out of a rail). */
  path?: [number, number][];
}

type Listener = (target: WireTarget | null) => void;

let current: WireTarget | null = null;
const listeners = new Set<Listener>();

const hostOf = (t: WireTarget) => (t.spec && 'onWire' in t.spec ? t.spec.onWire : null) + (t.hosts ?? []).join();

export function publishWireTarget(t: WireTarget | null): void {
  if (
    (t === null && current === null) ||
    (t &&
      current &&
      t.ref === current.ref &&
      t.world[0] === current.world[0] &&
      t.world[1] === current.world[1] &&
      !t.idle === !current.idle &&
      hostOf(t) === hostOf(current))
  ) {
    return;
  }
  current = t;
  for (const l of listeners) l(t);
}

export function getWireTarget(): WireTarget | null {
  return current;
}

export function subscribeWireTarget(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
