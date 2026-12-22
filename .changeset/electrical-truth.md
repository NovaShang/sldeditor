---
"sldeditor": minor
---

Drawings that say what is electrically true, and print so they can be read.

- Right-click on a wire acts on that wire only; disconnecting everything joined there is a separate entry with the count.
- Pins that meet when a device is dropped or placed are connected, with a preview and in one undo step.
- New devices get short IEC 81346 designations, unique in the drawing. Existing ones keep theirs.
- Breakers show the trip curve ("C16" can be typed as it is said); residual-current devices show rated current, poles and 30 mA.
- The drawing check compares ratings with the load behind them, finds DC-only devices on the AC side, knows switches and push-buttons need no coil, and says what it checked.
- Connection points of converters are named (AC, DC, PV, battery, PE, N) on hover and while wiring.
- Labels that would print too small or into each other are reported, with the paper that solves it: `checkPrint`, `advisePrint`, `applyPrintPlan`.
- The browser's Print prints the drawing, one page per sheet (`printDrawing={false}` turns it off).
- New busbars show their name and voltage; `Bus.showName` switches it.
- The energy meter and the motor starter reach their connection points.
- Power fields start in kW or kVA; small loads keep a decimal; the export menu is off while nothing is drawn; a saved file is named after the drawing; a relay's contacts say which sheet they are on; names and shortcuts read correctly in right-to-left languages; long names wrap in the library.
- Opening a file that is not a drawing (a picture, PDF, DXF or damaged JSON) says in one sentence what can be opened, and leaves the drawing as it is.
