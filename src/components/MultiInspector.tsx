/**
 * The inspector for several objects at once: what they have in common, one
 * edit for all of them in one undo step. Fields are those every device and
 * busbar in the selection has; joints, notes and shapes have none and do not
 * take any away. The wires that run between the selected devices belong to
 * the selection, as they do for copy and paste, and have a part of their own.
 */

import { useMemo } from 'react';
import { termKey } from '../i18n/circuit-terms';
import { useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { isCircuitDiagram, type DiagramColor } from '../model';
import { useEditorStore } from '../store';
import { endOwner } from '../store/group-move';
import { busTarget, elementTarget, isLabelShown, setLabelsShown, setNotes, wireTarget } from './param-edit';
import { ParamRows, StateRows } from './param-rows';
import { Appearance, ColorRow, LabelRow, Section, TextRow } from './property-fields';
import { SizeRow } from './SizeRow';

/** The value all share, null when they differ, undefined for none. */
function common<T>(values: readonly T[]): T | null | undefined {
  return values.every((v) => v === values[0]) ? values[0] : null;
}

export function MultiInspector() {
  const t = useT();
  const libT = useLibT();
  const selection = useEditorStore((s) => s.selection);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const diagram = useEditorStore((s) => s.diagram);
  const library = useEditorStore((s) => s.internal.library);
  const setSelection = useEditorStore((s) => s.setSelection);
  const circuit = isCircuitDiagram(diagram);

  const { elements, buses, wires, annotations, groups } = useMemo(() => {
    const ids = new Set(selection);
    const anns = new Set(selectedAnnotations);
    const elements = diagram.elements.filter((e) => ids.has(e.id));
    const buses = (diagram.buses ?? []).filter((b) => ids.has(b.id));
    const wires = (diagram.wires ?? []).filter((w) => w.ends.every((end) => ids.has(endOwner(end))));
    const annotations = (diagram.annotations ?? []).filter((a) => anns.has(a.id));
    const groups = new Map<string, string[]>();
    for (const [kind, id] of [
      ...elements.map((e) => [e.kind, e.id]),
      ...buses.map((b) => ['bus', b.id]),
    ]) {
      const list = groups.get(kind);
      if (list) list.push(id);
      else groups.set(kind, [id]);
    }
    return { elements, buses, wires, annotations, groups };
  }, [diagram, selection, selectedAnnotations]);

  const targets = useMemo(
    () => [
      ...elements.map((e) => elementTarget(e, library)),
      ...buses.map((b) => busTarget(b, library, circuit)),
    ],
    [elements, buses, library, circuit],
  );
  const ids = targets.map((x) => x.id);
  const labels = common([
    ...elements.map((e) => isLabelShown(e, false, circuit)),
    ...buses.map((b) => isLabelShown(b, true, circuit)),
  ]);
  const notes = common([...elements, ...buses].map((o) => o.note ?? ''));
  const color = common(
    [...elements, ...buses, ...annotations].map((o): DiagramColor => o.color ?? 'default'),
  );

  return (
    <div className="flex flex-col gap-2.5 overflow-y-auto px-3 py-3 text-xs">
      {groups.size > 1 && (
        <div className="flex flex-wrap gap-1" role="group" aria-label={t('props.kinds')}>
          {[...groups].map(([kind, members]) => {
            const name =
              kind === 'bus' ? t(termKey('props.bus', circuit)) : libT(`${kind}.name`, library.get(kind)?.name ?? kind);
            return (
              <button
                key={kind}
                type="button"
                title={t('props.selectOnly', { name })}
                onClick={() => setSelection(members)}
                className="flex h-6 max-w-full items-center gap-1 rounded-md border border-border/60 px-1.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:h-9"
              >
                <span className="truncate">{name}</span>
                <span className="tabular-nums text-muted-foreground/70">{members.length}</span>
              </button>
            );
          })}
        </div>
      )}
      {targets.length > 0 && (
        <>
          <div className="flex flex-col gap-1.5 empty:hidden">
            <ParamRows targets={targets} />
            {buses.length === 0 && <StateRows elements={elements} library={library} />}
          </div>
          <Section>
            <LabelRow shown={labels ?? null} onChange={(on) => setLabelsShown(ids, on)} />
            <TextRow
              label={t('props.note')}
              value={notes ?? ''}
              placeholder={notes === null ? t('props.mixed') : undefined}
              multiline
              onCommit={(v) => setNotes(ids, v.trim() === '' ? undefined : v.trim())}
            />
          </Section>
        </>
      )}
      {wires.length > 0 && (
        <Section>
          <span className="text-[11px] text-muted-foreground">{t('props.wiresBetween', { n: wires.length })}</span>
          <ParamRows targets={wires.map((w) => wireTarget(w, diagram.meta?.symbolStandard))} />
        </Section>
      )}
      {color !== undefined && (
        <Appearance color={color}>
          <ColorRow
            label={t('props.color')}
            value={color}
            onChange={(c) => useEditorStore.getState().setSelectionColor(c)}
          />
          {elements.length > 0 && <SizeRow ids={elements.map((e) => e.id)} />}
        </Appearance>
      )}
    </div>
  );
}
