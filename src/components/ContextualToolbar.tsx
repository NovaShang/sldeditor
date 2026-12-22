/**
 * Canva-style contextual floating toolbar that follows the selected element
 * (or selection bbox) — and the selected wire/node, since v0.4. Renders the
 * relevant primary actions (rotate / mirror / delete for elements, delete
 * for nodes) right next to the work, so the eye doesn't need to travel.
 *
 * Position is updated each frame via rAF + DOM transform — no React state in
 * the hot loop. The toolbar reads from the canvas DOM each frame which means
 * it tracks pan, zoom, and element/wire moves "for free".
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { FlipHorizontal, ListPlus, RotateCw, Spline, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { useCoarsePointer } from '../hooks/use-media-query';
import { useT } from '../i18n';
import { isDragging, subscribeDragging } from '../canvas/gesture';
import { useEditorStore } from '../store';
import { COLOR_ORDER, inkClass } from '../lib/colors';
import type { DiagramColor } from '../model';
import type { LocaleKey } from '../i18n/messages';
import { isTypingKeyEvent } from '../lib/text-entry';
import { useContextMenu } from './ContextMenu';
import { addContactItems, addContactSource } from './contact-actions';
import { placeContextualToolbar, type ScreenBox } from './contextual-toolbar-place';
import { getInspectorSheetTop } from './inspector-sheet';
import { measureSelection } from './selection-box';

/** Swatch labels, spelled out rather than built by template so the keys stay
 *  greppable and type-checked against the message table. */
const COLOR_LABEL: Record<DiagramColor, LocaleKey> = {
  default: 'ctx.colorDefault',
  red: 'ctx.colorRed',
  amber: 'ctx.colorAmber',
  green: 'ctx.colorGreen',
  blue: 'ctx.colorBlue',
  gray: 'ctx.colorGray',
  violet: 'ctx.colorViolet',
  pink: 'ctx.colorPink',
  brown: 'ctx.colorBrown',
  'green-yellow': 'ctx.colorGreenYellow',
};


/** `box` measured from the free span's left edge. A device lying under the panel
 *  counts as being at the span's edge, so its toolbar stays reachable. */
function underPanel(box: ScreenBox, span: { left: number; right: number }): ScreenBox {
  const within = (x: number) =>
    x < 0 || x > window.innerWidth ? x : Math.min(Math.max(x, span.left), span.right);
  return { ...box, left: within(box.left) - span.left, right: within(box.right) - span.left };
}

/** The horizontal span a docked property panel leaves free, client px. */
function besidePanel(): { left: number; right: number } {
  const r = document.querySelector('.ole-right-panel:not(.ole-inspector-sheet)')?.getBoundingClientRect();
  if (!r) return { left: 0, right: window.innerWidth };
  return r.left > window.innerWidth / 2
    ? { left: 0, right: r.left }
    : { left: r.right, right: window.innerWidth };
}

