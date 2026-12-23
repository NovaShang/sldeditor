---
'sldeditor': minor
---

Faster editing.

- Arrow keys move the selection by one grid step, with Shift by five. A run of presses is one undo step.
- Guides while dragging: pins come in line with the pins they are wired to, feeders take the spacing of their neighbours. Shift keeps a drag to one direction.
- Align and distribute, from the menu, the selection toolbar and by shortcut (Alt + A H D W V S, Alt + Shift + H V).
- Duplicate (Ctrl/⌘ + D): copies what is selected as one group to the end of its row, at the spacing of the row and on the same bus. Copies keep off wires and labels. Paste lands at the pointer, or in the middle of the view; the next one goes beside it. What is copied in one tab can be pasted in another.
- Copies get the next free name (QF3 after QF2).
- Deleting a device that sits in line closes its wire on single-line diagrams too. Shift + Delete takes the wire away. When the two sides are different cables, they meet at a joint where the device was and each keeps its own. The wire stays open, with a notice, where closing it would not be safe: past a bypass or a parallel device, to earth or N, between phases or supplies, across an open switch or a tie. The feeders of a double-ended board do close.
- "Change type" swaps a device in place and keeps its name, wires and matching ratings. Ratings are converted to the unit the new type uses (0.015 MW of a load is 15 kW of a motor). A wire the new type has no pin for ends free, and a notice says so, as it does for ratings that cannot be kept.
- Hints about unfinished work wait until you pause, open the checks or export. Real mistakes still show at once.
- PV modules and batteries are placed with a pin towards what they hang from (single-line diagrams, placing by hand only); a PV module with nothing near keeps its pin at the bottom.
- A pin dropped on a busbar is connected to it, as one dropped on another pin is.
- While a menu is open the arrow keys move through it, not the drawing.
- The preview of a symbol being placed shows where it lands beside a busbar, and which way round.
- A click in the outline brings the device into view; on a phone the list closes to show it.
- Auto-layout leaves room for names and keeps the order of the feeders.
- New: `showHealthNow()`, `nudgeSelection`, `arrangeSelection`, `duplicateSelection`; `changeKind` returns what it could not keep; `deleteSelection` returns whether a wire was left open.
- Shortcuts work on Cyrillic, Arabic, Hebrew and other non-Latin keyboards, and do nothing while a dialog or menu of the page around the editor has the focus.
