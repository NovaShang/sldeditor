/** Which value of which title block is being typed into on the canvas. Not in
 *  the editor store: it is no part of the drawing nor of its selection. */

import { create } from 'zustand';
import type { TitleBlockCell } from '../model/sheet';

export const useTitleEdit = create<{ at: { sheet: string; field: TitleBlockCell } | null }>(() => ({ at: null }));

export const editTitleCell = (sheet: string, field: TitleBlockCell): void =>
  useTitleEdit.setState({ at: { sheet, field } });
export const endTitleEdit = (): void => useTitleEdit.setState({ at: null });
