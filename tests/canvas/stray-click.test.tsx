/**
 * A tap on the drawing presses nothing that came up under the finger.
 *
 * @vitest-environment jsdom
 */
import { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNoStrayClick } from '../../src/canvas/stray-click';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const pressed = vi.fn();
function Page() {
  const ref = useRef<HTMLDivElement>(null);
  useNoStrayClick(ref);
  return (
    <>
      <div ref={ref} id="canvas">
        <button onClick={pressed} />
      </div>
      <button id="card" onClick={pressed} />
    </>
  );
}
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  pressed.mockClear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<Page />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const at = (sel: string) => host.querySelector<HTMLElement>(sel)!;
const pointer = (el: Element, type: string, pointerType: string) =>
  el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }));

it('drops the click after a tap when it lands outside the drawing', () => {
  pointer(at('#canvas'), 'pointerup', 'touch');
  at('#card').click();
  expect(pressed).not.toHaveBeenCalled();
});

it('keeps it on the drawing, after a new touch, and for a mouse', () => {
  pointer(at('#canvas'), 'pointerup', 'touch');
  at('#canvas button').click();
  pointer(at('#card'), 'pointerdown', 'touch');
  at('#card').click();
  pointer(at('#canvas'), 'pointerup', 'mouse');
  at('#card').click();
  expect(pressed).toHaveBeenCalledTimes(3);
});
