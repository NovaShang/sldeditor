/**
 * Renders user-created free annotations from `diagram.annotations` — text
 * notes, rect group-frames, lines and tables. All variants share the
 * conventions established by text notes:
 *
 *   - the wrapping group carries `data-annotation-id` for DOM hit-testing;
 *   - `data-selected` drives the CSS selection recolor;
 *   - moving is handled generically by SelectTool (drag → patch `at`).
 *
 * Hit semantics differ deliberately per shape:
 *   - text: a padded invisible rect over the block (small, harmless);
 *   - rect: **border only** — the interior stays click-transparent so a
 *     group frame never blocks selecting the devices inside it;
 *   - line: a fat invisible stroke band along the polyline;
 *   - table: the whole surface (tables are opaque objects, not overlays).
 *
 * While a resize/vertex handle drag is in flight, `annotationPreview`
 * overrides the model annotation with the same id so the shape tracks the
 * pointer without touching the undo history.
 */

import { useEffect } from 'react';
import { useCanvasStore, useEditorStore } from '../store';
import {
  annotationKind,
  type Annotation,
  type EllipseAnnotation,
  type EnclosureAnnotation,
  type LineAnnotation,
  type RectAnnotation,
  type TableAnnotation,
  type TextAnnotation,
} from '../model';
import {
  ANNOTATION_FONT_SIZE,
  ellipseGeom,
  enclosureNamePlacement,
  lineAbsPoints,
  lineArrowHeads,
  RECT_LABEL_PAD,
  strokeDash,
  strokeW,
  TABLE_CELL_PAD_X,
  tableColEdges,
  tableRowEdges,
  tableSize,
} from '../lib/annotation-geom';
import { inkClass } from '../lib/colors';
import { placeEditCaret } from './text-caret';
import { editableText, isImeKey, markTypingEnded, useTextEdit } from './text-edit';
import { DRAW_TOOLS_STAY } from './tools/after-drawing';

const DEFAULT_FONT_SIZE = ANNOTATION_FONT_SIZE;
const LINE_HEIGHT = 1.25;

export function FreeAnnotationLayer() {
  const annotations = useCanvasStore((s) => s.diagram.annotations);
  const selected = useCanvasStore((s) => s.selectedAnnotations);
  const editing = useCanvasStore((s) => s.editingAnnotation);
  const editingCell = useCanvasStore((s) => s.editingCell);
  const preview = useCanvasStore((s) => s.annotationPreview);

  if (!annotations || annotations.length === 0) return null;

  const selectedSet = new Set(selected);

  return (
    <g className="ole-free-annotation-layer">
      {annotations.map((a) => {
        const eff: Annotation = preview?.id === a.id ? preview : a;
        const isSelected = selectedSet.has(a.id);
        switch (annotationKind(eff)) {
          case 'rect':
            return (
              <RectView
                key={a.id}
                ann={eff as RectAnnotation}
                isSelected={isSelected}
              />
            );
          case 'ellipse':
            return (
              <EllipseView
                key={a.id}
                ann={eff as EllipseAnnotation}
                isSelected={isSelected}
              />
            );
          case 'enclosure':
            return (
              <EnclosureView
                key={a.id}
                ann={eff as EnclosureAnnotation}
                isSelected={isSelected}
              />
            );
          case 'line':
            return (
              <LineView
                key={a.id}
                ann={eff as LineAnnotation}
                isSelected={isSelected}
              />
            );
          case 'table':
            return (
              <TableView
                key={a.id}
                ann={eff as TableAnnotation}
                isSelected={isSelected}
                editingCell={editing === a.id ? editingCell : null}
              />
            );
          default:
            return editing === a.id ? (
              <EditingAnnotation key={a.id} ann={eff as TextAnnotation} />
            ) : (
              <IdleAnnotation
                key={a.id}
                ann={eff as TextAnnotation}
                isSelected={isSelected}
              />
            );
        }
      })}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Rect — plain box / labeled group frame.
// ---------------------------------------------------------------------------

function RectView({
  ann,
  isSelected,
}: {
  ann: RectAnnotation;
  isSelected: boolean;
}) {
  const [x, y] = ann.at;
  const [w, h] = ann.size;
  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-ann ole-ann-rect', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      {ann.fill === 'tint' && (
        <rect className="ole-ann-fill" x={x} y={y} width={w} height={h} />
      )}
      {/* Fat transparent border band — the grab/select target. Interior is
          intentionally not hit so content inside a group frame stays
          clickable. */}
      <rect className="ole-ann-shape-hit" x={x} y={y} width={w} height={h} />
      <rect
        className="ole-ann-rect-border"
        x={x}
        y={y}
        width={w}
        height={h}
        strokeDasharray={strokeDash(ann.stroke ?? 'dashed')}
        strokeWidth={strokeW(ann.strokeWidth)}
      />
      <BoxLabel ann={ann} />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Ellipse — same bounding box as a rect, so the same grips and label rules.
// ---------------------------------------------------------------------------

function EllipseView({
  ann,
  isSelected,
}: {
  ann: EllipseAnnotation;
  isSelected: boolean;
}) {
  const { cx: ecx, cy, rx, ry } = ellipseGeom(ann);
  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-ann ole-ann-ellipse', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      {ann.fill === 'tint' && (
        <ellipse className="ole-ann-fill" cx={ecx} cy={cy} rx={rx} ry={ry} />
      )}
      {/* Border-band hit only, matching the rect: an ellipse drawn around a
          group of devices must not swallow clicks on what it encircles. */}
      <ellipse
        className="ole-ann-shape-hit"
        cx={ecx}
        cy={cy}
        rx={rx}
        ry={ry}
      />
      <ellipse
        className="ole-ann-rect-border"
        cx={ecx}
        cy={cy}
        rx={rx}
        ry={ry}
        strokeDasharray={strokeDash(ann.stroke)}
        strokeWidth={strokeW(ann.strokeWidth)}
      />
      <BoxLabel ann={ann} />
    </g>
  );
}

