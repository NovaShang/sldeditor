/** The outline: every device in a list, opened from the eye menu. */

import { revealSoon } from '../canvas/reveal';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { useT } from '../i18n';
import type { Element } from '../model';
import { useEditorStore } from '../store';
import { BottomSheet } from './BottomSheet';
import { Sm } from './shell/icons';
import { SymbolThumb } from './SymbolThumb';

export function LeftPanel() {
  const t = useT();
  const open = usePanels((s) => s.outlineOpen);
  const setOpen = usePanels((s) => s.setOutlineOpen);
  const count = useEditorStore((s) => s.diagram.elements.length);
  const phone = usePhoneShell();
  if (!open) return null;
  const close = () => setOpen(false);
  if (phone) {
    return (
      <BottomSheet title={t('outline.title')} className="z-50" onDismiss={close} onClose={close}>
        <Rows onPick={close} />
      </BottomSheet>
    );
  }
  return (
    <aside data-ole-occludes="" aria-label={t('outline.title')} className="ole-glass ole-f ole-card ole-outline">
      <header>
        <h2>
          {t('outline.title')} <small>{count}</small>
        </h2>
        <button type="button" className="x" onClick={close} aria-label={t('outline.collapseAria')} title={t('outline.collapse')}>
          <Sm name="close" />
        </button>
      </header>
      <Rows />
    </aside>
  );
}

/** `onPick`: on a phone the list lies over the drawing and makes way. */
function Rows({ onPick }: { onPick?: () => void }) {
  const t = useT();
  const elements = useEditorStore((s) => s.diagram.elements);
  if (elements.length === 0) return <p className="none">{t('outline.empty')}</p>;
  return (
    <ul className="ls">
      {elements.map((el) => (
        <OutlineRow key={el.id} element={el} onPick={onPick} />
      ))}
    </ul>
  );
}

function OutlineRow({ element, onPick }: { element: Element; onPick?: () => void }) {
  // Document-aware: a custom kind has no entry in the shipped index.
  const lib = useEditorStore((s) => s.internal.library.get(element.kind));
  const selected = useEditorStore((s) => s.selection.includes(element.id));
  const setSelection = useEditorStore((s) => s.setSelection);
  const toggleInSelection = useEditorStore((s) => s.toggleInSelection);
  const onClick = (e: React.MouseEvent | React.KeyboardEvent) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) toggleInSelection(element.id);
    else {
      setSelection([element.id]);
      onPick?.();
      revealSoon([element.id], { flash: true });
    }
  };
  return (
    <li
      title={element.note ?? `${element.name ?? element.id} (${element.kind})`}
      data-element-id={element.id}
      data-selected={selected ? 'true' : undefined}
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onClick(e);
      }}
    >
      <span className="sy">{lib && <SymbolThumb entry={lib} width={28} height={20} />}</span>
      <span className="nm">{element.name ?? element.id}</span>
      <small>{element.id}</small>
    </li>
  );
}
