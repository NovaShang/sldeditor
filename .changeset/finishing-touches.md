---
"sldeditor": minor
---

Finishing touches

- **Drawing settings** have a button of their own beside the zoom: drawing type, IEC or ANSI symbols (with the list of symbols that differ), labels and wire crossings. New drawings start with ANSI symbols in the US and Canada and with IEC elsewhere; existing drawings stay as they are. `openDrawingSettings()` opens them from a host's menu, `newDrawing()` and `defaultSymbolStandard()` give a host the same start.
- **Keys**: shortcuts are shown with the names on the user's own keyboard, in the interface language. Zoom in, out and 100 % by key work on every layout, Shift+1 fits the drawing, Shift+2 the selection.
- **Every drawing tool stays on until one Esc** (or a right-click), shapes and text included. The junction tool shows where it will land, joins a wire it is placed on, and never puts two junctions on one spot.
- With a finger the tools stay as well: a strip above the bar names the tool in hand and has the Done button. A tap that trembles with the Wire tool no longer leaves a stub of a wire. On a phone the drawing settings are in the View sheet, and a sheet's title block can be tapped with Pan in hand.
- **Enclosures carry what is inside**, by drag and by arrow key; Alt + drag moves the frame alone. New rectangles are solid, so the two tell apart.
- A new grid supply is tagged GRID1 rather than L1, which reads as the phase.
- **Library**: supplies and breakers first, bus ducts last; pictures show the device instead of its leads; rows work by keyboard. Adding a contact no longer opens the library.
- **Properties**: a wire says what it joins instead of internal numbers, long names show every line, a control supply rail is given in volts. Renaming starts with the name selected.
- **Context menu** by object, without entries that cannot be used; on empty canvas it pastes at the pointer, fits and zooms. Grid and snapping are two switches.
- **Load totals** stand on the canvas only when switched on in the drawing check, on a tag that says what is missing.
- **Readable**: all text and icons reach WCAG AA contrast in both themes, keyboard focus is visible everywhere, warning marks, pin rings and grips keep their size on screen when zoomed in.
- One word per thing in all eleven languages. Fixed: tips over the menu they belong to, symbols filled black under the mouse on remote desktops, accidental resizing of a symbol, black lettering on dark symbols.
