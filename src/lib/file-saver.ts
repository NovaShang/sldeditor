/**
 * The one exit every editor-side file save goes through (PNG, SVG, DXF, and
 * the JSON fallback in `saveDiagram`).
 *
 * The default is the classic `<a download>` click, which is what a desktop
 * browser wants. A host that runs somewhere that cannot download — a mobile
 * WebView, a native shell — or that would rather hand the file to the system
 * share sheet replaces it once with `setFileSaver()` and every export follows.
 */

/**
 * Hands a finished file to the user. `mime` is the bare media type (no
 * `;charset=`), suitable for `new File([blob], filename, { type: mime })`.
 * May return a promise; the export call that invoked it resolves after it.
 */
export type FileSaver = (blob: Blob, filename: string, mime: string) => Promise<void> | void;

/**
 * How long a download's object URL is kept before it is revoked. Revoking in
 * the same tick as the click works in most browsers but not all of them; the
 * blob costs nothing to keep around for a little while.
 */
const REVOKE_DELAY_MS = 30_000;

/** The default saver: a programmatic `<a download>` click. */
export const anchorDownload: FileSaver = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
};

let current: FileSaver = anchorDownload;

/**
 * Replace the saver used by every editor export. Pass `null` to restore the
 * default anchor download.
 */
export function setFileSaver(saver: FileSaver | null): void {
  current = saver ?? anchorDownload;
}

/** The saver currently in effect. */
export function getFileSaver(): FileSaver {
  return current;
}

/**
 * Save a file through the current saver. The saver is called synchronously,
 * so a caller that reaches this without an `await` first is still inside the
 * user's click — which `navigator.share` and similar APIs require.
 */
export async function saveFile(blob: Blob, filename: string, mime?: string): Promise<void> {
  const type = mime ?? (blob.type.split(';')[0].trim() || 'application/octet-stream');
  await current(blob, filename, type);
}
