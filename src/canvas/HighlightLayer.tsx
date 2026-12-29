/**
 * What a highlight (`useHighlight`) puts over the drawing: dashed links, and
 * labels that keep their size at every zoom. The lit things themselves are
 * marked by their own layers (`data-lit`).
 *
 * The labels are HTML over the canvas: they need the text layout, and in
 * Arabic the direction, that SVG text does not have. A pan moves their box
 * alone and a zoom places them again, both past React.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useCanvasStore } from '../store';
import { resolveLabelFontSize } from '../lib/element-labels';
import type { HighlightTag } from '../store/highlight';
import { curvedLink, linkPath } from './link-path';
import { boxOf, noteBox, surroundings, useShownHighlight, withLabels } from './lit';
import type { AnnBBox } from '../lib/annotation-geom';
import { placeNumbers, placeTags, placeTagsClear, SMALL_TAG } from './place-tags';
import type { ViewportApi } from './useViewport';

export function HighlightLinks() {
  const links = useShownHighlight()?.links;
  const internal = useCanvasStore((s) => s.internal);
  const diagram = useCanvasStore((s) => s.diagram);
  const paths = useMemo(() => {
    if (!links?.length) return [];
    const labelled = links.some((l) => l.curved) ? withLabels(internal, diagram) : null;
    return links.flatMap(({ from, to, curved }) => {
      const [a, b] = [boxOf(internal, from), boxOf(internal, to)];
      if (!a || !b) return [];
      const curve = curved && curvedLink(labelled!(from) ?? a, b, diagram.sheets);
      return [curve || `M${linkPath(a, b, diagram.sheets).map((p) => p.join(',')).join('L')}`];
    });
  }, [links, internal, diagram]);
  if (!paths.length) return null;
  return (
    <g className="ole-link-layer" pointerEvents="none">
      {paths.map((d, i) => (
        <path key={i} className="ole-link" d={d} />
      ))}
    </g>
  );
}

/** Kept between a label and the edge of the canvas. */
const EDGE_PX = 6;

/** From this height on, px, the printed names are read, and not covered. */
const LEGIBLE_PX = 6;

const NONE: readonly HighlightTag[] = [];

