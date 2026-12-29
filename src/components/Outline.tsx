/** Every device in a list; a press goes to it. */

import { revealSoon } from '../canvas/reveal';
import { useT } from '../i18n';
import type { Element } from '../model';
import { useEditorStore } from '../store';
import { SymbolThumb } from './SymbolThumb';

/** `onPick`: on a phone the list lies over the drawing and makes way. */
export function Outline({ onPick }: { onPick?: () => void }) {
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
