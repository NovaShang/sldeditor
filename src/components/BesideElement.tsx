/** Something small that stands beside a thing on the drawing and goes with it
 *  when the view moves, at its own size. */

import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { AnnBBox } from '../lib/annotation-geom';
import { withLabels } from '../canvas/lit';
import { visibleSpan } from '../canvas/fit-to-content';
import { getViewportApi } from '../canvas/viewport-bus';
import { usePanels } from '../hooks/use-panels';
import { useEditorStore } from '../store';

const GAP = 12;
const EDGE = 8;
/** Of the main toolbar. */
const FOOT = 84;

export function BesideElement(props: { at: string; children: ReactNode; onOut?: (out: boolean) => void }) {
  const table = usePanels((s) => s.mainView === 'table');
  return table ? null : <BesideThing {...props} />;
}

function BesideThing({ at, ...rest }: { at: string; children: ReactNode; onOut?: (out: boolean) => void }) {
  const internal = useEditorStore((s) => s.internal);
  const diagram = useEditorStore((s) => s.diagram);
  // Clear of the name and ratings, which stand beside the symbol.
  const box = useMemo(() => withLabels(internal, diagram)(at), [internal, diagram, at]);
  return <Beside box={box} {...rest} />;
}

/** Beside a part of the drawing. */
export function Beside({ box, children, onOut }: {
  box: AnnBBox | null;
  children: ReactNode;
  /** Told when that part leaves the view, and when it is back. */
  onOut?: (out: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const told = useRef(onOut);
  useLayoutEffect(() => {
    told.current = onOut;
  });

  useLayoutEffect(() => {
    const el = ref.current;
    const api = getViewportApi();
    if (!el || !box || !api) return;
    let size = [0, 0];
    let room = [0, 0];
    // Clear of the panels at the sides.
    let free = { x0: 0, x1: 0 };
    let rest = 0;
    let was: boolean | undefined;
    const place = () => {
      const { tx, ty, scale } = api.getViewport();
      const [l, r, top, foot] = [tx + scale * box.minX, tx + scale * box.maxX, ty + scale * box.minY, ty + scale * box.maxY];
      const [w, h] = size;
      const out = r <= free.x0 || l >= free.x1 || foot < 0 || top > room[1];
      el.style.visibility = out ? 'hidden' : '';
      if (out !== was) told.current?.((was = out));
      if (out) return;
      const sideways = r + GAP + w <= free.x1 - EDGE;
      // Something large that does not fit under it either stands over the
      // drawing at the side, rather than half out of view.
      const low = !sideways && foot + GAP + h > room[1] - FOOT;
      const x = sideways ? r + GAP : low ? free.x1 - EDGE - w : Math.max(free.x0 + EDGE, Math.min(free.x1 - EDGE - w, (l + r - w) / 2));
      const y = sideways || low ? Math.max(EDGE, Math.min(room[1] - FOOT - h, (top + foot - h) / 2)) : foot + GAP;
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    const measure = () => {
      size = [el.offsetWidth, el.offsetHeight];
      room = [el.offsetParent?.clientWidth ?? 0, el.offsetParent?.clientHeight ?? 0];
      const rect = el.offsetParent?.getBoundingClientRect();
      free = rect?.width ? visibleSpan(rect) : { x0: 0, x1: room[0] };
      place();
    };
    measure();
    // A panel may have come or gone since.
    const off = api.subscribe(() => {
      place();
      clearTimeout(rest);
      rest = window.setTimeout(measure, 150);
    });
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    if (el.offsetParent) watch?.observe(el.offsetParent);
    // A wheel over it means the drawing.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      api.wheel(e);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      off();
      clearTimeout(rest);
      watch?.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, [box]);

  if (!box) return null;
  return (
    <div ref={ref} className="ole-beside">
      {children}
    </div>
  );
}
