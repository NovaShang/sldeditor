/**
 * "It is in the other drawing type": shown by the palette and by quick insert
 * when a search finds a symbol only among those of the drawing type this
 * document is not. One click switches the type in place (undoable, nothing on
 * the drawing moves) and the same search then lists the symbol.
 */

import { useMemo } from 'react';
import { useLocale, useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { searchOtherType, type SearchResult } from '../lib/library-search';
import type { DiagramType } from '../model';
import { entryFitsDiagramType } from '../model/diagram-type';
import { useEditorStore } from '../store';
import { quickInsertEntries } from './quick-insert-state';

const MAX_NAMES = 3;

export function OtherTypeMatches({ query, here }: { query: string; here: readonly SearchResult[] }) {
  const t = useT();
  const libT = useLibT();
  const locale = useLocale((s) => s.locale);
  const library = useEditorStore((s) => s.internal.library);
  const type = useEditorStore((s) => s.internal.diagramType);
  const other: DiagramType = type === 'circuit' ? 'sld' : 'circuit';
  const found = useMemo(() => {
    const others = quickInsertEntries(library, other).filter((e) => !entryFitsDiagramType(e, type));
    return searchOtherType(here, others, query, locale);
  }, [library, other, type, here, query, locale]);
  if (!found) return null;

  const typeName = t(other === 'circuit' ? 'view.diagramTypeCircuit' : 'view.diagramTypeSld');
  const names = found.slice(0, MAX_NAMES).map((e) => libT(`${e.id}.name`, e.name));
  return (
    <div role="status" className="mx-1 my-2 rounded-md border border-border/60 px-2.5 py-2 text-xs text-muted-foreground">
      <p className="leading-snug">
        {t('library.otherType', { type: typeName })}{' '}
        <span className="text-foreground">{names.join(' · ')}</span>
        {found.length > MAX_NAMES && ' …'}
      </p>
      <button
        type="button"
        title={t('view.diagramTypeHint')}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => useEditorStore.getState().setDiagramType(other)}
        className="mt-1.5 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
      >
        {t('library.otherTypeSwitch', { type: typeName })}
      </button>
    </div>
  );
}
