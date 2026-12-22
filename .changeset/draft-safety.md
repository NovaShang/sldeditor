---
'sldeditor': minor
---

A drawing is no longer lost when something else takes its place.

- File > Open asks before it replaces a drawing, and New and Open both count buses, notes, tables and sheets, not only devices.
- The last five replaced drawings are kept in the browser and can be brought back from the File menu.
- Each browser tab keeps its own drawing across a reload. A tab saves only when its drawing changes, and a different drawing from another tab is kept before the shared draft is overwritten.
- `setDiagram` forgets the open file, so saving after loading a template asks where to save instead of overwriting that file.
- New API: `setDraftPersistence`, `stashDraft`, `listDraftBackups`, `restoreDraftBackup`, `hasDiagramContent`; `useFileActions` gains `listBackups`, `onRestore` and `labels.restore`.
