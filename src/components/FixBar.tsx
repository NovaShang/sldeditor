/**
 * How a fix is offered, everywhere alike. `FixBar`, in a card: what is changed,
 * what comes of it, and a button that first shows it on the drawing; confirming
 * makes it, as one undo step. `FixLine`, above the table, and `FixHint`, beside
 * a thing on the drawing: what is wrong and one button that changes it at once.
 */

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { showTargets } from '../canvas/show-targets';
import { useT } from '../i18n';
import type { Fix } from '../lib/fix';
import { useEditorStore } from '../store';
import { useFixPreview } from '../store/fix-preview';
import { BesideElement } from './BesideElement';

/** Makes it: one undo step. */
export function applyFix(fix: Fix): void {
  if (useEditorStore.getState().readOnly) return;
  useFixPreview.getState().clear();
  useEditorStore.getState().dispatch(fix.apply);
}

export function FixBar({
  fix,
  problem,
  onDone,
}: {
  fix: Fix;
  /** What is wrong, in a sentence, over it. */
  problem?: ReactNode;
  /** After it was made. */
  onDone?: () => void;
}) {
  const t = useT();
  const readOnly = useEditorStore((s) => s.readOnly);
  const owner = `${useId()}${fix.id}`;
  const back = useRef<(() => void) | null>(null);
  const previewing = useFixPreview((s) => s.preview?.owner === owner);
  useEffect(() => () => useFixPreview.getState().clear(owner), [owner]);
  useEffect(() => {
    if (!previewing) return;
    const onKey = (e: KeyboardEvent) => {
      const undo = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z';
      if ((e.key !== 'Escape' && !undo) || e.isComposing) return;
      // This one ends the preview; the selection and the last edit stay.
      e.preventDefault();
      e.stopPropagation();
      useFixPreview.getState().clear(owner);
      back.current?.();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [previewing, owner]);

  const show = () => {
    if (!useFixPreview.getState().show(owner, fix)) return;
    back.current = showTargets(useFixPreview.getState().preview!);
  };
  const cancel = () => {
    useFixPreview.getState().clear(owner);
    back.current?.();
  };
  const make = () => {
    applyFix(fix);
    onDone?.();
  };
  return (
    <div className="ole-fix" data-previewing={previewing ? '' : undefined}>
      {problem && <p>{problem}</p>}
      <p>
        <b>{fix.change}</b>
      </p>
      {fix.result && <p className="sub">{fix.result}</p>}
      {!readOnly && (
        <div className="do">
          {previewing ? (
            <>
              <button type="button" className="ole-b p" onClick={make}>
                {t('fix.confirm')}
              </button>
              <button type="button" className="ole-b" onClick={cancel}>
                {t('ctx.cancel')}
              </button>
              <span className="sub" role="status">
                {t('fix.previewing')}
              </span>
            </>
          ) : (
            <button type="button" className="ole-b" title={t('fix.showFirst')} onClick={show}>
              {fix.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface AtOnce {
  /** What is wrong: "The main switch, 40 A, is too small". */
  text: ReactNode;
  /** Left out where the outcome could not be worked out. */
  fix?: Fix | null;
  onDone?: () => void;
}

function useAtOnce({ fix, onDone }: AtOnce) {
  const readOnly = useEditorStore((s) => s.readOnly);
  if (!fix || readOnly) return null;
  return {
    title: [fix.change, fix.result].filter(Boolean).join('\n'),
    onClick: () => {
      applyFix(fix);
      onDone?.();
    },
  };
}

/** In a line of text. */
export function FixLine(props: AtOnce) {
  const press = useAtOnce(props);
  return (
    <span className="ole-fix-line" role="status">
      <span className="bad">{props.text}</span>
      {press && (
        <button type="button" {...press}>
          {props.fix!.label}
        </button>
      )}
    </span>
  );
}

/** On the drawing, beside `at`. */
export function FixHint({ at, ...props }: AtOnce & { at: string }) {
  const press = useAtOnce(props);
  return (
    <BesideElement at={at}>
      <div className="ole-glass ole-f ole-fix-hint" role="status">
        <i aria-hidden />
        <span>{props.text}</span>
        {press && (
          <button type="button" className="ole-b" {...press}>
            {props.fix!.label}
          </button>
        )}
      </div>
    </BesideElement>
  );
}
