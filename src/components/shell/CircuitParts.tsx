/** What the card of a circuit is made of: its parts, the selected one marked,
 *  each the way to its own card; the way back from there; and what is done to
 *  all of it, which the keys and the bar do to the selected part only. */

import { deleteCircuit, partName } from '../../canvas/delete-selection';
import { duplicateHere } from '../../canvas/duplicate';
import { useT } from '../../i18n';
import { useEditorStore } from '../../store';
import { backToCircuit, showOwn, soleOf } from '../../store/own-card';
import { circuitOfPart, type CircuitInHand } from './circuit-in-hand';
import { circuitWire } from './circuit-facts';
import { Sm } from './icons';

export function CircuitParts({ at: { circuit, part }, row }: { at: CircuitInHand; row: boolean }) {
  const t = useT();
  const internal = useEditorStore((s) => s.internal);
  const wires = useEditorStore((s) => s.diagram.wires);
  const byId = new Map((wires ?? []).map((w) => [w.id, w]));
  // The cable is one part, however many wires it is drawn in.
  const cable = part && byId.has(part) ? part : circuitWire(byId, circuit)?.id;
  const devices = circuit.ids.filter((id) => internal.elements.get(id)?.libraryDef);
  const [first, ...rest] = devices;
  const all = [first, cable, ...rest].filter((id) => id !== undefined);
  // One line on a phone: the one that is selected.
  const shown = row ? all.filter((id) => id === part) : all;
  if (!shown.length) return null;
  return (
    <div className="ole-parts" role="group" aria-label={t('circ.parts')}>
      {shown.map((id) => (
        <button key={id} type="button" aria-current={id === part || undefined} title={t('circ.showPart')} onClick={() => showOwn(id)}>
          <span dir="auto">{partName(id)}</span>
          <Sm name="right" />
        </button>
      ))}
    </div>
  );
}

/** Over the card of a part. */
export function ToCircuit() {
  const t = useT();
  const inOne = useEditorStore((s) => {
    const id = soleOf(s);
    return id !== null && circuitOfPart(s.diagram, s.internal, id) !== null;
  });
  if (!inOne) return null;
  return (
    <div className="ole-parts">
      <button type="button" onClick={backToCircuit}>
        <Sm name="left" />
        {t('circ.back')}
      </button>
    </div>
  );
}

export function CircuitActs({ at: { circuit, part } }: { at: CircuitInHand }) {
  const t = useT();
  const select = () => useEditorStore.getState().setSelection(circuit.ids);
  return (
    <div className="ole-whole">
      {part && (
        <button type="button" className="ole-b" onClick={select}>
          {t('circ.selectWhole')}
        </button>
      )}
      <button
        type="button"
        className="ole-b"
        onClick={() => {
          select();
          duplicateHere();
        }}
      >
        {t('circ.copyWhole')}
      </button>
      <button type="button" className="ole-b bad" onClick={() => deleteCircuit(circuit)}>
        {t('circ.deleteWhole')}
      </button>
    </div>
  );
}
