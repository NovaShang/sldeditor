/**
 * First-visit onboarding card. Surfaces the canonical drawing flow:
 * place a component → wire pins together (drag to empty space = junction) →
 * reach for a busbar only when several circuits share one rail. On a circuit
 * diagram the third step is the supply rails (L / N, +24V / 0V) instead.
 *
 * Visibility: for a blank canvas, until the user dismisses it (persisted to
 * localStorage). A canvas that has something on it when the editor opens, or
 * gets its first content in any way (a placed symbol, a template, a host
 * loading a drawing), hides the card for this page load: it sits right where
 * the drawing is. A later blank visit gets it again, and a host can still
 * bring it back over a drawing with `useOnboarding.getState().reset()`.
 *
 * The wrapper is
 * `pointer-events: none` so users can press-and-drag right through it
 * (e.g., the busbar drag the card just told them to perform); only the
 * dismiss controls accept clicks.
 */

import { useLayoutEffect } from 'react';
import { Cable, Equal, Minus, Shapes, X } from 'lucide-react';
import { useOnboarding } from '../hooks/use-onboarding';
import { useT } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { touchKey } from '../i18n/touch-terms';
import { useCoarsePointer, usePhoneLandscape } from '../hooks/use-media-query';
import { cn } from '../lib/utils';
import { hasContent, isCircuitDiagram } from '../model';
import { useEditorStore } from '../store';

export function OnboardingCard() {
  const t = useT();
  const dismissed = useOnboarding((s) => s.dismissed);
  const dismiss = useOnboarding((s) => s.dismiss);
  // Circuit diagrams get the rail tip in place of the busbar one.
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  // Fingers tap tools and the canvas; there is no library "on the left".
  const coarse = useCoarsePointer();
  // A phone on its side: the steps go side by side, between the top bar and
  // the toolbar, and scroll before they push the button out of reach.
  const landscape = usePhoneLandscape();
  // On the transition only, not whenever the card is up: a `reset()` over a
  // drawing is somebody asking for the card. Layout effect: never one painted
  // frame of the card on top of a drawing.
  const drawn = useEditorStore((s) => hasContent(s.diagram));
  const hide = useOnboarding((s) => s.hide);
  useLayoutEffect(() => {
    if (drawn) hide();
  }, [drawn, hide]);
  if (dismissed) return null;

  return (
    <div
      role="dialog"
      aria-label={t('onboard.title')}
      className={cn(
        'ole-glass pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-2xl border border-border shadow-md',
        landscape
          ? 'flex w-[min(680px,calc(100vw-2rem))] flex-col p-3'
          : 'top-1/2 w-[min(420px,calc(100vw-2rem))] -translate-y-1/2 p-5',
      )}
      style={
        landscape
          ? {
              top: 'calc(max(68px, 8px + var(--ole-top-inset, 0px)) + var(--ole-safe-top, 0px))',
              maxHeight:
                'calc(100% - max(68px, 8px + var(--ole-top-inset, 0px)) - var(--ole-safe-top, 0px) - var(--ole-bottom-inset, 0px) - var(--ole-safe-bottom, 0px) - 5rem)',
            }
          : undefined
      }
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
      <ol
        className={
          landscape
            ? 'pointer-events-auto mt-2 grid min-h-0 grid-cols-3 gap-3 overflow-y-auto'
            : 'mt-3 space-y-2.5'
        }
      >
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
          body={t(touchKey(termKey('onboard.step3.body', circuit), coarse))}
        />
      </ol>
      <button
        type="button"
        onClick={dismiss}
        className={cn(
          'pointer-events-auto w-full shrink-0 rounded-md bg-primary py-1.5 text-xs font-medium text-primary-foreground pointer-coarse:min-h-11 hover:bg-primary/90',
          landscape ? 'mt-2' : 'mt-4',
        )}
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
