---
'sldeditor': minor
---

A new interface around the drawing.

- The drawing fills the window. A toolbar with icons, names and keys floats at the bottom, a bar with sheets, views and display settings at the top end, and the properties of what is selected on a card below it. On a phone the card takes the toolbar's place.
- "Circuit" adds a breaker, its cable and its load at the end of a busbar in one press.
- A table lists the circuits of a sheet: load, power, breaker, cable, length, current and what the checks say. A row leads to its circuit, which is marked, moved and edited as one.
- A drawing with several sheets opens on the first.
- Wires have a length.
- Keys: `0` shows everything, `PgUp` and `PgDn` turn the sheets, `/` opens the symbol library.
- In `readOnly` a press on a device shows its properties.
- A busbar named after all its conductors ("L1 L2 L3 N PE") no longer counts as an earth bar.
- An empty canvas no longer shows the quick-start card; `useOnboarding.getState().reset()` still does.
- For hosts: `onAskAi`, `markChanges`, `useSelectionTitle`, `useSelectedCircuit`, `fitToSheetSoon`, `--ole-start-inset`, `--ole-start-corner`, `data-ole-top-chrome`. See "Viewport helpers" in docs/api.md.