export function ContextualToolbar() {
  const t = useT();
  const selection = useEditorStore((s) => s.selection);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const activeTool = useEditorStore((s) => s.activeTool);
  const rotate = useEditorStore((s) => s.rotateSelection);
  const mirror = useEditorStore((s) => s.mirrorSelection);
  const del = useEditorStore((s) => s.deleteSelection);
  const setColor = useEditorStore((s) => s.setSelectionColor);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const delNode = useEditorStore((s) => s.deleteSelectedNode);
  const delWire = useEditorStore((s) => s.deleteSelectedWire);
  const resetWirePath = useEditorStore((s) => s.resetWirePath);
  const wireRenders = useEditorStore((s) => s.internal.wireRenders);
  const wireIsManual =
    selectedWire != null && wireRenders.get(selectedWire)?.userEdited === true;

  const ref = useRef<HTMLDivElement>(null);
  const contactRef = useRef<HTMLButtonElement>(null);
  const contextMenu = useContextMenu();
  const coarse = useCoarsePointer();
  // Re-evaluated on every document change: renaming a coil makes it (or
  // stops it being) a device contacts can be added to.
  const elements = useEditorStore((s) => s.diagram.elements);
  const soleId = selection.length === 1 ? selection[0] : undefined;
  const contactSource = useMemo(
    () => (soleId ? addContactSource(soleId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [soleId, elements],
  );
  const openContacts = useCallback(() => {
    const btn = contactRef.current;
    if (!btn || !soleId) return;
    const items = addContactItems(t, soleId);
    if (items.length === 0) return;
    const r = btn.getBoundingClientRect();
    contextMenu.open(r.left, r.bottom + 4, items);
  }, [contextMenu, soleId, t]);

  // C — "add contact" for the selected coil / contactor / timer.
  useEffect(() => {
    if (!contactSource) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'c' && e.key !== 'C') return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingKeyEvent(e)) return;
      const st = useEditorStore.getState();
      if (st.readOnly || st.editingElement || st.editingAnnotation) return;
      if (st.activeTool !== 'select' && st.activeTool !== 'pan') return;
      e.preventDefault();
      openContacts();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contactSource, openContacts]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const isElementMode = selection.length > 0;
    const isWireMode = !isElementMode && selectedWire != null;
    const isNodeMode = !isElementMode && !isWireMode && selectedNode != null;
    const visible =
      (isElementMode || isWireMode || isNodeMode) &&
      (activeTool === 'select' || activeTool === 'pan');
    if (!visible) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';

    let raf = 0;
    let lastTransform = '';
    // The finger-sized bar is too tall for the default flip line: count its
    // height, and the top bar it must not slide under.
    const topClear = coarse ? 64 + el.offsetHeight : undefined;
    const tick = () => {
      const box = measureSelection({
        elements: isElementMode ? selection : [],
        wire: isWireMode ? selectedWire : null,
        node: isNodeMode ? selectedNode : null,
      });
      if (box) {
        // An open inspector sheet (phones) owns the bottom of the screen:
        // keep the toolbar in the band above it, never underneath.
        const sheetTop = getInspectorSheetTop();
        // Finger-sized buttons over the panel's fields: stay beside it.
        const span = coarse ? besidePanel() : { left: 0, right: window.innerWidth };
        const { x, y } = placeContextualToolbar(
          underPanel(box, span),
          el.offsetWidth,
          el.offsetHeight,
          span.right - span.left,
          sheetTop != null ? Math.min(window.innerHeight, sheetTop) : window.innerHeight,
          topClear,
        );
        const transform = `translate3d(${Math.round(x + span.left)}px, ${Math.round(y)}px, 0)`;
        if (transform !== lastTransform) {
          el.style.transform = transform;
          lastTransform = transform;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [selection, selectedNode, selectedWire, activeTool, coarse]);

  // Out of the way during any drag: it sits right above the selection, on the
  // spot a wire pulled upwards wants to land. Set on the node, not through
  // React, so it is gone before the very event that starts the drag is acted
  // on.
  useEffect(() => {
    const sync = (dragging: boolean) => {
      if (ref.current) ref.current.style.visibility = dragging ? 'hidden' : '';
    };
    sync(isDragging());
    return subscribeDragging(sync);
  }, []);

  const isWireMode = selection.length === 0 && selectedWire != null;
  const isNodeMode = selection.length === 0 && !isWireMode && selectedNode != null;
  const hideTransform = isNodeMode || isWireMode;
  // Junctions carry no `color`, so a node selection has nothing to paint;
  // everything else (elements, buses, the selected wire, annotations) does.
  // On touch the swatches leave the toolbar when the property panel has the
  // same row: fewer, larger buttons, and less of the drawing covered. The
  // panel has none for a multi-selection.
  const colorInPanel = coarse && selection.length + selectedAnnotations.length <= 1;
  const canColor =
    !isNodeMode &&
    !colorInPanel &&
    (selection.length > 0 || selectedWire != null || selectedAnnotations.length > 0);

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={
        isWireMode
          ? t('ctx.ariaWire')
          : isNodeMode
            ? t('ctx.ariaNode')
            : t('ctx.ariaElement')
      }
      className="ole-glass pointer-events-auto fixed left-0 top-0 z-30 hidden items-center gap-0.5 rounded-2xl border border-border p-1 shadow-md"
    >
      {isWireMode && wireIsManual && selectedWire && (
        <>
          <Tooltip
            content={
              <div className="space-y-0.5">
                <div>
                  <span className="font-medium">{t('ctx.resetWirePath')}</span>
                </div>
                <div className="text-muted-foreground">
                  {t('ctx.resetWirePathHint')}
                </div>
              </div>
            }
          >
            <Button
              variant="ghost"
              size="icon"
              className="size-7 pointer-coarse:size-11"
              onClick={() => resetWirePath(selectedWire)}
              aria-label={t('ctx.resetWirePath')}
            >
              <Spline />
            </Button>
          </Tooltip>
          <div aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        </>
      )}
      {!hideTransform && contactSource && (
        <>
          <Tooltip
            content={
              <div className="space-y-0.5">
                <div>
                  <span className="font-medium">{t('contacts.add')}</span>
                  <span className="ms-1.5 text-muted-foreground pointer-coarse:hidden">C</span>
                </div>
                <div className="text-muted-foreground">
                  {t('contacts.addHint', { tag: contactSource.tag })}
                </div>
              </div>
            }
          >
            <Button
              ref={contactRef}
              variant="ghost"
              size="icon"
              className="size-7 pointer-coarse:size-11"
              onClick={openContacts}
              aria-label={t('contacts.add')}
              aria-haspopup="menu"
            >
              <ListPlus />
            </Button>
          </Tooltip>
          <div aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        </>
      )}
      {!hideTransform && (
        <>
          <Tooltip
            content={
              <div className="space-y-0.5">
                <div>
                  <span className="font-medium">{t('ctx.rotate')}</span>
                  <span className="ms-1.5 text-muted-foreground pointer-coarse:hidden">R</span>
                </div>
                <div className="text-muted-foreground">{t('ctx.rotateHint')}</div>
              </div>
            }
          >
            <Button
              variant="ghost"
              size="icon"
              className="size-7 pointer-coarse:size-11"
              onClick={() => rotate(90)}
              aria-label={t('ctx.rotate')}
            >
              <RotateCw />
            </Button>
          </Tooltip>
          <Tooltip
            content={
              <div className="space-y-0.5">
                <div>
                  <span className="font-medium">{t('ctx.mirror')}</span>
                  <span className="ms-1.5 text-muted-foreground pointer-coarse:hidden">M</span>
                </div>
                <div className="text-muted-foreground">{t('ctx.mirrorHint')}</div>
              </div>
            }
          >
            <Button
              variant="ghost"
              size="icon"
              className="size-7 pointer-coarse:size-11"
              onClick={() => mirror()}
              aria-label={t('ctx.mirrorTitle')}
            >
              <FlipHorizontal />
            </Button>
          </Tooltip>
          <div aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        </>
      )}
      {canColor && (
        <>
          <div
            role="group"
            aria-label={t('ctx.color')}
            // Two rows of five: ten 28px swatches in one row would make the
            // toolbar wider than a phone screen.
            className="grid grid-flow-col grid-rows-2 gap-px"
          >
            {COLOR_ORDER.map((c) => (
              <Tooltip key={c} content={t(COLOR_LABEL[c])}>
                <button
                  type="button"
                  onClick={() => setColor(c)}
                  aria-label={t(COLOR_LABEL[c])}
                  className="ole-swatch flex size-5 pointer-coarse:size-8 items-center justify-center rounded-md transition-colors hover:bg-accent"
                >
                  {/* The dot must show what the canvas will actually do, and
                      the canvas themes by a `.dark` CLASS, not color-scheme —
                      so it wears the same `ole-ink-*` class the renderer uses
                      and paints from `currentColor`. Hard-coding either hex
                      here would silently disagree in one of the two themes;
                      `default` has no class and inherits theme ink, which is
                      exactly what an uncoloured object does. */}
                  <span
                    aria-hidden
                    className={`size-3 pointer-coarse:size-5 rounded-full border border-border ${
                      c === 'green-yellow' ? 'ole-pe-swatch' : `bg-current ${inkClass(c) ?? ''}`
                    }`}
                  />
                </button>
              </Tooltip>
            ))}
          </div>
          <div aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        </>
      )}
      <Tooltip
        content={
          <div className="space-y-0.5">
            <div>
              <span className="font-medium">{t('ctx.delete')}</span>
              <span className="ms-1.5 text-muted-foreground pointer-coarse:hidden">Del</span>
            </div>
            <div className="text-muted-foreground">
              {isWireMode
                ? t('ctx.deleteHintWire')
                : isNodeMode
                  ? t('ctx.deleteHintNode')
                  : t('ctx.deleteHintElement')}
            </div>
          </div>
        }
      >
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-destructive pointer-coarse:ms-2 pointer-coarse:size-11 hover:text-destructive"
          onClick={() =>
            isWireMode ? delWire() : isNodeMode ? delNode() : del()
          }
          aria-label={t('ctx.delete')}
        >
          <Trash2 />
        </Button>
      </Tooltip>
    </div>
  );
}