export function HighlightTags({ viewport }: { viewport: ViewportApi }) {
  const highlight = useShownHighlight();
  const tags = highlight?.tags ?? NONE;
  const internal = useCanvasStore((s) => s.internal);
  const diagram = useCanvasStore((s) => s.diagram);
  const readable = LEGIBLE_PX / resolveLabelFontSize(diagram.meta?.labelFontSize);
  const legible = highlight?.clearOfNames ? 0 : readable;
  const yielding = highlight?.yielding === true;
  /** Discs from a list of findings: none may look like the next circuit's. */
  const numbers = !yielding && tags.length > 0 && tags.every((t) => t.tone === 'unsure' || t.tone === 'wrong');
  const ref = useRef<HTMLDivElement>(null);
  const around = useMemo(() => (numbers ? surroundings(internal, diagram) : null), [numbers, internal, diagram]);
  /** What a yielding label keeps off: every other device, and its name. */
  const others = useMemo(() => {
    if (!yielding || !tags.length) return [];
    const labelled = withLabels(internal, diagram);
    const own = new Set(tags.map((t) => t.at));
    return [...internal.elements.keys()].flatMap((id) => (own.has(id) ? [] : (labelled(id) ?? [])));
  }, [yielding, tags, internal, diagram]);
  const shown = useMemo(() => {
    if (!tags.length) return [];
    const labelled = withLabels(internal, diagram);
    return tags.flatMap((tag) => {
      const far = boxOf(internal, tag.at) ?? noteBox(diagram, tag.at);
      return far ? [{ tag, far, near: labelled(tag.at) ?? far, long: internal.buses.has(tag.at) }] : [];
    });
  }, [tags, internal, diagram]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const els = [...el.children] as HTMLElement[];
    const sizes = els.map((c) => [c.offsetWidth, c.offsetHeight]);
    let placedAt = 0;
    const width = el.parentElement?.clientWidth ?? 0;
    /** Where the labels are, their device, and what they were last moved by. */
    const at: ({ x: number; y: number; w: number; h: number; small: boolean; minX: number; maxX: number; by: number; lead: [number, number] | null } | null)[] = [];
    /** A label is not cut off at the edge while its device is in view. */
    const keepIn = (tx: number) => {
      at.forEach((p, i) => {
        if (!p) return;
        const seen = width > 0 && tx + p.maxX > 0 && tx + p.minX < width;
        const [over, under] = [tx + p.x + p.w + EDGE_PX - width, EDGE_PX - tx - p.x];
        const by = !seen ? 0 : over > 0 ? -Math.min(over, Math.max(0, -under)) : Math.max(0, under);
        if (by === p.by) return;
        p.by = by;
        els[i].style.transform = `translate(${Math.round(p.x + by)}px, ${Math.round(p.y)}px)${p.small ? ` scale(${SMALL_TAG})` : ''}`;
        const { style } = els[i];
        els[i].toggleAttribute('data-lead', p.lead !== null);
        if (!p.lead) return;
        const [dx, dy] = [p.lead[0] - (p.x + by + p.w / 2), p.lead[1] - (p.y + p.h / 2)];
        style.setProperty('--lead', `${Math.max(0, Math.hypot(dx, dy) - p.h / 2)}px`);
        style.setProperty('--lead-from', `${p.h / 2}px`);
        style.setProperty('--lead-turn', `${Math.atan2(dy, dx)}rad`);
      });
    };
    const follow = () => {
      const { tx, ty, scale } = viewport.getViewport();
      el.style.transform = `translate(${tx}px, ${ty}px)`;
      if (scale === placedAt) return keepIn(tx);
      placedAt = scale;
      const px = (b: AnnBBox) => ({ minX: b.minX * scale, minY: b.minY * scale, maxX: b.maxX * scale, maxY: b.maxY * scale });
      const there = shown.flatMap((s, i) => (!s.tag.near || scale >= readable ? [i] : []));
      const spots = there.map((i) => {
        const { far, near, long } = shown[i];
        return { box: px(scale >= legible ? near : far), w: sizes[i][0], h: sizes[i][1], long };
      });
      const places: ({ at: [number, number]; small?: boolean; lead?: [number, number] | null } | null)[] = around
        ? placeNumbers(
            there.map((i, k) => {
              const { tag, near, far } = shown[i];
              return { ...spots[k], id: tag.at, box: px(internal.wireRenders.has(tag.at) ? near : far) };
            }),
            {
              things: around.things.map((o) => ({ ...o, box: px(o.box) })),
              wires: around.wires.map((o) => ({ ...o, box: px(o.box) })),
            },
          )
        : yielding
          ? placeTagsClear(spots, others.map(px))
          : placeTags(spots).map((at) => ({ at }));
      els.forEach(({ style }, i) => {
        const p = places[there.indexOf(i)];
        style.visibility = p ? '' : 'hidden';
        const { minX, maxX } = shown[i].far;
        at[i] = p ? { x: p.at[0], y: p.at[1], w: sizes[i][0], h: sizes[i][1], small: p.small === true, lead: p.lead ?? null, minX: minX * scale, maxX: maxX * scale, by: NaN } : null;
      });
      keepIn(tx);
    };
    follow();
    return viewport.subscribe(follow);
  }, [shown, others, around, internal, yielding, viewport, legible, readable]);
  // A press on a button among them is none on the drawing under it. The tools
  // listen past React, so this has to as well.
  const some = shown.length > 0;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    const types = ['pointerdown', 'dblclick', 'contextmenu'];
    for (const type of types) el.addEventListener(type, stop);
    return () => {
      for (const type of types) el.removeEventListener(type, stop);
    };
  }, [some]);
  if (!shown.length) return null;
  return (
    <div className="ole-lit-tags" ref={ref}>
      {shown.map(({ tag }, i) => {
        const text = (
          <>
            {tag.name && <b dir="auto">{tag.name}</b>}
            {tag.text && <bdi>{tag.text}</bdi>}
          </>
        );
        const tone = tag.tone ?? 'accent';
        return tag.onPress ? (
          <button
            key={i}
            type="button"
            className="ole-lit-tag"
            data-tone={tone}
            aria-label={tag.label}
            title={tag.label}
            onClick={tag.onPress}
          >
            {text}
          </button>
        ) : (
          <span key={i} className="ole-lit-tag" data-tone={tone}>
            {text}
          </span>
        );
      })}
    </div>
  );
}
