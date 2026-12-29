/** A width the host's style sheet can read, on the document element. */

import { useLayoutEffect, type RefObject } from 'react';

/** `name`: the custom property. Taken away with the editor. */
export function useWidthOnPage(ref: RefObject<HTMLElement | null>, name: `--ole-${string}`, there = true): void {
  useLayoutEffect(() => {
    const page = document.documentElement.style;
    const say = () => page.setProperty(name, `${there ? Math.ceil(ref.current?.getBoundingClientRect().width ?? 0) : 0}px`);
    say();
    const el = ref.current;
    const sizes = there && el && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(say) : null;
    if (el) sizes?.observe(el, { box: 'border-box' });
    return () => {
      sizes?.disconnect();
      page.removeProperty(name);
    };
  }, [ref, name, there]);
}
