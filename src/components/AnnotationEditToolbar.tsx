/**
 * Floating Done / Cancel controls shown while an annotation is being edited
 * inline (a text note or a table cell). Gives a discoverable, mouse-driven
 * way to finish editing beyond the Enter / Esc keys — the same
 * follow-the-work pattern as ContextualToolbar (rAF + DOM transform, no React
 * state in the hot loop).
 *
 * Both buttons `preventDefault` on mousedown so pressing them does not blur
 * the inline editor first — its `onBlur` saves, and ✕ is the one way to
 * discard what was typed.
 */

import { useEffect, useRef } from 'react';
import { Check, X } from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { useT } from '../i18n';
import { cancelTextEdit, finishTextEdit } from '../canvas/text-edit';
import { useEditorStore } from '../store';

const GAP_PX = 8;
const TOP_FLIP_THRESHOLD_PX = 56;

const CELL_FO = '.ole-ann-cell-edit-fo';
const TEXT_FO = '.ole-free-annotation-edit-fo';

function activeEditorEl(): HTMLElement | null {
  return (
    (document.querySelector(`${CELL_FO} input`) as HTMLElement | null) ??
    (document.querySelector(`${TEXT_FO} [contenteditable]`) as HTMLElement | null)
  );
}

export function AnnotationEditToolbar() {
  const t = useT();
  const editing = useEditorStore((s) => s.editingAnnotation);
  const editingCell = useEditorStore((s) => s.editingCell);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!editing) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';

    let raf = 0;
    let last = '';
    const tick = () => {
      // Prefer the inner editor (input / contenteditable) — it hugs the actual
      // text, whereas the text foreignObject is an oversized 320px growth box,
      // which would push the buttons far to the right of short notes.
      const host =
        activeEditorEl() ??
        document.querySelector(CELL_FO) ??
        document.querySelector(TEXT_FO) ??
        document.querySelector(`[data-annotation-id="${CSS.escape(editing)}"]`);
      if (host) {
        const r = host.getBoundingClientRect();
        // Anchor to the editor's top-left (where the text/cell actually
        // begins) so the buttons hug short content instead of trailing off
        // the right of the oversized text growth box.
        let ty = r.top - GAP_PX;
        let translateY = '-100%';
        if (ty < TOP_FLIP_THRESHOLD_PX) {
          ty = r.bottom + GAP_PX;
          translateY = '0%';
        }
        const transform = `translate3d(${r.left}px, ${ty}px, 0) translate(0, ${translateY})`;
        if (transform !== last) {
          el.style.transform = transform;
          last = transform;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [editing, editingCell]);

  return (
    <div
      ref={ref}
      role="toolbar"
      data-text-edit-toolbar=""
      aria-label={t('ctx.ariaEdit')}
      className="ole-glass pointer-events-auto fixed left-0 top-0 z-40 hidden items-center gap-0.5 rounded-2xl border border-border p-1 shadow-md"
    >
      <Tooltip content={<span className="font-medium">{t('ctx.done')} · Esc</span>}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-emerald-600 hover:text-emerald-600 dark:text-emerald-400 dark:hover:text-emerald-400"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => finishTextEdit()}
          aria-label={t('ctx.done')}
        >
          <Check />
        </Button>
      </Tooltip>
      <Tooltip content={<span className="font-medium">{t('ctx.cancel')}</span>}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground"
          onMouseDown={(e) => e.preventDefault()}
          onClick={cancelTextEdit}
          aria-label={t('ctx.cancel')}
        >
          <X />
        </Button>
      </Tooltip>
    </div>
  );
}
