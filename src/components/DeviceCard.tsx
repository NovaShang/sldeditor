/**
 * The contacts of a device on a circuit diagram, in the card of its coil, of
 * any of its contacts and of its main contacts alike: what they are for and
 * where (a click goes there), which are free (a click takes one in hand), and
 * the type and ratings that belong to the device and not to the piece.
 */

import { useRef, type ReactNode } from 'react';
import { contactUseKey, hasPieces } from '../canvas/ContactHighlight';
import { revealSoon } from '../canvas/reveal';
import { usePhoneShell } from '../hooks/use-phone';
import { useT } from '../i18n';
import { countText, parseContactCount, type Device, type DeviceContact, type FreeContact } from '../lib/operators';
import type { Element, LibraryParamField } from '../model';
import { sheetIndexAt } from '../model/sheet';
import { useEditorStore } from '../store';
import { cn } from '../lib/utils';
import { addContactItems, addContactSource } from './contact-actions';
import { useContextMenu } from './ContextMenu';
import { elementTarget, type ParamTarget } from './param-edit';
import { ParamRows, UnprintedNote } from './param-rows';
import { Section } from './property-fields';

/** What is entered once for a device, on its coil or overload relay. */
export const DEVICE_PARAMS: readonly LibraryParamField[] = [
  { name: 'model', type: 'string', label: '型号' },
  { name: 'contacts', type: 'string', label: '辅助触点' },
];

/** A single push-button is all there is of it. */
export const isDeviceCard = (device: Device): boolean => device.family !== 'hand' || hasPieces(device);

const HEAD = 'text-[11px] text-muted-foreground';
/** Where a contact is goes below its terminals when both are long. */
const ROW = 'flex w-full min-h-7 flex-wrap items-center justify-between gap-x-2 rounded px-1.5 py-1 text-start hover:bg-accent hover:text-accent-foreground';

/** `children`: what else the selected piece has, after the contacts. */
export function DeviceCard({ device, element, children }: { device: Device; element: Element; children: ReactNode }) {
  const t = useT();
  const menu = useContextMenu();
  const addRef = useRef<HTMLButtonElement>(null);
  const sheets = useEditorStore((s) => s.diagram.sheets) ?? [];
  const internal = useEditorStore((s) => s.internal);
  const { clash, free, has } = device;
  const at = internal.layout.get(element.id)?.at;
  const here = at ? sheetIndexAt(sheets, at) + 1 : 0;
  const operator = internal.elements.get(device.operators[0])?.element;
  const unread = has === null && !clash && operator?.params?.contacts !== undefined;

  const fields = useDeviceFields(device, element, t('contacts.formMain'));
  // The sheet of a phone opens a few rows high: they are for the contacts.
  const phone = usePhoneShell();
  const first = phone ? [] : fields.first;
  const rest = phone ? [...fields.first, ...fields.rest] : fields.rest;

  const goTo = (id: string) => {
    useEditorStore.getState().setSelection([id]);
    revealSoon([id], { flash: true });
  };
  const take = (f: FreeContact) =>
    useEditorStore.getState().armContact(operator!.id, f.kind, f.pins ?? undefined);
  const openAdd = () => {
    const r = addRef.current?.getBoundingClientRect();
    const items = addContactItems(t, element.id);
    if (r && items.length) menu.open(r.left, r.bottom + 4, items);
  };
  const place = (c: DeviceContact) => {
    const several = sheets.length > 1 && c.sheet !== null;
    // Where only main circuits are drawn no path numbers are printed.
    const main = several && c.form === 'main';
    const other = main || (several && c.sheet !== here);
    const column = c.column !== null && !main && t(c.rung ? 'contacts.row' : 'contacts.column', { n: c.column });
    const use = c.use && c.form !== 'main' ? t(contactUseKey(c)) : '';
    // On none of the sheets it is printed nowhere.
    const nowhere = sheets.length > 1 && c.sheet === null && t('contacts.noSheet');
    const where = nowhere || [other && t('contacts.sheet', { n: c.sheet! }), column].filter(Boolean).join(' ');
    return (
      <>
        {[where, use].filter(Boolean).join(t('contacts.comma'))}
        {use && c.feeds && <> <bdi className="whitespace-nowrap">{c.feeds}</bdi></>}
      </>
    );
  };
  const form = (f: DeviceContact['form']) => t(f === 'no' ? 'contacts.formNo' : f === 'nc' ? 'contacts.formNc' : f === 'co' ? 'contacts.formCo' : 'contacts.formMain');

  return (
    <div className="mt-1 flex flex-col gap-1" data-ole-device={device.key}>
      {first.length > 0 && (
        <Section>
          {first.map((g) => (
            <ParamRows key={g.key} targets={g.targets} label={g.label} unprinted={false} />
          ))}
        </Section>
      )}
      {clash && <p className="warn">{t('contacts.clash', { tag: device.tag })}</p>}
      <span className={cn(HEAD, !phone && 'mt-1 border-t border-border/40 pt-2.5')}>{t('contacts.where')}</span>
      {device.contacts.length + free.length === 0 && <span className={HEAD}>{t('contacts.none')}</span>}
      <ul className="flex flex-col">
        {device.contacts.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              data-contact={c.id}
              aria-current={c.id === element.id || undefined}
              onClick={() => goTo(c.id)}
              className={cn(ROW, c.id === element.id && 'bg-accent/60')}
            >
              <span>
                {c.form === 'main' ? form(c.form) : <bdi dir="ltr">{c.pins}</bdi>} {c.form === 'main' ? <bdi dir="ltr">{c.pins}</bdi> : form(c.form)}
              </span>
              <span className="ms-auto text-end text-muted-foreground">{place(c)}</span>
            </button>
          </li>
        ))}
        {free.map((f, i) => (
          <li key={`free${i}`}>
            <button type="button" data-free={f.pins ? Object.values(f.pins).join('-') : ''} onClick={() => take(f)} className={cn(ROW, 'text-[color:var(--ole-ac-ink)]')}>
              <span>
                {f.pins && <bdi dir="ltr">{Object.values(f.pins).join('-')}</bdi>} {form(f.form)}
              </span>
              <span>{t('contacts.free')}</span>
            </button>
          </li>
        ))}
      </ul>
      {device.doubled.length > 0 && (
        <p className="warn">
          {t('contacts.doubled', { pins: [...new Set(device.contacts.filter((c) => device.doubled.includes(c.id)).map((c) => c.pins))].join(', ') })}
        </p>
      )}
      {device.over && has && (
        <p className="warn">{t('health.code.contact-overuse', { tag: device.tag, has: countText(has), drawn: countText(device.drawn) })}</p>
      )}
      {!clash && device.family !== 'hand' && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          {free.length > 0 && (
            <button type="button" className="ole-b p" onClick={() => take(free[0])}>
              {t('contacts.useFree')}
            </button>
          )}
          {!has && addContactSource(element.id) && (
            <button ref={addRef} type="button" className="ole-b" aria-haspopup="menu" onClick={openAdd}>
              + {t('contacts.add')}
            </button>
          )}
        </div>
      )}
      <Section>
        {rest.map((g) => (
          <ParamRows key={g.key} targets={g.targets} label={g.label} unprinted={false} />
        ))}
        {unread && !parseContactCount(operator.params!.contacts) && <p className="warn">{t('contacts.countHint')}</p>}
        {children}
        {fields.all.map((targets) => (
          <UnprintedNote key={targets[0].id} targets={targets} />
        ))}
      </Section>
    </div>
  );
}

