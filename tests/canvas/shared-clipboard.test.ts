/** What is copied in one tab can be pasted in another. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { shareClipboard } from '../../src/canvas/shared-clipboard';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';
import type { ClipboardData } from '../../src/store/copies';

const S = () => useEditorStore.getState();
const clip = (name: string): ClipboardData => ({
  elements: [{ id: 'Q', kind: 'breaker', name }],
  buses: [], junctions: [], placements: { Q: { at: [0, 0] } }, busLayouts: {}, wires: [], annotations: [],
}) as unknown as ClipboardData;

let other: BroadcastChannel;
let heard: { ask?: true; clip?: ClipboardData; at?: number }[];
let stop = () => {};
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};

beforeEach(() => {
  S().setDiagram({ version: '1', elements: [{ id: 'M', kind: 'load', name: 'M1' }], layout: { M: { at: [0, 0] } } } as DiagramFile);
  useEditorStore.setState({ clipboard: null });
  heard = [];
  other = new BroadcastChannel('ole-clipboard');
  other.onmessage = (e: MessageEvent) => heard.push(e.data);
});
afterEach(() => {
  stop();
  other.close();
});

it('asks the open tabs, takes what they have and pastes it', async () => {
  stop = shareClipboard();
  await until(() => heard.some((m) => m.ask));
  other.postMessage({ clip: clip('QF9'), at: 5 });
  await until(() => !!S().clipboard);
  S().pasteClipboard({ at: [300, 300], grid: 10 });
  expect(S().diagram.elements.some((e) => e.kind === 'breaker')).toBe(true);
  // What came in is not sent round again.
  expect(heard.filter((m) => m.clip)).toHaveLength(0);
});

it('sends what is copied, answers a new tab, and the newest copy wins', async () => {
  stop = shareClipboard();
  S().setSelection(['M']);
  S().copySelection();
  await until(() => heard.some((m) => m.clip));
  other.postMessage({ ask: true });
  await until(() => heard.filter((m) => m.clip).length === 2);
  other.postMessage({ clip: clip('old'), at: 1 });
  other.postMessage({ ask: true });
  await until(() => heard.filter((m) => m.clip).length === 3);
  expect(S().clipboard!.elements[0].name).toBe('M1');
});
