/** The circuits of the drawing in a table, one to a row; a press on a row goes
 *  to that circuit on the drawing. */

import { useMemo } from 'react';
import { revealSoon } from '../canvas/reveal';
import { useSheetInView } from '../canvas/sheet-nav';
import { openProblems, useHealth } from '../health/use-health';
import { issueText } from '../health/present';
import { usePanels } from '../hooks/use-panels';
import { useT } from '../i18n';
import { listCircuits, type Circuit } from '../lib/circuits';
import { wireParams } from '../model';
import { useEditorStore } from '../store';

export function TableView() {
  return usePanels((s) => s.mainView === 'table') ? <CircuitTable /> : null;
}

function CircuitTable() {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const report = useHealth();
  const all = useMemo(() => listCircuits(diagram, internal, report.issues), [diagram, internal, report]);
  // Those of the sheet in view; what stands beside the sheets goes with the first.
  const sheet = useSheetInView();
  const circuits = (diagram.sheets?.length ?? 0) > 1 ? all.filter((c) => (c.sheetIndex ?? 0) === sheet) : all;
  const problems = new Map(openProblems(report).map((i) => [i.id, i]));
  const buses = [...new Set(circuits.map((c) => c.busId))];
  const several = buses.length > 1;
  const withLength = wireParams(diagram.meta?.symbolStandard).some((f) => f.name === 'length');

  const go = (c: Circuit) => {
    usePanels.getState().setMainView('drawing');
    const st = useEditorStore.getState();
    if (st.activeTool !== 'select' && st.activeTool !== 'pan') st.setActiveTool('select');
    // A viewer selects one thing at a time, like a press on the drawing.
    st.setSelection(c.ids);
    revealSoon(c.ids, { flash: true });
  };
  if (circuits.length === 0) {
    return (
      <div className="ole-table">
        <p>{t('tbl.empty')}</p>
      </div>
    );
  }
  const total = circuits.reduce((n, c) => n + (c.power?.kw ?? 0), 0);
  const without = circuits.filter((c) => !c.power).length;
  const shown = (kw: number) => String(Number(kw.toFixed(2)));
  const verdict = (c: Circuit) => {
    const first = c.issueIds.map((id) => problems.get(id)).find(Boolean);
    return first ? issueText(t, internal, first) : null;
  };
  return (
    <div className="ole-table">
      <p>
        {t(without ? 'tbl.sumPart' : 'tbl.sum', { n: circuits.length, kw: shown(total), k: without })} {t('tbl.hint')}
      </p>
      <table>
        <thead>
          <tr>
            {several && <th>{t('props.bus')}</th>}
            <th>{t('tbl.circuit')}</th>
            <th>{t('circ.load')}</th>
            <th>{t('circ.power')} kW</th>
            <th>{t('tbl.phases')}</th>
            <th>{t('circ.breaker')}</th>
            <th>{t('circ.cable')}</th>
            {withLength && <th>{t('circ.length')} m</th>}
            <th>{t('circ.current')} A</th>
            <th>{t('tbl.check')}</th>
          </tr>
        </thead>
        <tbody>
          {circuits.map((c) => {
            const bad = verdict(c);
            return (
              <tr
                key={c.id}
                tabIndex={0}
                onClick={() => go(c)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') go(c);
                }}
              >
                {several && <td>{c.busName ?? c.busId}</td>}
                <td>{c.device?.name ?? ''}</td>
                <td>{c.load ?? ''}</td>
                <td className="n">{c.power ? shown(c.power.kw) : ''}</td>
                <td>{c.phases ? t(c.phases === 3 ? 'tbl.three' : 'tbl.one') : ''}</td>
                <td>{c.device?.rating ?? ''}</td>
                <td>{c.cable ?? ''}</td>
                {withLength && <td className="n">{c.length ?? ''}</td>}
                <td className="n">{c.current ? c.current.amps.toFixed(1) : ''}</td>
                <td className={bad ? 'bad' : undefined}>{bad ?? t('tbl.fine')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