interface Group {
  key: string;
  targets: ParamTarget[];
  label?: string;
}

/**
 * The values of a device, whichever piece is selected: what it is chosen by
 * (coil voltage, current of the main contacts) before the list of contacts,
 * the rest after it. All of a piece's own when it is not known whose it is.
 */
function useDeviceFields(device: Device, element: Element, mainLabel: string): { first: Group[]; rest: Group[]; all: ParamTarget[][] } {
  const internal = useEditorStore((s) => s.internal);
  const target = (e: Element) => elementTarget(e, internal.library);
  const own = target(element);
  const operator = device.clash ? undefined : internal.elements.get(device.operators[0])?.element;
  if (!operator) return { first: own.fields.length ? [{ key: own.id, targets: [own] }] : [], rest: [], all: [[own]] };
  const only = (x: ParamTarget, keep: (name: string) => boolean): ParamTarget => ({ ...x, fields: x.fields.filter((f) => keep(f.name)) });
  const late = new Set(DEVICE_PARAMS.map((f) => f.name));
  const of = target(operator);
  const mains = device.contacts.filter((c) => c.form === 'main').map((c) => target(internal.elements.get(c.id)!.element));
  const isMain = mains.some((x) => x.id === element.id);
  const first: Group[] = [
    { key: of.id, targets: [only(of, (n) => !late.has(n))] },
    { key: 'mains', targets: mains.map((x) => only(x, (n) => n === 'In')), label: mainLabel },
  ];
  const rest: Group[] = [
    // The coil declares these itself, an overload relay does not.
    { key: `${of.id}+`, targets: [{ ...of, fields: [...DEVICE_PARAMS] }] },
    { key: own.id, targets: own.id === of.id ? [] : [only(own, (n) => !isMain || n !== 'In')] },
  ];
  const used = (g: Group) => g.targets.some((x) => x.fields.length > 0);
  return {
    first: first.filter(used),
    rest: rest.filter(used),
    all: [[of], ...(mains.length ? [mains] : []), ...(own.id === of.id || isMain ? [] : [[own]])],
  };
}