// ---------------------------------------------------------------------------
// Enclosure — a tagged frame. Same border-only hit as a rect, so the devices
// inside stay clickable; the name tag is also a grab target, because on a
// dense drawing it is often the easiest part of the frame to hit.
// ---------------------------------------------------------------------------

function EnclosureView({
  ann,
  isSelected,
}: {
  ann: EnclosureAnnotation;
  isSelected: boolean;
}) {
  const [x, y] = ann.at;
  const [w, h] = ann.size;
  const name = enclosureNamePlacement(ann);
  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-ann ole-ann-rect ole-ann-enclosure', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      {ann.fill === 'tint' && (
        <rect className="ole-ann-fill" x={x} y={y} width={w} height={h} />
      )}
      <rect className="ole-ann-shape-hit" x={x} y={y} width={w} height={h} />
      <rect
        className="ole-ann-rect-border"
        x={x}
        y={y}
        width={w}
        height={h}
        strokeDasharray={strokeDash(ann.stroke ?? 'dashed')}
        strokeWidth={strokeW(ann.strokeWidth)}
      />
      {name && (
        <text
          className="ole-ann-label ole-ann-enclosure-name"
          x={name.x}
          y={name.y}
          fontSize={name.fontSize}
        >
          {name.text}
        </text>
      )}
    </g>
  );
}

/** Caption inside the top-left of a box shape's bounding box. */
function BoxLabel({ ann }: { ann: RectAnnotation | EllipseAnnotation }) {
  if (!ann.label) return null;
  return (
    <text
      className="ole-ann-label"
      x={ann.at[0] + RECT_LABEL_PAD}
      y={ann.at[1] + RECT_LABEL_PAD + DEFAULT_FONT_SIZE * 0.85}
      fontSize={DEFAULT_FONT_SIZE}
    >
      {ann.label}
    </text>
  );
}

