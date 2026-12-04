---
'sldeditor': patch
---

Close an open size-grip gesture when another edit lands (or on undo/redo, or when the grip unmounts mid-drag), so a single undo can no longer roll back every edit made since the drag began.
