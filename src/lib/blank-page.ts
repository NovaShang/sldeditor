/** Whether anybody would miss this drawing: an empty sheet is a blank page. */

import { useHostActions } from '../hooks/use-host-actions';
import { messages, type LocaleKey } from '../i18n/messages';
import { hasContent, type DiagramFile } from '../model';

/** One of the texts a new sheet comes with, in any language: the drawing may
 *  have been begun in another one. */
const comesWith = (text: string, keys: readonly LocaleKey[]): boolean =>
  Object.values(messages).some((m) => keys.some((k) => m[k] === text));

const filled = (v: unknown): boolean =>
  typeof v === 'string' ? !!v.trim() : !!v && typeof v === 'object' && Object.keys(v).length > 0;

/**
 * Nothing is drawn, and there is no more than one sheet, whose title block says
 * only what "add a sheet" put there (`withNewSheet`). Whatever else stands in it
 * is work: a client, a number, a logo, captions of one's own, fields left out.
 * The size of the sheet and where it lies are not.
 */
export function isBlankPage(d: DiagramFile): boolean {
  if (hasContent(d) || (d.sheets?.length ?? 0) > 1) return false;
  const { project, fit: _fit, ...typed } = d.meta?.titleBlock ?? {};
  if (Object.values(typed).some(filled)) return false;
  const names = [d.meta?.title, useHostActions.getState().projectName].map((n) => n?.trim());
  if (filled(project) && !names.includes(project!.trim())) return false;
  const sheet = d.sheets?.[0];
  if (!sheet) return true;
  const { title, date, scaleText, number, sheetNo } = sheet;
  return (
    !filled(number) &&
    !filled(sheetNo) &&
    (!title || names.includes(title.trim()) || comesWith(title, ['sheet.titleSld', 'sheet.titleCircuit'])) &&
    (!date || /^\d{4}-\d\d-\d\d$/.test(date)) &&
    (!scaleText || comesWith(scaleText, ['sheet.scaleNone']))
  );
}