/** Join class names, dropping the undefined an absent ink colour produces. */
function cx(...parts: (string | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Line — divider / leader with optional arrowheads.
// ---------------------------------------------------------------------------

function LineView({
  ann,
  isSelected,
}: {
  ann: LineAnnotation;
  isSelected: boolean;
}) {
  const pts = lineAbsPoints(ann);
  const ptsAttr = pts.map((p) => `${p[0]},${p[1]}`).join(' ');
  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-ann ole-ann-line-group', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      <polyline className="ole-ann-shape-hit" points={ptsAttr} />
      <polyline
        className="ole-ann-line"
        points={ptsAttr}
        strokeDasharray={strokeDash(ann.stroke)}
        strokeWidth={strokeW(ann.strokeWidth)}
      />
      {lineArrowHeads(pts, ann.arrow).map((tri, i) => (
        <polygon
          key={i}
          className="ole-ann-arrow"
          points={tri.map((p) => `${p[0]},${p[1]}`).join(' ')}
        />
      ))}
    </g>
  );
}

// ---------------------------------------------------------------------------
// Table — opaque grid with per-cell text and inline cell editing.
// ---------------------------------------------------------------------------

function TableView({
  ann,
  isSelected,
  editingCell,
}: {
  ann: TableAnnotation;
  isSelected: boolean;
  editingCell: [number, number] | null;
}) {
  const [x, y] = ann.at;
  const [w, h] = tableSize(ann);
  const colE = tableColEdges(ann);
  const rowE = tableRowEdges(ann);
  const fs = ann.fontSize ?? DEFAULT_FONT_SIZE;

  // Internal grid lines as one path (cheap even for large tables).
  let grid = '';
  for (let c = 1; c < ann.colWidths.length; c++) {
    grid += `M${x + colE[c]} ${y}V${y + h}`;
  }
  for (let r = 1; r < ann.rowHeights.length; r++) {
    grid += `M${x} ${y + rowE[r]}H${x + w}`;
  }

  const texts: React.ReactNode[] = [];
  const clips: React.ReactNode[] = [];
  for (let r = 0; r < ann.rowHeights.length; r++) {
    for (let c = 0; c < ann.colWidths.length; c++) {
      const value = ann.cells[r]?.[c] ?? '';
      if (value === '') continue;
      const cw = ann.colWidths[c];
      const tx = x + colE[c] + TABLE_CELL_PAD_X;
      const ty = y + rowE[r] + ann.rowHeights[r] / 2 + fs * 0.35;
      // Clip only when the text likely overflows its cell — keeps the DOM
      // lean for the common short-label case.
      const needsClip = value.length * fs * 0.55 > cw - 2 * TABLE_CELL_PAD_X;
      const clipId = `ole-ann-clip-${ann.id}-${r}-${c}`;
      if (needsClip) {
        clips.push(
          <clipPath key={clipId} id={clipId}>
            <rect
              x={x + colE[c]}
              y={y + rowE[r]}
              width={cw}
              height={ann.rowHeights[r]}
            />
          </clipPath>,
        );
      }
      texts.push(
        <text
          key={`${r}-${c}`}
          className="ole-ann-table-text"
          x={tx}
          y={ty}
          fontSize={fs}
          clipPath={needsClip ? `url(#${clipId})` : undefined}
        >
          {value}
        </text>,
      );
    }
  }

  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-ann ole-ann-table', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      {clips.length > 0 && <defs>{clips}</defs>}
      <rect className="ole-ann-table-bg" x={x} y={y} width={w} height={h} />
      {grid && <path className="ole-ann-table-grid" d={grid} />}
      <rect className="ole-ann-table-border" x={x} y={y} width={w} height={h} />
      {texts}
      {editingCell && (
        // Keyed: every cell is an edit of its own, saved when it goes away.
        <CellEditor key={editingCell.join('-')} ann={ann} cell={editingCell} />
      )}
    </g>
  );
}

/**
 * Inline editor for one table cell. Spreadsheet-style keyboard flow:
 * Enter saves + moves down, Tab / Shift+Tab move across (wrapping rows); Esc
 * and a press elsewhere save + close (see `text-edit.ts`). Each change is one
 * undo entry (no-ops don't dispatch).
 */
