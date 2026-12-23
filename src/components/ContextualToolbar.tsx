/**
 * The small toolbar beside the selection: the few actions wanted most
 * (rotate, mirror, colour, delete), right next to the work. Where it stands
 * is `useToolbarPlacement`'s business.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { FlipHorizontal, ListPlus, RotateCw, Spline, Trash2 } from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { useCoarsePointer } from '../hooks/use-media-query';
import { useT } from '../i18n';
import { useEditorStore } from '../store';
import { isTypingKeyEvent } from '../lib/text-entry';
import { useContextMenu } from './ContextMenu';
import { ColorMenu } from './ColorMenu';
import { useToolbarPlacement } from './use-toolbar-placement';
import { addContactItems, addContactSource } from './contact-actions';

/** A line across the bar, lying or upright. */
function Divider() {
  return <div aria-hidden className="m-1 shrink-0 basis-px self-stretch bg-border" />;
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

  const visible =
    (selection.length > 0 || selectedWire != null || selectedNode != null) &&
    (activeTool === 'select' || activeTool === 'pan');
  useToolbarPlacement(
    ref,
    { elements: selection, wire: selectedWire, node: selectedNode },
    visible,
  );

  const isWireMode = selection.length === 0 && selectedWire != null;
  const isNodeMode = selection.length === 0 && !isWireMode && selectedNode != null;
  // A joint is a dot: nothing to turn, nothing to paint.
  const onlyJoints = useEditorStore(
    (s) => s.selection.length > 0 && s.selection.every((id) => s.internal.junctions.has(id)),
  );
  const hideTransform = isNodeMode || isWireMode || onlyJoints;
  // On touch the colours leave the toolbar when the property panel has the
  // same row: fewer, larger buttons, and less of the drawing covered. The
  // panel has none for a multi-selection.
  const colorInPanel = coarse && selection.length + selectedAnnotations.length <= 1;
  const canColor =
    !isNodeMode &&
    !(onlyJoints && selectedAnnotations.length === 0) &&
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
      className="ole-glass ole-selection-toolbar pointer-events-auto fixed left-0 top-0 z-30 hidden items-center gap-0.5 rounded-xl border border-border p-1 shadow-md"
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
          <Divider />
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
          <Divider />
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
        </>
      )}
      {canColor && (
        <ColorMenu
          selectionKey={`${selection.join()}|${selectedWire ?? ''}|${selectedAnnotations.join()}`}
        />
      )}
      {(canColor || !hideTransform) && <Divider />}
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
          className="size-7 text-destructive pointer-coarse:size-11 hover:text-destructive"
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
