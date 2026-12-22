/**
 * Disk I/O for DiagramFile JSON documents.
 *
 * Uses the File System Access API where available so that "save" can write
 * back to the originally opened file; falls back to a hidden `<input>` /
 * the host's file saver (`setFileSaver`, a download by default) without it.
 */

import { compile } from '../compiler';
import { t } from '../i18n';
import type { DiagramFile } from '../model';
import { saveFile } from './file-saver';

const ACCEPT: Record<string, string[]> = { 'application/json': ['.json'] };

/** Tracks the currently associated on-disk file across open / save calls. */
export interface FileSession {
  /** Present only when the FS Access API is available; lets save() overwrite. */
  handle?: FileSystemFileHandle;
  /** Display name shown in the title bar / save dialog default. */
  name: string;
}

const supportsFsa = (): boolean =>
  typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';

const isAbort = (e: unknown): boolean =>
  e instanceof DOMException && e.name === 'AbortError';

/** The chosen file is not a drawing: a picture, a PDF, a CAD file, broken or
 *  unrelated JSON. The message is ready to show as it is. */
export class NotADrawingError extends Error {
  constructor() {
    super(t('io.notADrawing'));
    this.name = 'NotADrawingError';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function parseDiagram(text: string): DiagramFile {
  try {
    const raw: unknown = JSON.parse(text);
    if (!isRecord(raw) || raw.version !== '1' || !Array.isArray(raw.elements)) throw new NotADrawingError();
    for (const list of [raw.elements, raw.buses, raw.junctions, raw.wires, raw.annotations, raw.sheets]) {
      if (list != null && !(Array.isArray(list) && list.every(isRecord))) throw new NotADrawingError();
    }
    const diagram = raw as unknown as DiagramFile;
    // Whatever else is missing shows up here, before the open drawing is touched.
    compile(diagram);
    return diagram;
  } catch {
    throw new NotADrawingError();
  }
}

function serialize(diagram: DiagramFile): string {
  return JSON.stringify(diagram, null, 2) + '\n';
}

/**
 * Pop the OS file picker and load a DiagramFile. Resolves to `null` when
 * the user cancels.
 */
export async function openDiagram(): Promise<{
  diagram: DiagramFile;
  session: FileSession;
} | null> {
  if (supportsFsa()) {
    let handle: FileSystemFileHandle;
    try {
      [handle] = await window.showOpenFilePicker!({
        multiple: false,
        types: [{ description: t('topbar.file.fileDescription'), accept: ACCEPT }],
      });
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
    const file = await handle.getFile();
    return {
      diagram: parseDiagram(await file.text()),
      session: { handle, name: file.name },
    };
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      try {
        resolve({
          diagram: parseDiagram(await file.text()),
          session: { name: file.name },
        });
      } catch (e) {
        reject(e);
      }
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** What a file is called before the user names it: the drawing's title. */
const nameFor = (d: DiagramFile, session: FileSession | null): string => {
  if (session?.name) return session.name;
  // The characters no file system takes, and dots a name may not end with.
  const title = (d.meta?.title ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .slice(0, 80)
    .replace(/^[\s.]+|[\s.]+$/g, '');
  return `${title || 'diagram'}.json`;
};

/**
 * Save a DiagramFile to disk. With an existing handle and `saveAs=false`,
 * overwrites in place; otherwise prompts for a destination (or downloads in
 * browsers without FS Access). Resolves to the new session, or `null` if
 * the user cancelled.
 */
export async function saveDiagram(
  diagram: DiagramFile,
  session: FileSession | null,
  options: { saveAs?: boolean } = {},
): Promise<FileSession | null> {
  const text = serialize(diagram);
  const name = nameFor(diagram, session);

  if (!options.saveAs && session?.handle) {
    const writable = await session.handle.createWritable();
    await writable.write(text);
    await writable.close();
    return session;
  }

  if (supportsFsa()) {
    let handle: FileSystemFileHandle;
    try {
      handle = await window.showSaveFilePicker!({
        suggestedName: name,
        types: [{ description: t('topbar.file.fileDescription'), accept: ACCEPT }],
      });
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
    const writable = await handle.createWritable();
    await writable.write(text);
    await writable.close();
    return { handle, name: handle.name };
  }

  // Fallback: the file saver (a browser download unless the host replaced
  // it). We can't track a real handle.
  await saveFile(
    new Blob([text], { type: 'application/json' }),
    name,
    'application/json',
  );
  return session ?? { name };
}
