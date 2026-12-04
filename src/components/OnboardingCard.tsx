/**
 * First-visit onboarding card. Surfaces the canonical drawing flow:
 * place a component → wire pins together (drag to empty space = junction) →
 * reach for a busbar only when several circuits share one rail. On a circuit
 * diagram the third step is the supply rails (L / N, +24V / 0V) instead.
 *
 * Visibility: shown until the user dismisses it (persisted to localStorage),
 * regardless of whether the canvas is empty — the card and the sample
 * diagram together form the first-impression. The wrapper is
 * `pointer-events: none` so users can press-and-drag right through it
 * (e.g., the busbar drag the card just told them to perform); only the
 * dismiss controls accept clicks.
 */

import { Cable, Equal, Minus, Shapes, X } from 'lucide-react';
import { useOnboarding } from '../hooks/use-onboarding';
import { useT } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { touchKey } from '../i18n/touch-terms';
import { useCoarsePointer } from '../hooks/use-media-query';
import { isCircuitDiagram } from '../model';
import { useEditorStore } from '../store';

export function OnboardingCard() {
  const t = useT();
  const dismissed = useOnboarding((s) => s.dismissed);
  const dismiss = useOnboarding((s) => s.dismiss);
  // Circuit diagrams get the rail tip in place of the busbar one.
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  // Fingers tap tools and the canvas; there is no library "on the left".
  const coarse = useCoarsePointer();
  if (dismissed) return null;

  return (
    <div
      role="dialog"
      aria-label={t('onboard.title')}
      className="ole-glass pointer-events-none absolute left-1/2 top-1/2 z-10 w-[min(420px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border p-5 shadow-md"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{t('onboard.title')}</h2>
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('onboard.dismiss')}
          className="pointer-events-auto rounded-md p-1 text-muted-foreground pointer-coarse:-m-3 pointer-coarse:p-[15px] hover:bg-accent hover:text-accent-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <ol className="mt-3 space-y-2.5">
        <Step
          n={1}
          icon={<Shapes />}
          title={t('onboard.step1.title')}
          body={t(touchKey('onboard.step1.body', coarse))}
        />
        <Step
          n={2}
          icon={<Cable />}
          title={t('onboard.step2.title')}
          body={t(touchKey('onboard.step2.body', coarse))}
        />
        <Step
          n={3}
          icon={circuit ? <Equal /> : <Minus />}
          title={t(termKey('onboard.step3.title', circuit))}
          body={t(termKey('onboard.step3.body', circuit))}
        />
      </ol>
      <button
        type="button"
        onClick={dismiss}
        className="pointer-events-auto mt-4 w-full rounded-md bg-primary py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
      >
        {t('onboard.dismiss')}
      </button>
    </div>
  );
}

function Step({
  n,
  icon,
  title,
  body,
}: {
  n: number;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklch,var(--selection)_18%,transparent)] font-mono text-[10px] font-semibold tabular-nums text-[var(--selection)]"
        aria-hidden
      >
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-xs font-medium">
          <span className="text-muted-foreground [&>svg]:size-3.5">{icon}</span>
          <span>{title}</span>
        </div>
        <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
          {body}
        </p>
      </div>
    </li>
  );
}
