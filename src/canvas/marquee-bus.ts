/**
 * Tiny pub/sub for the marquee selection rect (in SVG coords). Used by
 * SelectTool to publish rect updates and by `<MarqueeOverlay>` to render
 * without bouncing through the editor store.
 */

export interface MarqueeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Listener = (rect: MarqueeRect | null) => void;

let current: MarqueeRect | null = null;
const listeners = new Set<Listener>();

export function publishMarquee(rect: MarqueeRect | null): void {
  current = rect;
  for (const l of listeners) l(rect);
}

export function getMarquee(): MarqueeRect | null {
  return current;
}

export function subscribeMarquee(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ---- Armed-marquee anchor (touch) ------------------------------------------
// On touch, a marquee starts with a long-press on empty canvas (PanTool). The
// anchor is published once the press has been held long enough, so the user
// sees that the next drag will draw a box instead of panning.

type AnchorListener = (pt: [number, number] | null) => void;

let anchor: [number, number] | null = null;
const anchorListeners = new Set<AnchorListener>();

export function publishMarqueeAnchor(pt: [number, number] | null): void {
  anchor = pt;
  for (const l of anchorListeners) l(pt);
}

export function getMarqueeAnchor(): [number, number] | null {
  return anchor;
}

export function subscribeMarqueeAnchor(fn: AnchorListener): () => void {
  anchorListeners.add(fn);
  return () => {
    anchorListeners.delete(fn);
  };
}
