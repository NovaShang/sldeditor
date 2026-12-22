import { useEffect, useState } from 'react';
import { useEditorStore } from '../store';
import { nameLines } from '../lib/element-labels';
import { placeEditCaret } from './text-caret';
import { editableText, isImeKey, markTypingEnded, useTextEdit } from './text-edit';

const EDITOR_W = 200;
const EDITOR_FS = 9;

/**
 * In-place editor for the `name` of an element or a bus, at the same anchor as
 * the structural label so the inline edit happens where the user expects
 * to see the name. Empty content clears the override (label falls back to
 * the element's ID); non-empty content sets `Element.name`.
 *
 * The editor is a touch larger than the label it stands in for (easier to hit
 * and read while typing) but never smaller — so a document with enlarged
 * labels edits at the size it renders at.
 *
 * Enter commits, Shift+Enter inserts a line break — the same keys as the
 * panel's Name field. A device tag is routinely stacked ("QF1" over
 * "630A/25kA"), but Enter-as-newline turned the "done" key most people press
 * into a stray empty line, and the edit then sat open until the next click.
 * ⌘/Ctrl+Enter, Esc and a press anywhere else also commit (see `text-edit.ts`).
 */
export function NameEditor({
  elementId,
  currentName,
  world,
  anchor,
  fontSize,
}: {
  elementId: string;
  currentName: string;
  world: [number, number];
  anchor: 'start' | 'middle' | 'end';
  fontSize: number;
}) {
  const fs = Math.max(EDITOR_FS, fontSize);
  // The foreignObject clips its content, so it has to grow with the text.
  // Tracked from the live content rather than sized once, or the second line
  // a user types would be typed into an invisible box.
  const [lineCount, setLineCount] = useState(() =>
    Math.max(1, currentName.split('\n').length),
  );
  const find = () => {
    const { elements, buses } = useEditorStore.getState().diagram;
    return elements.find((x) => x.id === elementId) ?? buses?.find((x) => x.id === elementId);
  };
  const edit = useTextEdit({
    target: find,
    save(raw) {
      const cur = find();
      if (!cur) return;
      const store = useEditorStore.getState();
      const isBus = !('kind' in cur);
      // Normalise through the same helper the label renderer uses, so what is
      // stored is exactly what will be drawn: per-line trim, blank lines
      // dropped (a stray trailing Enter is an accident, not a gap). A busbar's
      // name is a single line.
      const text = nameLines(raw, '').join(isBus ? ' ' : '\n');
      // Empty text clears the override; the structural label falls back to ID.
      const next = text === '' || text === elementId ? undefined : text;
      if (next === cur.name) return;
      if (isBus) store.renameBus(elementId, next);
      else store.updateElement(elementId, { name: next });
    },
    close() {
      // Only close our own session: by the time a late blur arrives another
      // element may already be in edit.
      const store = useEditorStore.getState();
      if (store.editingElement === elementId) store.setEditingElement(null);
    },
  });
  const { node } = edit;

  useEffect(() => {
    // Caret under the double-click when it landed on the label, else at the
    // end; select-all made the first keystroke replace the whole name.
    if (node.current) placeEditCaret(node.current, elementId);
  }, [elementId, node]);

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    // Keep every key — Enter, Backspace, M, R… — away from the canvas
    // hotkeys behind the editor.
    e.stopPropagation();
    if (isImeKey(e.nativeEvent)) return;
    // Shift+Enter falls through to the contentEditable: a line break.
    const done = e.key === 'Enter' && !e.shiftKey;
    if (!done && e.key !== 'Escape') return;
    e.preventDefault();
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) markTypingEnded();
    if (done) edit.finish();
    else edit.onEscape();
  }

  // Position the foreignObject so the contentEditable's left edge matches
  // the requested SVG text-anchor — text-anchor is glyph-relative, but our
  // editor is a div without that semantic, so we translate by hand.
  let x = world[0];
  if (anchor === 'middle') x -= EDITOR_W / 2;
  else if (anchor === 'end') x -= EDITOR_W;

  return (
    <foreignObject
      x={x}
      y={world[1] - fs}
      width={EDITOR_W}
      height={fs * 1.3 * lineCount + fs}
      className="ole-element-name-editor"
    >
      <div
        ref={node as React.RefObject<HTMLDivElement | null>}
        contentEditable
        suppressContentEditableWarning
        onBlur={edit.finish}
        onKeyDown={onKeyDown}
        onInput={(e) => {
          const text = editableText(e.currentTarget);
          edit.typed(text);
          setLineCount(Math.max(1, text.split('\n').length));
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          // The label layer is click-through; the box being typed in is not,
          // or a click to move the caret lands on the canvas behind it.
          pointerEvents: 'auto',
          fontSize: `${fs}px`,
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
          color: 'var(--foreground)',
          background: 'var(--canvas-bg)',
          outline: '1px dashed var(--selection)',
          padding: '0 2px',
          display: 'inline-block',
          minWidth: '20px',
          lineHeight: 1.1,
          textAlign:
            anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left',
          whiteSpace: 'pre-wrap',
          cursor: 'text',
        }}
      >
        {currentName}
      </div>
    </foreignObject>
  );
}