function CellEditor({
  ann,
  cell,
}: {
  ann: TableAnnotation;
  cell: [number, number];
}) {
  const [row, col] = cell;
  const colE = tableColEdges(ann);
  const rowE = tableRowEdges(ann);
  const fs = ann.fontSize ?? DEFAULT_FONT_SIZE;
  const value = ann.cells[row]?.[col] ?? '';

  const edit = useTextEdit({
    target: () => annotationById(ann.id),
    save(next) {
      const cur = annotationById(ann.id);
      if (!cur || annotationKind(cur) !== 'table') return;
      const cells = (cur as TableAnnotation).cells.map((r) => [...r]);
      while (cells.length <= row) cells.push([]);
      if (next === (cells[row][col] ?? '')) return;
      cells[row][col] = next;
      useEditorStore.getState().updateAnnotation(ann.id, { cells });
    },
    close() {
      // Only this cell's session: moving on to the next cell unmounts this
      // editor, and its late blur must not close that one.
      const s = useEditorStore.getState();
      const at = s.editingCell;
      if (s.editingAnnotation === ann.id && at && at[0] === row && at[1] === col) {
        s.setEditingAnnotation(null);
      }
    },
  });
  const { node } = edit;

  useEffect(() => {
    const el = node.current as HTMLInputElement | null;
    el?.focus();
    el?.select();
  }, [node]);

  function moveTo(r: number, c: number): void {
    const rows = ann.rowHeights.length;
    const cols = ann.colWidths.length;
    if (c >= cols) {
      c = 0;
      r += 1;
    } else if (c < 0) {
      c = cols - 1;
      r -= 1;
    }
    if (r < 0 || r >= rows) {
      markTypingEnded();
      edit.finish();
      return;
    }
    // The cell being left saves itself as it unmounts.
    useEditorStore.getState().setEditingCell([r, c]);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    // Keep keystrokes away from global hotkeys (Delete, tool switches…).
    e.stopPropagation();
    if (isImeKey(e.nativeEvent)) return;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      edit.finish();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      moveTo(row + 1, col);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      moveTo(row, e.shiftKey ? col - 1 : col + 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      edit.onEscape();
    }
  }

  return (
    <foreignObject
      x={ann.at[0] + colE[col]}
      y={ann.at[1] + rowE[row]}
      width={ann.colWidths[col]}
      height={ann.rowHeights[row]}
      className="ole-ann-cell-edit-fo"
    >
      <input
        ref={node as React.RefObject<HTMLInputElement | null>}
        defaultValue={value}
        onInput={(e) => edit.typed(e.currentTarget.value)}
        onBlur={edit.finish}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          height: '100%',
          boxSizing: 'border-box',
          border: '1px solid var(--selection)',
          outline: 'none',
          background: 'var(--canvas-bg)',
          color: 'var(--foreground)',
          font: `${fs}px ui-sans-serif, system-ui, sans-serif`,
          padding: `0 ${TABLE_CELL_PAD_X}px`,
        }}
      />
    </foreignObject>
  );
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

function IdleAnnotation({
  ann,
  isSelected,
}: {
  ann: TextAnnotation;
  isSelected: boolean;
}) {
  const fs = ann.fontSize ?? DEFAULT_FONT_SIZE;
  const lines = ann.text === '' ? [''] : ann.text.split('\n');
  // Reasonable bbox estimate purely for the selection halo. Width is heuristic
  // (avg ~0.55 em per char); the actual click hit is on the text glyphs.
  const widthGuess = Math.max(
    20,
    ...lines.map((l) => l.length * fs * 0.55),
  );
  const heightGuess = lines.length * fs * LINE_HEIGHT;
  return (
    <g
      data-annotation-id={ann.id}
      className={cx('ole-free-annotation', inkClass(ann.color))}
      data-selected={isSelected ? 'true' : undefined}
    >
      {/* Invisible hit-rect for easier dragging on whitespace within the text block. */}
      <rect
        x={ann.at[0] - 1}
        y={ann.at[1] - 1}
        width={widthGuess + 2}
        height={heightGuess + 2}
        fill="transparent"
        className="ole-free-annotation-hit"
      />
      {isSelected && (
        <rect
          x={ann.at[0] - 1}
          y={ann.at[1] - 1}
          width={widthGuess + 2}
          height={heightGuess + 2}
          className="ole-free-annotation-halo"
        />
      )}
      {lines.map((line, i) => (
        <text
          key={i}
          x={ann.at[0]}
          y={ann.at[1] + fs * 0.85 + i * fs * LINE_HEIGHT}
          fontSize={fs}
          className="ole-free-annotation-text"
        >
          {line}
        </text>
      ))}
    </g>
  );
}

