---
"sldeditor": minor
---

Add `setFileSaver()`: a replaceable hook for how files leave the editor. Every editor-side save — SVG, PNG, DXF, and the JSON fallback of `saveDiagram` — now goes through one saver, `(blob, filename, mime) => Promise<void> | void`, which defaults to the existing `<a download>` click. Hosts that run where a download does nothing (mobile WebViews, native shells) or that prefer the system share sheet can replace it once. Also exported: `getFileSaver`, `saveFile`, `anchorDownload`, and the `FileSaver` type. The default download now revokes its object URL after a short delay instead of in the same tick.
