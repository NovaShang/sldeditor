import { useEditorStore } from '../store';
import { revealSoon } from './reveal';

/** Duplicate what is selected; the view follows when the copy lands outside. */
export function duplicateHere(): void {
  const s = useEditorStore.getState();
  s.duplicateSelection();
  revealSoon(useEditorStore.getState().selection);
}
