/** Everything about adding one more circuit that stands over the drawing: the
 *  plus at the end of a busbar, the question what to connect, and the word
 *  beside the main switch when that is no longer enough. */

import { usePanels } from '../../hooks/use-panels';
import { isCircuitDiagram } from '../../model';
import { useEditorStore } from '../../store';
import { FeederPicker } from './FeederPicker';
import { FeederSpots } from './FeederSpots';
import { MainSwitchHint } from './MainSwitchHint';

export function Feeder() {
  const off = useEditorStore((s) => s.readOnly || isCircuitDiagram(s.diagram));
  const table = usePanels((s) => s.mainView === 'table');
  const adding = useEditorStore((s) => s.activeTool === 'circuit');
  if (off || table) return null;
  return (
    <>
      <FeederSpots />
      {adding ? <FeederPicker /> : <MainSwitchHint />}
    </>
  );
}
