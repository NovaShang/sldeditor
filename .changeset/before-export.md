---
"sldeditor": minor
---

Before an export, a card says what is wrong, what is not filled in and how the drawing comes out on paper, numbered on the card and on the drawing (`openBeforeExport`, `hasNewBeforeExport`, and `prepareBeforeExport` for large drawings). It opens only with something that was not shown before, and the ways to export stay at its foot. The material list (`openMaterialList`, `materialList`) is counted from the drawing: devices drawn in several places once, cables by type with their entered lengths, and how many have none. A line lights up what it counts; the list is copied as a table or saved for a spreadsheet.

The length of a circuit is that of the longest way from the busbar to a load. Lengths of its pieces add up; a length entered again behind a switching device, a bend or an arrow to another sheet is the same cable and counts once. The list says where it had to decide: a length on both sides of a device, a length without a size, wires side by side whose size does not say how many cores the cable has. So it is in the material list, the sizing and the voltage drop. While a piece has no length, the known part stands as "3 + ?" and no voltage drop is given (`lengthOpen`), unless the known part alone is over the limit (`atLeast`); no cable size changes with it. The card before an export also names the cables without a core count.

The drawing check follows the supply through a chain of sockets, and a contact named "-KM1 seal-in" belongs to -KM1: some drawings lose a false warning about their supply or a contact.

`downloadPng` makes a drawing that is too large for one picture smaller instead of failing, and answers with the scale it got.

A feeder that is too small is one line with one number before an export; currents are written the same way there, on the card, in the table and in "fed from". A load that stands for a board on the drawing is no longer said to lack a power; a board without any load is named. `downloadPng` takes `onSave`, called when the picture is made: throw in it, and nothing is saved.
