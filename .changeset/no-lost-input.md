---
'sldeditor': minor
---

Nothing you draw or type gets lost.

- A drag always ends where you let go, also over the floating toolbar, which now steps aside during any drag. Esc, a second finger, a right click or leaving the window cancel whatever is in progress (wire, move, resize, box select, busbar, label, shapes) and leave the drawing as it was. Stretching a busbar or a wire is one undo step.
- Text notes, table cells and names keep what was typed however the edit ends: a click elsewhere, another tool, Esc, a closing page. In a note Enter is a new line and Ctrl/Cmd+Enter finishes. The ✕ button discards. Keys typed on right after finishing are no longer taken for shortcuts.
- Deleting a sheet asks whether the drawing on it stays or goes with it.
- A busbar in an older drawing shows its label once its name or voltage is edited. A voltage already in the name ("10-kV", "0,4 кВ", "10千伏") is not printed twice.
- "Restore previous drawing" keeps 30 drawings instead of 5 and names untitled ones by what is in them. Templates no longer take a place there.

For hosts:

- `buildExportSvg(model, { pdfText: true })` draws the signs the built-in PDF fonts lack (Δ, Ω, ≥, √, → …) as outlines, so such a page can stay vector with selectable text.
- `setDiagram(diagram, { template: true })` marks a template; `isUntouchedTemplate()` tells whether it is still as it came.
- `withBackupRoom(save)` retries a `localStorage` write, dropping the oldest previous drawings while there is no room.
- `removeSheet(id, 'delete')` also deletes what is drawn on the sheet. `previewBus` and `previewWirePath` join `previewPlacement`.
