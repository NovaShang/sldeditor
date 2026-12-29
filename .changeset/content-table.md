---
"sldeditor": minor
---

The table of circuits can be edited. Cells are written over in place with the keys of a spreadsheet (arrows, Tab, Enter, F2, Escape, Delete), in the drawing's own data and undo. Several circuits are marked and changed at once. A list copied from Excel, Google Sheets, Numbers or a CSV file is pasted as new circuits with breakers and cables worked out, or over marked cells; what is not understood is shown and asked about. New columns: load current, ampacity, voltage drop and its limit. A copied table can be pasted back.

Residual current devices have an optional type, `rcdType` (AC, A, F, B), and the RCBO an optional `poles`.

A pasted list is read by its columns: watts, kVA, thousands and decimal marks, phases, poles, American panel schedules with both halves, headers over two lines. What stays uncertain is asked first, with the reason, and can be put right there; afterwards everything that was changed, left open or not used is listed. Delete on marked circuits takes them off the drawing. The check names and marks figures that do not go together, by the same rules as the look through the drawing before an export, and says what it could not check.

In the table one press now marks a cell; the arrow beside the circuit, or Ctrl+Enter, goes to it on the drawing. A viewer's table is as before.

A list from elsewhere is always shown first, already filled in, and Enter takes it; only rows copied from the table itself go in at once. It says how many circuits come, their kilowatts and the largest, and when the list has another total. Lines over a section or over their parts are left out and marked, figures that cannot be right are decided first, and what is open is counted, with a way to the next one, and the button says how many cells stay open. The curve of a breaker, the number of cores and the load on each line have columns of their own, `WP1~WP3` is three circuits, and British (2.5/1.5) and Japanese (VVF2.0-3C, 50AF/20AT) cables and breakers are read. A column that names boards sends its rows to the busbars of these names, on any sheet, in one step; for the others a busbar is chosen or they are left out.

A residual current in a list gives the circuit an RCBO, and what a new circuit took from the one beside it is said. Ctrl+Enter writes what was typed into all marked cells. A breaker or a cable that carries the load and lacks only the reserve is called that, with the current it needs, in the table and in the look before an export.

Cables side by side are read as they are written (`2xNYY-J 4x70`, `2 runs 4x70`, `4x35 x2`, `双拼YJV-4×70`) and count in the ampacity. `B16/3` has three poles, a cable with five cores makes the circuit three-phase and says so, and a residual current in the breaker cell (`C16/2P/0.03A`) goes to the circuit. What is left over in a breaker, cable or RCD cell is marked on that cell.

The residual current of a circuit is chosen on its card, in the table and by Ctrl+Enter: a plain breaker becomes an RCBO and back, in one step, with its wires, name and values. On IEC drawings at 230/400 V a new circuit with sockets starts with 30 mA type A and one with a charger with 30 mA type B, as automatic values with the reason beside them, unless a device before it already trips at 30 mA or less. The look before an export sums up in one quiet line which sockets and chargers say nothing about it; "none" counts as an answer. Drawings that are opened stay as they are.

The check column names the first fault in a few words with the breaker or cable that puts it right, one press and one step, and counts the rest. When a list leaves the phases open they are worked out from the breaker and the cable both ways, and said. "2.2" beside "500 W" is read as kilowatts without a question.

The type of a residual current device is written on IEC drawings behind its current, `30mA A`; `30mA` alone means that no type was given, and the look before an export counts those in one quiet line. A type that a file already carries is not printed until somebody chooses it. Library params can say `follows`.
