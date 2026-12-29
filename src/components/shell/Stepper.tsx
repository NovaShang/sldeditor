import { useSyncExternalStore } from 'react';
import { FULL_SIZE, getScale, subscribeScale } from '../../canvas';
import { zoomIn, zoomOut, zoomTo } from '../../canvas/zoom';
import { useT } from '../../i18n';

interface Press {
  label: string;
  run: () => void;
}

/** − value +; a press on the value puts it back. */
function Stepper({ label, value, less, more, reset, row }: { label: string; value: string; less: Press; more: Press; reset: Press; row: string }) {
  const btn = (p: Press, sign: string) => (
    <button type="button" aria-label={p.label} title={p.label} onClick={p.run}>
      {sign}
    </button>
  );
  return (
    <div className={row}>
      <span>{label}</span>
      <div role="group" aria-label={label} className="sg num">
        {btn(less, '−')}
        <button type="button" className="v" aria-label={reset.label} title={reset.label} onClick={reset.run}>
          {value}
        </button>
        {btn(more, '+')}
      </div>
    </div>
  );
}

/** `row`: the class of a line where it stands. */
export function ZoomStepper({ row = 'st' }: { row?: string }) {
  const t = useT();
  const scale = useSyncExternalStore(subscribeScale, getScale);
  return (
    <Stepper
      row={row}
      label={t('viewbar.zoom')}
      value={`${Math.round((scale / FULL_SIZE) * 100)}%`}
      less={{ label: t('view.zoomOut'), run: zoomOut }}
      more={{ label: t('view.zoomIn'), run: zoomIn }}
      reset={{ label: t('view.reset'), run: () => zoomTo(FULL_SIZE) }}
    />
  );
}