/** The annotation as the document has it now. */
function annotationById(id: string): Annotation | undefined {
  return useEditorStore.getState().diagram.annotations?.find((a) => a.id === id);
}

/** Text is typed one note after another; a deliberate ending ends the tool too. */
function leaveTextTool(): void {
  const s = useEditorStore.getState();
  if (s.activeTool === 'text') s.setActiveTool('select');
}

/**
 * Inline editor of a text note. Enter is a new line, Ctrl/Cmd+Enter finishes;
 * Esc and a press elsewhere finish too (see `text-edit.ts`). A note left empty
 * is removed.
 */
function EditingAnnotation({ ann }: { ann: TextAnnotation }) {
  const fs = ann.fontSize ?? DEFAULT_FONT_SIZE;
  const edit = useTextEdit({
    target: () => annotationById(ann.id),
    save(raw) {
      const text = raw.trimEnd();
      const cur = annotationById(ann.id);
      if (!cur || annotationKind(cur) !== 'text' || text.trim() === '') return;
      if (text !== (cur as TextAnnotation).text) {
        useEditorStore.getState().updateAnnotation(ann.id, { text });
      }
    },
    close() {
      const s = useEditorStore.getState();
      if (s.editingAnnotation !== ann.id) return;
      // `save` has stored any real text by now; what is on screen is empty
      // only when the user cleared the note or never wrote one.
      const cur = annotationById(ann.id) as TextAnnotation | undefined;
      const shown = node.current ? editableText(node.current) : (cur?.text ?? '');
      const emptied = !edit.cancelled() && shown.trim() === '';
      if (cur && (cur.text === '' || emptied)) s.deleteAnnotation(ann.id);
      s.setEditingAnnotation(null);
      if (annotationById(ann.id)) s.setSelectedAnnotation(ann.id);
      if (!DRAW_TOOLS_STAY) leaveTextTool();
    },
  });
  const { node } = edit;

  useEffect(() => {
    // Caret under the click that opened the editor, else at the end — never
    // select-all, which made the first keystroke wipe the whole note.
    if (node.current) placeEditCaret(node.current, ann.id);
  }, [ann.id, node]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    // Keep every key — Delete, Backspace, tool letters… — away from the
    // canvas hotkeys behind the editor.
    e.stopPropagation();
    if (isImeKey(e.nativeEvent)) return;
    const done = e.key === 'Enter' && (e.ctrlKey || e.metaKey);
    if (!done && e.key !== 'Escape') return;
    e.preventDefault();
    if (done) edit.finish();
    else edit.onEscape();
    leaveTextTool();
  }

  // foreignObject must be sized in canvas units; pick a generous box so the
  // editor can grow without clipping.
  const W = 320;
  const H = 200;
  return (
    <foreignObject
      x={ann.at[0]}
      y={ann.at[1]}
      width={W}
      height={H}
      data-annotation-id={ann.id}
      className="ole-free-annotation-edit-fo"
      // The box is only room to grow into; what is beside the text is canvas.
      style={{ pointerEvents: 'none', overflow: 'visible' }}
    >
      <div
        ref={node as React.RefObject<HTMLDivElement | null>}
        contentEditable
        suppressContentEditableWarning
        onInput={(e) => edit.typed(editableText(e.currentTarget))}
        onBlur={edit.finish}
        onKeyDown={onKeyDown}
        // useTools already ignores presses in here (they place the caret);
        // stopping them also keeps React-level canvas handlers out.
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          pointerEvents: 'auto',
          width: 'fit-content',
          fontSize: `${fs}px`,
          lineHeight: LINE_HEIGHT,
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
          color: 'var(--foreground)',
          background: 'var(--canvas-bg)',
          outline: '1px dashed var(--selection)',
          padding: '0 2px',
          minWidth: `${fs}px`,
          minHeight: `${fs * LINE_HEIGHT}px`,
          // One line stays one line, as it is drawn.
          whiteSpace: 'pre',
          cursor: 'text',
        }}
      >
        {ann.text}
      </div>
    </foreignObject>
  );
}
