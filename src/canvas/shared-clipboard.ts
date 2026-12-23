/**
 * One clipboard for all open tabs of the editor: what is copied in one can be
 * pasted in another. A tab opened later asks the others. Nothing is written to
 * the browser's storage; when the last tab closes the clipboard is gone.
 */

import { useEditorStore } from '../store';
import type { ClipboardData } from '../store/copies';

type Message = { ask: true } | { clip: ClipboardData; at: number };

/** Mount once; returns the cleanup. */
export function shareClipboard(): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel('ole-clipboard');
  let at = 0;
  let received: ClipboardData | null = null;
  const send = (clip: ClipboardData) => {
    try {
      channel.postMessage({ clip, at } satisfies Message);
    } catch {
      // Something that cannot be sent stays in this tab.
    }
  };
  const stop = useEditorStore.subscribe((s, was) => {
    if (s.clipboard === was.clipboard || !s.clipboard || s.clipboard === received) return;
    at = Date.now();
    send(s.clipboard);
  });
  channel.onmessage = (e: MessageEvent<Message>) => {
    const m = e.data;
    const { clipboard } = useEditorStore.getState();
    if ('ask' in m) {
      if (clipboard) send(clipboard);
    } else if (m.at > at) {
      at = m.at;
      received = m.clip;
      useEditorStore.setState({ clipboard: m.clip, clipboardPasteIndex: 0 });
    }
  };
  if (useEditorStore.getState().clipboard) at = 1;
  channel.postMessage({ ask: true } satisfies Message);
  return () => {
    stop();
    channel.close();
  };
}
