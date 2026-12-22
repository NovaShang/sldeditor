/**
 * Pub/sub for the cursor's hover target on the canvas. `useHoverHighlight`
 * publishes the current `data-element-id` (or null when leaving an element);
 * `ElementHoverLabel` subscribes to render a small floating name tag. The
 * device pin under the cursor travels apart, so the tag can name it.
 */

import type { ElementId, TerminalRef } from '../model';

type Listener = (id: ElementId | null) => void;

let current: ElementId | null = null;
const listeners = new Set<Listener>();

export function publishHoverElement(id: ElementId | null): void {
  if (id === current) return;
  current = id;
  for (const l of listeners) l(id);
}

export function getHoverElement(): ElementId | null {
  return current;
}

export function subscribeHoverElement(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

type PinListener = (ref: TerminalRef | null) => void;

let currentPin: TerminalRef | null = null;
const pinListeners = new Set<PinListener>();

export function publishHoverPin(ref: TerminalRef | null): void {
  if (ref === currentPin) return;
  currentPin = ref;
  for (const l of pinListeners) l(ref);
}

export function subscribeHoverPin(fn: PinListener): () => void {
  pinListeners.add(fn);
  return () => {
    pinListeners.delete(fn);
  };
}
