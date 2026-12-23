import { useT } from '../i18n';
import { SYMBOL_SCALE_MAX, SYMBOL_SCALE_MIN } from '../model';
import { useEditorStore } from '../store';
import { Field, NumberInput } from './property-fields';

/**
 * Symbol size as a typed percentage — any value from 25% to 400%, the same
 * continuous range the corner grips on the canvas drag through (the grips are
 * the main way to resize; this is for an exact number). ↺ returns to 100%.
 * Commits on Enter or blur, one undo entry per commit.
 */
export function SizeRow({ ids }: { ids: readonly string[] }) {
  const t = useT();
  // null: they differ.
  const scale = useEditorStore((s) => {
    const of = (id: string) => s.internal.layout.get(id)?.scale ?? 1;
    const first = of(ids[0]);
    return ids.every((id) => of(id) === first) ? first : null;
  });
  const pct = scale === null ? null : Math.round(scale * 100);
  const set = (p: number) =>
    useEditorStore.getState().updatePlacements(ids, { scale: Math.round(p) / 100 });
  const label = t('props.size');
  return (
    <Field label={label}>
      <div className="flex items-start gap-1">
        <NumberInput
          label={label}
          shown={pct === null ? '' : String(pct)}
          placeholder={pct === null ? t('props.mixed') : undefined}
          unit="%"
          normalize={(n) =>
            n > 0
              ? Math.min(SYMBOL_SCALE_MAX * 100, Math.max(SYMBOL_SCALE_MIN * 100, Math.round(n)))
              : null
          }
          onCommit={(n) => {
            if (n === undefined || n === pct) return false;
            set(n);
          }}
        />
        {pct !== 100 && (
          <button
            type="button"
            title={t('props.sizeReset')}
            aria-label={t('props.sizeReset')}
            onClick={() => set(100)}
            className="h-7 w-7 shrink-0 rounded-md text-[13px] leading-none text-muted-foreground hover:bg-accent"
          >
            ↺
          </button>
        )}
      </div>
    </Field>
  );
}
