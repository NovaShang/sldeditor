/** A piece of a device with contacts is selected: all of the device lights up,
 *  each contact with what it is for (`store/highlight.ts` draws it). */

import { useEffect } from 'react';
import { useT, type LocaleKey } from '../i18n';
import { deviceOf, type Device, type DeviceContact } from '../lib/operators';
import { useEditorStore } from '../store';
import { useHighlight, type HighlightTag } from '../store/highlight';

export const CONTACT_HIGHLIGHT = 'contacts';
const LOOK = { dim: true, dimLess: true, clearOfNames: true, yielding: true };

export function contactUseKey(c: Pick<DeviceContact, 'form' | 'use'>): LocaleKey {
  if (c.form === 'main') return 'contacts.formMain';
  return c.use ? `contacts.${c.use}` : 'contacts.contact';
}

/** More than one thing on the drawing. */
export const hasPieces = (d: Device) => new Set([...d.operators, ...d.contacts.map((c) => c.id)]).size > 1;

export function ContactHighlight() {
  const t = useT();
  const id = useEditorStore((s) => (s.selection.length === 1 && s.selectedAnnotations.length === 0 ? s.selection[0] : null));
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const device = id ? deviceOf(internal, id, diagram.sheets) : null;
  useEffect(() => {
    if (!device || !hasPieces(device)) return;
    const contacts = device.contacts.map((c) => c.id);
    if (device.clash) {
      const tags = device.clash.map((at): HighlightTag => ({ at, text: t('contacts.sameName'), tone: 'unsure' }));
      useHighlight.getState().show({ owner: CONTACT_HIGHLIGHT, lit: [...device.operators, ...contacts], ...LOOK, tags });
      return () => useHighlight.getState().clear(CONTACT_HIGHLIGHT);
    }
    const holds = new Set(device.contacts.filter((c) => c.use === 'hold').map((c) => c.id));
    // The branch of a holding contact is its own.
    const wires = (diagram.wires ?? []).filter((w) => w.ends.some((e) => holds.has(e.split('.')[0]))).map((w) => w.id);
    useHighlight.getState().show({
      owner: CONTACT_HIGHLIGHT,
      lit: [...device.operators, ...contacts, ...wires],
      ...LOOK,
      tags: device.contacts.map((c) => ({ at: c.id, text: t(contactUseKey(c)), tone: c.use ? 'accent' : 'plain' })),
      links: device.operators.length ? [...holds].map((to) => ({ from: device.operators[0], to, curved: true })) : [],
    });
    return () => useHighlight.getState().clear(CONTACT_HIGHLIGHT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, t('contacts.contact')]);
  return null;
}
