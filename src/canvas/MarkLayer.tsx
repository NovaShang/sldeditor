/** The frames of `markChanges`. The names keep their size at every zoom. */

import { useEffect, useState } from 'react';
import { targetBox } from '../health/present';
import { elementLabelBoxes } from '../lib/element-labels';
import { useEditorStore } from '../store';
import { useMarks } from './marks';
import { getViewportApi } from './viewport-bus';

const AIR = 6;
/** The tag, px. */
const TAG_H = 21;
const textWidth = (s: string) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 12.5 : 7.3), 14);

export function MarkLayer() {
  const marks = useMarks();
  return marks.length ? <Marks /> : null;
}

function Marks() {
  const marks = useMarks();
  const internal = useEditorStore((s) => s.internal);
  const diagram = useEditorStore((s) => s.diagram);
  const [scale, setScale] = useState(() => getViewportApi()?.getViewport().scale ?? 1);
  useEffect(() => getViewportApi()?.subscribe(() => setScale(getViewportApi()?.getViewport().scale ?? 1)), []);
  const labels = elementLabelBoxes(internal, {
    labelMode: diagram.meta?.labelMode,
    labelFontSize: diagram.meta?.labelFontSize,
    sheets: diagram.sheets,
  });
  return (
    <g className="ole-mark-layer" pointerEvents="none">
      {marks.map(({ ids, tag }, i) => {
        const boxes = ids.flatMap((id) => {
          const b = targetBox(internal, id);
          const l = labels.get(id);
          const path = internal.wireRenders.get(id)?.path ?? [];
          return [
            ...(b ? [[b.minX, b.minY, b.maxX, b.maxY]] : []),
            ...(l ? [[l.x1, l.y1, l.x2, l.y2]] : []),
            ...path.map(([x, y]) => [x, y, x, y]),
          ];
        });
        if (!boxes.length) return null;
        const [x, y] = [0, 1].map((k) => Math.min(...boxes.map((b) => b[k])) - AIR);
        const [x2, y2] = [2, 3].map((k) => Math.max(...boxes.map((b) => b[k])) + AIR);
        const w = textWidth(tag);
        return (
          <g key={i}>
            <rect className="ole-mark" x={x} y={y} width={x2 - x} height={y2 - y} rx={4 / scale} />
            <g className="ole-mark-tag" transform={`translate(${(x + x2) / 2} ${y}) scale(${1 / scale})`}>
              <rect x={-w / 2} y={-TAG_H - 5} width={w} height={TAG_H} rx={5} />
              <text x={0} y={-12}>
                {tag}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
