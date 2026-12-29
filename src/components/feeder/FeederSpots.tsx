/** The plus at the free end of every busbar, and on the DC input of a
 *  converter. Pulled away from it or pressed, it asks what to connect. */

import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getViewportApi } from '../../canvas/viewport-bus';
import { useT } from '../../i18n';
import { spotsOf } from '../../lib/feeder-plan';
import { useEditorStore } from '../../store';
import { useCircuitDraft } from '../../store/circuit-draft';
import { useFixPreview } from '../../store/fix-preview';
import { useHighlight } from '../../store/highlight';
import { startAdding } from '../shell/add-circuit';
import type { FeederSpot } from '../../lib/circuit-edit';

/** Kept between the end of the busbar and the plus, on screen. */
const APART_PX = 26;
/** Below this a busbar is a dash, and its plus would hide it. */
const LEAST_SCALE = 0.25;
const PULL_PX = 5;

export function FeederSpots() {
  const tool = useEditorStore((s) => s.activeTool);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const open = useCircuitDraft((s) => s.spot);
  // A fix is being shown: the marks belong to the drawing as it is.
  const busy = useFixPreview((s) => s.preview !== null && !s.preview.look);
  // The canvas is mounted after this, the first time.
  const [ready, setReady] = useState(() => !!getViewportApi());
  useEffect(() => {
    if (ready) return;
    let frame = 0;
    const look = () => (getViewportApi() ? setReady(true) : (frame = requestAnimationFrame(look)));
    look();
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  const on = ready && !busy && (tool === 'select' || tool === 'pan' || tool === 'circuit');
  // Looking for room at every busbar takes a while on a large drawing: an edit
  // does not wait for it.
  const drawing = useDeferredValue(useMemo(() => ({ diagram, internal }), [diagram, internal]));
  const spots = useMemo(() => (on ? spotsOf(drawing.diagram, drawing.internal) : []), [on, drawing]);
  return spots.filter((s) => tool !== 'circuit' || s.id === open).map((s) => <Spot key={s.id} spot={s} active={tool === 'circuit'} />);
}

function Spot({ spot, active }: { spot: FeederSpot; active: boolean }) {
  const t = useT();
  const plus = useRef<HTMLButtonElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const press = useRef<{ id: number; x: number; y: number; pulled: boolean } | null>(null);
  const pulled = useRef(false);
  const [held, setHeld] = useState(false);
  // Something else is being shown on the drawing: these step back with it.
  const dim = useHighlight(({ highlight: h }) => (h?.dim ? (h.dimLess ? 'less' : '') : undefined));

  useLayoutEffect(() => {
    const api = getViewportApi();
    const [el, dash] = [plus.current, line.current];
    if (!api || !el || !dash) return;
    const place = () => {
      const { tx, ty, scale } = api.getViewport();
      const from = [tx + spot.from[0] * scale, ty + spot.from[1] * scale];
      const to = spot.mark ?? spot.at;
      const at = [tx + to[0] * scale, ty + to[1] * scale];
      // Along the busbar, or beside the string that is there.
      const k = spot.out[0] === 0 ? 0 : 1;
      // Where there is no place for a circuit, beside the end.
      if (!spot.mark && at[k] === from[k] && !spot.inside && !spot.id.includes('.')) at[k] += APART_PX;
      const room = [el.offsetParent?.clientWidth ?? 0, el.offsetParent?.clientHeight ?? 0];
      const out = scale < LEAST_SCALE || at[0] < 0 || at[1] < 0 || at[0] > room[0] || at[1] > room[1];
      el.style.visibility = dash.style.visibility = out ? 'hidden' : '';
      el.style.transform = `translate(${at[0]}px, ${at[1]}px) translate(-50%, -50%)`;
      // Only along it: a plus over the busbar has no line to its end.
      const long = Math.abs(to[1 - k] - spot.from[1 - k]) > 1 || (spot.full && at[k] < from[k]) ? 0 : Math.abs(at[k] - from[k]);
      const start = [Math.min(at[0], from[0]), Math.min(at[1], from[1])];
      dash.style.transform = `translate(${start[0]}px, ${start[1]}px) ${k ? 'rotate(90deg)' : ''}`;
      dash.style.width = `${long}px`;
    };
    place();
    const off = api.subscribe(place);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      api.wheel(e);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      off();
      el.removeEventListener('wheel', onWheel);
    };
  }, [spot]);

  const end = (id: number, cancelled: boolean) => {
    const p = press.current;
    if (p?.id !== id) return;
    press.current = null;
    setHeld(false);
    // A press without a pull comes as a click, from the keyboard too.
    if (!p.pulled) return;
    if (cancelled) useEditorStore.getState().setActiveTool('select');
    else useCircuitDraft.setState({ pulling: false });
  };
  const way = spot.out[1] > 0 ? 'feed.pullDown' : spot.out[1] < 0 ? 'feed.pullUp' : 'feed.pullAside';
  return (
    <>
      <span ref={line} aria-hidden className="ole-spot-line" data-dim={dim} data-on={active || held ? '' : undefined} />
      <button
        ref={plus}
        type="button"
        className="ole-spot"
        data-dim={dim}
        data-on={active || held ? '' : undefined}
        aria-label={t('feed.add')}
        onClick={() => {
          // The click that ends a pull; and once open it is open.
          if (!pulled.current && !active) startAdding(spot.id);
          pulled.current = false;
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, pulled: false };
          pulled.current = false;
          setHeld(true);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || p.id !== e.pointerId || p.pulled || Math.hypot(e.clientX - p.x, e.clientY - p.y) < PULL_PX) return;
          p.pulled = pulled.current = true;
          startAdding(spot.id, true);
        }}
        onPointerUp={(e) => end(e.pointerId, false)}
        onPointerCancel={(e) => end(e.pointerId, true)}
      >
        <i aria-hidden />
        {!active && <span className="tip">{t(way)}</span>}
      </button>
    </>
  );
}
