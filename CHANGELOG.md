# sldeditor

## 0.56.0

### Minor Changes

- [#134](https://github.com/NovaShang/sldeditor/pull/134) [`bff1368`](https://github.com/NovaShang/sldeditor/commit/bff136832b0ca8551024acc7d3265fbedda3be1f) Thanks [@NovaShang](https://github.com/NovaShang)! - The circuit table and the check before an export count loads without a power by one rule: what has no power of its own (an arrester, a capacitor, a feeder to the next busbar) is no longer said to lack one, and a rating that stands only in a name is not taken for entered. On a phone: the selected device stays clear of its card when the canvas gets lower, the toolbar fits a screen 320 px wide, and the sheet numbers no longer lie over a column of the table.

### Patch Changes

- [#133](https://github.com/NovaShang/sldeditor/pull/133) [`4eff21f`](https://github.com/NovaShang/sldeditor/commit/4eff21fa9e7240aeb2dcb9db7be478ceacfbb350) Thanks [@NovaShang](https://github.com/NovaShang)! - A drag goes on when the browser does not keep the pointer for the canvas. In a DXF file the names and ratings are on a layer in colour 7 (was 8), clear on a dark and on a light background.

## 0.55.0

### Minor Changes

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - A circuit is added from the plus at a busbar: picked from a list or typed in one line ("EV charger 11 kW 25 m"), shown before it is made, sized, on the least loaded phase. The main switch is checked with it. Loads have a demand factor (`demand`) that counts for what is added up above their circuit, and residual current devices a type (`rcdType`).

  A click on a part of a circuit shows the card of the circuit, a second one that of the part; what is selected, dragged and deleted stays the part. `useCircuitInHand` and `circuitInHand` tell a host. A full sheet offers the next paper size or a new sheet that carries the busbar on, for one circuit as for a pasted list. New breakers always get a name.

  Changed for existing drawings: `demand` of a busbar is now called "Simultaneity factor". In the current of a switch a vehicle charger without a power factor counts with 1 instead of 0.9.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Before an export, a card says what is wrong, what is not filled in and how the drawing comes out on paper, numbered on the card and on the drawing (`openBeforeExport`, `hasNewBeforeExport`, and `prepareBeforeExport` for large drawings). It opens only with something that was not shown before, and the ways to export stay at its foot. The material list (`openMaterialList`, `materialList`) is counted from the drawing: devices drawn in several places once, cables by type with their entered lengths, and how many have none. A line lights up what it counts; the list is copied as a table or saved for a spreadsheet.

  The length of a circuit is that of the longest way from the busbar to a load. Lengths of its pieces add up; a length entered again behind a switching device, a bend or an arrow to another sheet is the same cable and counts once. The list says where it had to decide: a length on both sides of a device, a length without a size, wires side by side whose size does not say how many cores the cable has. So it is in the material list, the sizing and the voltage drop. While a piece has no length, the known part stands as "3 + ?" and no voltage drop is given (`lengthOpen`), unless the known part alone is over the limit (`atLeast`); no cable size changes with it. The card before an export also names the cables without a core count.

  The drawing check follows the supply through a chain of sockets, and a contact named "-KM1 seal-in" belongs to -KM1: some drawings lose a false warning about their supply or a contact.

  `downloadPng` makes a drawing that is too large for one picture smaller instead of failing, and answers with the scale it got.

  A feeder that is too small is one line with one number before an export; currents are written the same way there, on the card, in the table and in "fed from". A load that stands for a board on the drawing is no longer said to lack a power; a board without any load is named. `downloadPng` takes `onSave`, called when the picture is made: throw in it, and nothing is saved.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - An empty sheet is a blank page. A drawing with nothing on it but one new sheet no longer takes a place among the previous drawings, and New and Open replace it without a question. Whatever was typed into its title block, a logo or fields of one's own are work and are kept. For hosts: `hasContent` (is anything drawn) and `isBlankPage` (would anybody miss it). `hasDiagramContent` still counts sheets: it says whether there is something to export or print.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Breakers and cables can be worked out from the load, the length and the drawing standard, and are kept up to date (`autoParams`): IEC 60364 or NEC, several motors on one breaker each by its own rule, vehicle chargers, fuses. An estimate by the reference tables, with what was taken for granted. The way of the supply can be followed across sheets, over off-page arrows and `fedFrom` links, with currents, voltage drop and what stops when a device is opened. `sldeditor/load-calc` is the load calculation on its own.

  Changed for existing drawings: a feeder that goes to another board over off-page arrows of one name is now in the circuit list. It was taken for a section switch between the two busbars and left out. In the drawing check, transformers one above the other are no longer taken as parallel, each carries the whole load behind it, so one that is too small is now reported.

  With demand or simultaneity factors, or boards linked by `fedFrom`, the load sums of the drawing check follow the supply trace: factors, links and the switches as drawn. Drawings without them keep their figures. A main switch is compared with the current it would be chosen for: 125 % of continuous loads (NEC), motors with their losses.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - The table of circuits can be edited. Cells are written over in place with the keys of a spreadsheet (arrows, Tab, Enter, F2, Escape, Delete), in the drawing's own data and undo. Several circuits are marked and changed at once. A list copied from Excel, Google Sheets, Numbers or a CSV file is pasted as new circuits with breakers and cables worked out, or over marked cells; what is not understood is shown and asked about. New columns: load current, ampacity, voltage drop and its limit. A copied table can be pasted back.

  Residual current devices have an optional type, `rcdType` (AC, A, F, B), and the RCBO an optional `poles`.

  A pasted list is read by its columns: watts, kVA, thousands and decimal marks, phases, poles, American panel schedules with both halves, headers over two lines. What stays uncertain is asked first, with the reason, and can be put right there; afterwards everything that was changed, left open or not used is listed. Delete on marked circuits takes them off the drawing. The check names and marks figures that do not go together, by the same rules as the look through the drawing before an export, and says what it could not check.

  In the table one press now marks a cell; the arrow beside the circuit, or Ctrl+Enter, goes to it on the drawing. A viewer's table is as before.

  A list from elsewhere is always shown first, already filled in, and Enter takes it; only rows copied from the table itself go in at once. It says how many circuits come, their kilowatts and the largest, and when the list has another total. Lines over a section or over their parts are left out and marked, figures that cannot be right are decided first, and what is open is counted, with a way to the next one, and the button says how many cells stay open. The curve of a breaker, the number of cores and the load on each line have columns of their own, `WP1~WP3` is three circuits, and British (2.5/1.5) and Japanese (VVF2.0-3C, 50AF/20AT) cables and breakers are read. A column that names boards sends its rows to the busbars of these names, on any sheet, in one step; for the others a busbar is chosen or they are left out.

  A residual current in a list gives the circuit an RCBO, and what a new circuit took from the one beside it is said. Ctrl+Enter writes what was typed into all marked cells. A breaker or a cable that carries the load and lacks only the reserve is called that, with the current it needs, in the table and in the look before an export.

  Cables side by side are read as they are written (`2xNYY-J 4x70`, `2 runs 4x70`, `4x35 x2`, `双拼YJV-4×70`) and count in the ampacity. `B16/3` has three poles, a cable with five cores makes the circuit three-phase and says so, and a residual current in the breaker cell (`C16/2P/0.03A`) goes to the circuit. What is left over in a breaker, cable or RCD cell is marked on that cell.

  The residual current of a circuit is chosen on its card, in the table and by Ctrl+Enter: a plain breaker becomes an RCBO and back, in one step, with its wires, name and values. On IEC drawings at 230/400 V a new circuit with sockets starts with 30 mA type A and one with a charger with 30 mA type B, as automatic values with the reason beside them, unless a device before it already trips at 30 mA or less. The look before an export sums up in one quiet line which sockets and chargers say nothing about it; "none" counts as an answer. Drawings that are opened stay as they are.

  The check column names the first fault in a few words with the breaker or cable that puts it right, one press and one step, and counts the rest. When a list leaves the phases open they are worked out from the breaker and the cable both ways, and said. "2.2" beside "500 W" is read as kilowatts without a question.

  The type of a residual current device is written on IEC drawings behind its current, `30mA A`; `30mA` alone means that no type was given, and the look before an export counts those in one quiet line. A type that a file already carries is not printed until somebody chooses it. Library params can say `follows`.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Circuit diagrams: a coil, its contacts and its main contacts are one device. Its card lists where every contact is and what it is for, what is still free, and renames all of them at once. New circuit drawings number their current paths and print the contact index under each coil (`meta.contactIndex`), on the canvas and in SVG, PNG, PDF and DXF. A wire let go in the open asks which part goes there; a holding contact is wired at both ends. The toolbar has cells for contacts and coils; rails and junctions are in the menu of the wire cell. The check says when more contacts are drawn than a device has, and when two devices share a name or two contacts their numbers. The bar beside a selection is out of sight while a pan would carry it over a panel.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Single-line diagrams: the card of a circuit, load, switch, transformer or busbar says where it is fed from and what it feeds. The way to the supply lights up over all sheets, each level with its current and rating; what is too small is marked, with the change that puts it right. With two supplies it says which one feeds now. "Feeds" lists what opening something affects by the drawing: first, in amber, what may stay on, then what goes off, apart where another supply is drawn; the list can be exported. A board whose feeder the drawing does not name asks once and keeps the answer (`Element.fedFrom`). Seen from far, every sheet has its number over it. In the read-only view the tabs are there to read.

  A source symbol that is named after something on the drawing ("From F6") is offered to be linked to that circuit. A board on another sheet that is drawn with an unnamed source of its own is mentioned as not counted. Vehicle chargers count with a power factor of 1 everywhere, also in the load of transformers in the drawing check.

  The list is for reading the drawing. It always carries the warning that it is no switching order and no proof that anything is dead, and names nothing to operate. Whatever is not certain (automatic changeovers, UPSs, inverters, a second supply, contactors without a position) counts as what may stay on. A copied board does not keep the feeder of the original.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Finding one's way: the sheets stand in a column at the side as small pictures, with their problems as a red dot, a menu to rename, move, export or delete each, and one more below them. The views are in the middle of the top row, the settings at its end, the checks in the bottom corner with the outline as their second page; the menu behind the eye is gone. The sheet that fills most of the view is the one the table and "add a circuit" go by. The toolbar stays in the middle of the editor.

  For hosts: `useOpenProblems()` and `openChecks()`, and `--ole-nav-full` on the document element, the natural width of the bar with the views.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - The checks, the table of circuits and the check before an export go by one list of what is wrong. A breaker too small for its load, a cable too small for its breaker and a main switch below its load are now in the checks with the change that puts them right, count in the number on the button and in `useOpenProblems()`, and have their dot on the sheet and their mark on the drawing. What is not filled in and what is wrong on paper stands below, not counted.

  Also: after a sheet is deleted the view goes to the one that is marked; a new sheet stands beside its card; one row for the label size; "lies on the title block" is told from "runs past the frame"; on a phone the settings and the checks open over the lower half of the screen.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - Settings in one card at the right: how the drawing is drawn, its sheet, the title block and the display. `openDrawingSettings()` opens it, and so does pressing a frame or a title block, in place of the sheet's own panel. The sheet menu adds a sheet with its paper and orientation chosen beforehand. Explanations in small print are gone from the parts list, the table, the device card and the supply tab.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - A new sheet has no title of its own any more: it is shown by its place among the sheets, "Sheet 3", which follows when they are put in another order, and the title in its title block stays empty until somebody writes one. The first sheet still takes the name of the drawing. Titles that are in a file already stay.

  A wire drawn through a symbol is among what to put right before an export too. A breaker, a cable or a main switch that is too small and was left so is named there. `closeChecks()` puts the checks away; the export menu and the card before an export do it by themselves.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - What a picture did not say for certain stands on top of the checks and counts there, sheet by sheet, when the host has a card for it: `useUnsureCard`, `unsureOnSheet()`. The toolbar of a narrow editor stays beside a side window of the host.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - The mouse wheel zooms on every mouse, also one whose driver scrolls smoothly. Two fingers on a trackpad move the drawing once a trackpad has shown itself by a pinch or a slide that is not dead straight; dragging with the middle button switches back to the mouse. Both are remembered in the browser.

### Patch Changes

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - The parts list says of a device in how many places it is drawn.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - One word for a sheet in every language.

- [#131](https://github.com/NovaShang/sldeditor/pull/131) [`2d5a0b9`](https://github.com/NovaShang/sldeditor/commit/2d5a0b9cd5024b812ce176999f312176bbe54755) Thanks [@NovaShang](https://github.com/NovaShang)! - A tap on the drawing no longer presses a button of the card that comes up under the finger. It could delete what was just selected.

## 0.54.1

### Patch Changes

- [#129](https://github.com/NovaShang/sldeditor/pull/129) [`0c6163a`](https://github.com/NovaShang/sldeditor/commit/0c6163a623b8ee91d6416fa51423ca6858d8a2dd) Thanks [@NovaShang](https://github.com/NovaShang)! - The looks of the floating bars and menus (`.ole-shell`, `.ole-f`, `.ole-bar`, `.ole-menu`) also reach what a host puts beside the editor, not only what is inside it.

## 0.54.0

### Minor Changes

- [#127](https://github.com/NovaShang/sldeditor/pull/127) [`037016a`](https://github.com/NovaShang/sldeditor/commit/037016a4ad26b91f05c5405f61b0f89ee565ba6b) Thanks [@NovaShang](https://github.com/NovaShang)! - A new interface around the drawing.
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

## 0.53.0

### Minor Changes

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`bf76349`](https://github.com/NovaShang/sldeditor/commit/bf76349832cfcd70c9cf3cc741fcfc837aaabc12) Thanks [@NovaShang](https://github.com/NovaShang)! - - **An enclosure is copied with what is in it**: duplicate, copy, cut and paste take the devices along, and the copy is set down where it does not take devices that are already there.
  - **A new object replaces the selection**, whatever was selected before: device, busbar, wire, shape or note.
  - **A junction on a wire crossing joins both wires**, in one step. A junction with no wire on it stays visible as a dot on the canvas; exports and print leave it out.
  - **Library search by keyboard**: Enter takes the first result, the arrows move through the results, Esc clears the text and then closes the library.
  - **Text tool**: a click ends the note and starts the next one there, a click on a note edits it, and the edit box is as large as its text.
  - **ANSI symbols and Letter paper** for new drawings follow the time zone of the clock. The browser language decides only when the zone is UTC or unknown.
  - New export `shortcutLabel('mod+shift+S')`: a shortcut as the interface language and the user's system write it.
  - German says „Übersichtsschaltplan“, the Spanish outline is "Estructura", long panel titles take two lines.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`0efccd0`](https://github.com/NovaShang/sldeditor/commit/0efccd03bdb180e8dad02c940c3a803992b10b9a) Thanks [@NovaShang](https://github.com/NovaShang)! - - **A dot always means connected.** A wire dropped on or pulled from a crossing joins every wire there, like the junction tool, and so does a junction or a loose wire end moved or pasted onto a wire. All wires that will be joined light up first.
  - A wire that comes to lie under a dot without being joined there is drawn apart from it: it hops the dot where wire hops are on (in exports too), and breaks beside it on the canvas otherwise. The drawing check reports it and can connect it.
  - **Deleting a junction keeps the wires that run through it**, with label, cable and colour: a crossing is two crossing wires again, a T loses only its branch. Where two different cables meet the junction stays. Shift + Delete removes the wires too.
  - New store action `putJunctionOnWire(id, wire, at)`. `addJunction` and `connectWire` join every wire at the spot; `addJunction` returns the connection point that is there already, if there is one.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`15114dc`](https://github.com/NovaShang/sldeditor/commit/15114dc64718a1d2cebf8e5bce55a657ec95e3e3) Thanks [@NovaShang](https://github.com/NovaShang)! - - **What is drawn as connected is connected.** A rail or busbar drawn, moved or stretched over a pin joins it, as a device moved onto the rail does. A device whose pin is put exactly on a dot or a crossing joins what meets there, a free device moved into line with a wire goes in line, and a junction moved onto a wire with the arrow keys joins the wire.
  - Moving things does not join two potentials that conflict: two phases, a phase and neutral or earth, plus and minus, two DC voltages, or on circuit diagrams conductors whose colours stand for different ones. The thing lands where it was put; the drawing check names the place, as it does those of an existing drawing, and can connect it. The loose end of a wire dragged onto something always joins, as with the wire tool.
  - **No false dots**: a connection dot counts only what is joined there. Where a rail only lies over a wired pin there is none.
  - Exports break a wire beside a dot it is not joined to, exactly as the canvas does, and new wires go round such dots where there is another way.
  - A junction without wires is not shown where a pin, a busbar or the end of a wire is.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`f5469c1`](https://github.com/NovaShang/sldeditor/commit/f5469c10ee936977a2012afcb6ab333fa4cb3dc5) Thanks [@NovaShang](https://github.com/NovaShang)! - Finishing touches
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

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`b5d3fa3`](https://github.com/NovaShang/sldeditor/commit/b5d3fa33b29fceb8104813c08c7cdae0283f1cea) Thanks [@NovaShang](https://github.com/NovaShang)! - Paper, title block and DXF
  - US papers: Letter, Legal, Tabloid (Ledger), ANSI C, D and E, ARCH B, C, D, E1 and E, at their exact sizes, with the 0.50 in border and the title-block sizes of ASME Y14.1. They come first on a drawing with ANSI symbols, where Letter is the usual paper, and after a sheet of that series. Existing sheets stay as they are. `advisePrint` moves up within the series of the paper it starts from.
  - Click a value in the title block and type; Tab goes to the next one, Enter ends. A new sheet has its project (new prop `projectName`), title, date and scale filled in. "Sheet n of N" can be typed over (`Sheet.sheetNo`). Long text is set smaller or on two lines from the first edit on.
  - Company name and logo (`TitleBlockShared.company`, `logo`): a PNG or JPEG kept in the drawing, at most 64 KB, drawn on the canvas and in SVG, PNG, PDF and print. The DXF has the name only.
  - Company, logo and people typed once are offered on the next drawing. They stay in this browser (localStorage `sldeditor:title-block`).
  - Off-page connectors: continue on another sheet, or pick the partner, in the properties panel.
  - Labels that are made larger step aside for each other. A drawing that is only opened stays as it was.
  - An empty sheet is no longer reported as too small to read.
  - DXF: `buildExportDxf(model, { blocks: true })` writes one block per symbol kind with name and ratings as attributes; the editor's own menu does so. Without the option the file is as before, except that inverters and panelboards, which were missing from it, are now drawn.
  - New exports: `paperSeries`, `paperSeriesOrder`, `defaultPaperSeries`, `largerPapers`, `usesLetterPaper`, `isPaperId`, `isInchPaper`, `paperSizeText`, `printedSizeText`, `sheetMarginMm`, `titleBlockSize`, `titleBlockLogo`, `LOGO_MAX_CHARS`.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`64b67e9`](https://github.com/NovaShang/sldeditor/commit/64b67e92c777d4cd3d8f5fb87f05d60c345f95fc) Thanks [@NovaShang](https://github.com/NovaShang)! - Phones, tablets and small windows.
  - **Touch:** a drag that starts on something not selected moves the view, whichever of Select and Pan is in hand. Tap to select, then drag to move, or pull a wire from one of its pins. A shaky tap is still a tap, small symbols can be hit beside them, and a second finger takes back whatever the first had begun. With Select in hand a drag on empty canvas draws the selection box, and labels can be tapped in Pan too. Mouse and pen work as before.
  - A flick across the canvas no longer swallows the next tap on a button (Chrome).
  - **Properties:** on phones and in windows under 720 px a selection shows one line above the bottom bar; tap or pull it up for the fields, pull down to fold. The view slides so that what is selected stays clear of the panel, at every width.
  - **View** on phones is an opaque half-height sheet; the drawing check has its own page in it. Fit view is a button on the canvas.
  - **Library:** the phone picker starts with the symbols used last.
  - Pins show on what is selected, and on everything only while wiring or placing; on an overview they are small dots.
  - **Small desktop windows:** Fit view keeps clear of the library, outline, properties and checks. The checks stand below the properties, and the hint no longer runs under the panels.
  - Colour swatches wrap to full-size targets on touch tablets.

### Patch Changes

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`b72dfe6`](https://github.com/NovaShang/sldeditor/commit/b72dfe670ab3bf87cd923f6dae90c691b5943213) Thanks [@NovaShang](https://github.com/NovaShang)! - - DXF text has the size it has on screen. A font size was written as the DXF text height, which CAD programs read as the height of capitals, so all text came out about 40 % too large. Notes and box labels also stand at the right height now, and arrowheads and other filled shapes are solid.
  - Connection dots are in the DXF of single-line diagrams too: where the SVG has one, filled, on the layer of the wires.
  - Long text in a title block never leaves its cell: up to three lines, broken inside a long word when needed, and cut with an ellipsis when that is still too long. The drawing keeps the full text.
  - A logo file over 20 MB is refused as too large instead of unreadable.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`07676b7`](https://github.com/NovaShang/sldeditor/commit/07676b7612ef9361c2740312d12de8de39729fab) Thanks [@NovaShang](https://github.com/NovaShang)! - - Two fingers never leave a junction or a note behind: with a finger both are put down on release, as symbols are.
  - Space + drag and the middle button pan with every tool and do nothing else.
  - Text typed on the canvas stays in sight: the view follows the caret, also above an on-screen keyboard, and the editor no longer slides sideways under a long title.
  - Pinching on the bars, the library or a menu no longer zooms the web page. A page that was zoomed before can still be zoomed out there.
  - A finger starts to pan a large drawing without a stall.
  - Hints on touch screens leave out what a key does.

- [#125](https://github.com/NovaShang/sldeditor/pull/125) [`9e718d9`](https://github.com/NovaShang/sldeditor/commit/9e718d937bb7751a3c70f61190ef402ee5cfc884) Thanks [@NovaShang](https://github.com/NovaShang)! - - An undo or redo that leaves nothing of the drawing on screen brings what it changed, or else the drawing, back into view. While anything is to be seen the view stays.
  - A long press or right-click on a grip opens the menu of the thing it belongs to.
  - More: Cut and Copy work for notes, shapes, tables and enclosures alone.
  - With the on-screen keyboard open the properties take less height, and the device being named stays in sight above them.

## 0.52.0

### Minor Changes

- [#120](https://github.com/NovaShang/sldeditor/pull/120) [`95c7407`](https://github.com/NovaShang/sldeditor/commit/95c7407471afd44b428b393a7a5d71266bf8add2) Thanks [@NovaShang](https://github.com/NovaShang)! - Faster editing.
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

- [#120](https://github.com/NovaShang/sldeditor/pull/120) [`ee50dc2`](https://github.com/NovaShang/sldeditor/commit/ee50dc234aac6fe9661a4208ea02d60608b88d2e) Thanks [@NovaShang](https://github.com/NovaShang)! - Properties and ratings
  - Ratings come right under the name, colour and size last and folded. The id a device shows on the drawing is its name in the panel too, not grey placeholder text. A switch reads Closed or Open, a fuse Intact or Blown, a transfer switch Normal, Emergency or Off.
  - Several objects can be edited at once: the panel shows the ratings, state, label and note they share, "Mixed" where they differ, and one edit goes to all of them in one undo step. Units are converted where kinds store them differently. Buttons narrow a mix down to one kind. The wires between the selected devices take a cable in the same place.
  - New ratings, empty until filled in and printed once they are: voltage and short-circuit level of a supply; rated current, short-time withstand and SCCR of a busbar; impedance and vector group of transformers, and the ratings of three-winding and auto-transformers; the IEC and the UL ratings of surge arresters (Ur, Uc, Up… and MCOV, VPR…); ratio, accuracy and burden of instrument transformers; kVA, voltage and power factor of generators; current and horsepower of motors, drives and soft starters; fuse class and breaking capacity; frame size of breakers; current, utilization category and NEMA size of contactors; rated current of load, DC, transfer and fuse switches and reclosers; coil voltage; overload setting.
  - A wire has a cable type and a cross-section (`Wire.params`), printed beside the line under its label.
  - On a drawing to ANSI one quantity is written the American way: `5.75%Z`, `500MVAsc`, `28A FLA`, `400AF`, `480V`. A rating that comes from one standard's own tests (Up or VPR, Uc or MCOV, Icw or SCCR, gG or class J, T2 or Type 2) keeps its mark whatever the drawing's standard is; the panel offers those of the drawing's standard and any that has a value. The rule is at `LibraryParamField.ansi`.
  - A cross-section keeps the unit it was entered in: `2` on an ANSI drawing is stored as `2 AWG`, `2 sets of 3#500` with kcmil, `95` on an IEC one as `95 mm²`. Where the unit is not certain (`100` on an ANSI drawing) none is added, there or anywhere else.
  - A field takes back what the drawing prints and any unit of the same quantity (`400AF`, `25000 A` in kA, `1.6 kA` or `1.6k` in A, `1/3` HP, `3P+N`). A number alone is in the unit beside the field, which does not change while the value is corrected and is not remembered from the last device. A value a thousand times off is asked about; a negative one or a power factor over 1 is refused.
  - Volts below 1 kV read and write as volts on ANSI drawings. A busbar in an existing drawing keeps its text until its voltage is entered again.
  - A label with new ratings, and the cable of a wire, get a place clear of wires and other text when they are entered (`Element.labelPlace`, `Wire.cablePlace`), and keep it beside their device or wire when anything is moved. The name of a wire never moves. Its cable always reads as belonging to its own wire: between close conductors it runs up along it, and it changes sides only when another conductor comes as near. All other labels stay where they are.
  - Existing drawings look and export as before. New params are declared `showOnCanvas: 'listed'` and print only where the object lists them in `labelParams`; every edit through the store keeps that list. A value an older file holds under such a name is shown in the panel with a button that puts it on the drawing. New exports: `wireParams`, `paramLines`.

## 0.51.0

### Minor Changes

- [#116](https://github.com/NovaShang/sldeditor/pull/116) [`e44481c`](https://github.com/NovaShang/sldeditor/commit/e44481c496725bed2fdc7ee4e6a5488322c6a327) Thanks [@NovaShang](https://github.com/NovaShang)! - Dragging and connecting
  - While something is dragged, everything that belongs to it moves with it in the same frame: name, pins, selection box, grips, markers and rings. The wires follow live and are the ones the release leaves, also where the drop connects pins, puts a device in line with a wire or joins a loose wire end.
  - A drag from a pin always pulls a wire and a drag from the rest of a device always moves it, whether or not the device is selected. The pin under the mouse swells and the cursor turns into a cross; over a device it is the move cursor. A click on a pin selects the device. On circuit diagrams a rail always gives a branch; a selected rail has a grip in the middle to move it by.
  - The ends of a selected wire have grips: drag one onto another pin, bus, joint or wire and the wire ends there, keeping its label and colour, in one undo step. Esc, or letting go where nothing can be joined, leaves it as it was. New store action `reconnectWire`.
  - After a symbol is dragged in from the library, the one picked before is no longer armed. The library stays open and the mouse works on the drawing as usual.
  - Wire previews are right-angled in every case, including the wires of a symbol being placed from a pin.
  - Tapping a coloured wire keeps the colour on both halves.
  - Routing around symbols takes about half the time. On drawings too big to route again within a frame, the wires of what is dragged are routed at every step and the others as soon as the pointer rests.
  - When the view pans or zooms under a pointer that holds something, it stays under the pointer: devices, buses, notes, wires, wire ends, selection boxes and shapes being drawn. Letting go changes nothing that was not seen before.
  - A wire, or an end of one, let go on a symbol beside its pins goes to the nearest free main pin, and the preview shows which. A bus, wire, joint or pin that is hit there comes first. PE, N and gate pins are taken from close by or by a wire of the same kind. On the device it comes from, or one it already feeds, it draws nothing.
  - On a phone the property sheet opens when all fingers have lifted, no longer over a device that is being dragged.
  - Pulling a wire on a large drawing keeps up with the pointer; wires that have to make room for it follow as soon as the pointer rests.

- [#116](https://github.com/NovaShang/sldeditor/pull/116) [`6c4d2ad`](https://github.com/NovaShang/sldeditor/commit/6c4d2ad20ee088ab5872c2feab636ef94d36d62d) Thanks [@NovaShang](https://github.com/NovaShang)! - Zooming, panning and the selection toolbar.
  - A mouse wheel zooms, a trackpad two-finger slide pans, a pinch zooms, and Ctrl or Cmd with the wheel zooms in smaller steps. One Ctrl + wheel notch used to jump to the maximum zoom; it is now 8 %, a plain notch 16 %, and zooming out is the exact reverse of zooming in. A slide keeps panning to the end of its momentum. A pinch follows the fingers one to one, and works in Safari on a Mac.
  - 100 % is now twice as large: a breaker is 30 x 92 px and a label 14 px. New drawings open at that size. Only the view and the zoom readout change; coordinates, files and exports do not.
  - The size grips of a selected symbol keep their size on screen and stay away while the symbol is small.
  - The selection toolbar is smaller, with the colours behind one button. It stands where it covers the least, clear of the pins, wires, labels and neighbours of the selection, upright between two feeders when that fits better, never under a panel, a popup or a bar of the page around it, and stays put while the pointer is on it. When a panel opens over it, it moves in the same frame; a modal dialog does not move it. The colour palette finds a place where all colours can be reached.
  - File > New brings the empty canvas back to 100 %.
  - Zooming a large drawing takes about half the time per frame.

## 0.50.0

### Minor Changes

- [#112](https://github.com/NovaShang/sldeditor/pull/112) [`90af73f`](https://github.com/NovaShang/sldeditor/commit/90af73f46717b2b30f4e817f21fffa9e1a4ea719) Thanks [@NovaShang](https://github.com/NovaShang)! - Nothing you draw or type gets lost.
  - A drag always ends where you let go, also over the floating toolbar, which now steps aside during any drag. Esc, a second finger, a right click or leaving the window cancel whatever is in progress (wire, move, resize, box select, busbar, label, shapes) and leave the drawing as it was. Stretching a busbar or a wire is one undo step.
  - Text notes, table cells and names keep what was typed however the edit ends: a click elsewhere, another tool, Esc, a closing page. In a note Enter is a new line and Ctrl/Cmd+Enter finishes. The ✕ button discards. A new note and its text are one undo step. Text in a panel field is saved when the page closes, too. Letters typed on after Enter has ended a name are not taken for shortcuts; a single tool key still acts.
  - Deleting a sheet asks whether the drawing on it stays or goes with it.
  - The label of a busbar can be selected, dragged, renamed with a double-click and reset like a device's (`Bus.labelOffset`); exports follow.
  - A busbar in an older drawing shows its label once its name or voltage is edited. A voltage already in the name ("10-kV", "0,4 кВ", "10千伏") is not printed twice.
  - "Restore previous drawing" keeps 30 drawings instead of 5 and names untitled ones by what is in them. Templates no longer take a place there.

  For hosts:
  - `buildExportSvg(model, { pdfText: true })` draws the signs the built-in PDF fonts lack (Δ, Ω, ≥, √, → …) as outlines, so such a page can stay vector with selectable text.
  - `setDiagram(diagram, { template: true })` marks a template; `isUntouchedTemplate()` tells whether it is still as it came.
  - `withBackupRoom(save)` retries a `localStorage` write, dropping the oldest previous drawings while there is no room.
  - `removeSheet(id, 'delete')` also deletes what is drawn on the sheet. `previewBus` and `previewWirePath` join `previewPlacement`.

- [#112](https://github.com/NovaShang/sldeditor/pull/112) [`5a936e6`](https://github.com/NovaShang/sldeditor/commit/5a936e6231efc1213362b7d2d49008dcfed2bb85) Thanks [@NovaShang](https://github.com/NovaShang)! - New automatic wires no longer run through symbols. A wire leaves its pin the way the pin faces, never back into its own symbol or along its outline, goes round devices, pins it is not joined to and other conductors, keeps a visible distance to symbols where there is room, and takes the side without a device name where there is a choice.

  Existing drawings open with every line where it was. The drawing check lists wires that cross a symbol or lie on another wire as notes, and "Re-route wires" draws them round in one undo step; a path drawn by hand is replaced only through that wire's own button. Wires of a device that is moved, turned, resized or replaced are routed the new way too.

  Format: `meta.wireRouting: 'around'` turns the routing on for a document and `route: 'plain'` on a wire keeps its old line. The editor writes both with the first edit that needs them, never on opening; older versions ignore them. New for hosts: `store.rerouteWires(ids)`, `findReroutable`, `keepWireRoutes` (for putting an older version back through `dispatch`), `HealthIssue.reroute` and the `wire-along` check.

  The wire you pull and the wires of a device you drag show the route they will have; a new wire that could only run across a symbol turns amber. With the wire tool, a press on a device starts at its nearest pin. Pulling a pin along its own wire no longer leaves an invisible joint.

## 0.49.0

### Minor Changes

- [#108](https://github.com/NovaShang/sldeditor/pull/108) [`7a2fbff`](https://github.com/NovaShang/sldeditor/commit/7a2fbff3cb1745ed237b49f3fa3c5517d654f396) Thanks [@NovaShang](https://github.com/NovaShang)! - Drawings that say what is electrically true, and print so they can be read.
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

- [#108](https://github.com/NovaShang/sldeditor/pull/108) [`13e9137`](https://github.com/NovaShang/sldeditor/commit/13e913781b8a28cdf05340ad2659d61b142df870) Thanks [@NovaShang](https://github.com/NovaShang)! - Drawing with a finger works for more than one symbol or wire.
  - Wire and Place stay in hand on phones until you press Done, on a strip above the toolbar that also names the symbol and lets you change it. The library and the property sheet stay out of the way meanwhile.
  - With the Pan or Select tool, a finger drag that starts on a pin draws a wire. It no longer moves the device; drag the middle of the device for that.
  - Tapping Place on a phone always opens the library. A symbol lands when the finger lifts, so pinching to zoom no longer leaves one behind, and pinching with the Wire tool no longer draws a stray wire.
  - Undo has its own button above the phone toolbar and on the property sheet.
  - Turning a phone or tablet fits the drawing again unless you have zoomed by hand. Fitting on an upright phone uses more of the width, and pins are hidden while the drawing is zoomed far out.
  - A phone on its side gets the property panel as a full-height column, a quick-start card that fits, and the toolbar beside the panel.
  - Larger touch targets on the selection toolbar and in the library, no keyboard shortcuts on touch screens, and separate icons for More and View.

## 0.48.0

### Minor Changes

- [#103](https://github.com/NovaShang/sldeditor/pull/103) [`eb66e7b`](https://github.com/NovaShang/sldeditor/commit/eb66e7bf830d0fc0bdd78f068ea5101ad5fd7650) Thanks [@NovaShang](https://github.com/NovaShang)! - A drawing is no longer lost when something else takes its place.
  - File > Open asks before it replaces a drawing, and New and Open both count buses, notes, tables and sheets, not only devices.
  - The last five replaced drawings are kept in the browser and can be brought back from the File menu.
  - Each browser tab keeps its own drawing across a reload. A tab saves only when its drawing changes, and a different drawing from another tab is kept before the shared draft is overwritten.
  - `setDiagram` forgets the open file, so saving after loading a template asks where to save instead of overwriting that file.
  - New API: `setDraftPersistence`, `stashDraft`, `listDraftBackups`, `restoreDraftBackup`, `hasDiagramContent`; `useFileActions` gains `listBackups`, `onRestore` and `labels.restore`.

- [#104](https://github.com/NovaShang/sldeditor/pull/104) [`1fe7c66`](https://github.com/NovaShang/sldeditor/commit/1fe7c667ff32a19985aa32c86b9cd86c80d0c25f) Thanks [@NovaShang](https://github.com/NovaShang)! - - Select all (Ctrl/Cmd+A and the canvas menu) selects everything drawn: buses, junctions, notes, frames and tables as well as devices, so copy, paste and delete after it are complete.
  - Numeric fields read a comma as the decimal mark in every language and browser: `7,4` is 7.4 and `0,4` kV is 0.4 kV. `1.250,5` is 1250.5. Text that could mean two values, such as `1,250`, is not guessed: like anything that is not a number it stays in the box, marked, with a line that says what to write, and the drawing keeps the old value.
  - The quick-start card no longer covers a drawing. It shows on a blank canvas only and leaves as soon as something is drawn or loaded. `useOnboarding` is unchanged; `reset()` still brings the card back.
  - `data-ole-occludes`, the attribute that keeps fits clear of a side panel, is now documented for host panels, and an empty canvas is centred beside the panel too.
  - Symbol search knows the everyday trade words of all 11 languages, lists partial matches of longer queries below the full ones, and says when a symbol exists only in the other drawing type, with a button to switch.

## 0.47.1

### Patch Changes

- [#100](https://github.com/NovaShang/sldeditor/pull/100) [`1135175`](https://github.com/NovaShang/sldeditor/commit/1135175e4b75fa4e1acaf5615930d4fa326641ca) Thanks [@NovaShang](https://github.com/NovaShang)! - Text notes and element names can be edited in part. Opening the editor no longer selects the whole text (the first keystroke used to replace all of it): the caret goes where you clicked the text, or to the end. Clicks, drags and double-clicks inside an open editor now move the caret and select text instead of being taken by the canvas tools, a long-press or right-click inside it no longer opens the canvas menu, and the editors accept taps on iOS. Enter that picks an IME candidate no longer commits a note.

## 0.47.0

### Minor Changes

- [#99](https://github.com/NovaShang/sldeditor/pull/99) [`7d40b04`](https://github.com/NovaShang/sldeditor/commit/7d40b041c4e9e0df31fa9f429e9659de116fd502) Thanks [@NovaShang](https://github.com/NovaShang)! - Colour palette: add `violet` and `pink`, and offer the IEC 60445 conductor colours `brown` and `green-yellow` in the colour pickers on every diagram type (they were only reachable through the circuit-diagram conductor presets). A green-yellow wire or rail is drawn green with yellow stripes on the canvas and in SVG/PNG/PDF export, and as a green polyline plus yellow (ACI 2) dash lines in DXF; green-yellow symbols, annotations and text are plain green. The picker swatches show green-yellow as green and yellow halves, and the floating toolbar lays the ten swatches out in two rows.

- [#98](https://github.com/NovaShang/sldeditor/pull/98) [`296a008`](https://github.com/NovaShang/sldeditor/commit/296a008a6ed8fd1bf6cdf949a941adf461ac2825) Thanks [@NovaShang](https://github.com/NovaShang)! - PE and N connection points on the symbols where earthing and the neutral get wired: inverter, bidirectional converter (PCS), distribution board, EV charger, generic load, UPS, generator and genset get `t_pe` + `t_n`; PV module, MPPT, DC combiner and socket outlet get `t_pe`; energy meter and two-winding transformer (LV star point) get `t_n`. They live in a new `LibraryEntry.auxTerminals` list (each with `role: 'pe' | 'n'` and a `PE` / `N` designation), sit on the symbol's own outline — PE on the right facing east, N on the left facing west — draw nothing, and only appear once wired, so existing drawings are unchanged. Auto-layout ignores PE/N nets; the drawing check keeps them out of the supply walk, voltage zones and load totals (a board wired only by its N is still "not connected"); SVG/PDF/DXF export them as ordinary wires; circuit diagrams print the designation once the pin is wired. New exports `allTerminals(entry)` and `terminalRole(entry, pin)`; `TerminalGeometry.role` marks the pins in the compiled model.

## 0.46.2

### Patch Changes

- [#96](https://github.com/NovaShang/sldeditor/pull/96) [`bb30ca5`](https://github.com/NovaShang/sldeditor/commit/bb30ca569ca3163cad42e71b20cdea506297452b) Thanks [@NovaShang](https://github.com/NovaShang)! - DXF text keeps ×, ², Cyrillic, Greek, accented, Hebrew/Arabic and CJK characters: the file now declares a STANDARD text style on a TrueType font (and a CJK style for Han/kana text) instead of leaving readers on `txt.shx`, which drew them as "?". The drawing check no longer reports a protective-earth network (PE bar, PE continuations, bonding tied to an earth electrode or named as earth) as unsupplied; loads wired only to earth are still flagged. Single-letter tool hotkeys now cancel the browser default, so Firefox's find-as-you-type no longer opens on the same keystroke.

## 0.46.1

### Patch Changes

- [#94](https://github.com/NovaShang/sldeditor/pull/94) [`f199830`](https://github.com/NovaShang/sldeditor/commit/f199830fd64f9091f8c12a5834ce6bea65af60ed) Thanks [@NovaShang](https://github.com/NovaShang)! - Fit drawing to sheet now frames the drawing's full ink — device labels at the label size the fit settles on, wires, wire labels and annotations — and keeps a 3 mm paper margin (`FIT_MARGIN_MM`) inside the drawing area, so the outermost busbar or label no longer touches or crosses the frame. `fillScale` and `fitBoxToSheet` take an optional margin in mm.

## 0.46.0

### Minor Changes

- [#92](https://github.com/NovaShang/sldeditor/pull/92) [`f329d12`](https://github.com/NovaShang/sldeditor/commit/f329d12cbfd292bb554c9c0cbf3fecb61ffc883f) Thanks [@NovaShang](https://github.com/NovaShang)! - Fit drawing to sheet. The sheet inspector's fit button now sizes the frame so the drawing fills the sheet's drawing area at the exact ratio, instead of rounding up to the next "nice" enlargement (which could print everything up to ~20 % smaller than the paper allows). A drawing smaller than the paper now gets a frame smaller than the paper (`SHEET_SCALE_MIN` is 0.5, shown as "2 : 1"), so it prints larger instead of sitting in a corner. With a single sheet, the whole drawing is fitted, so parts left outside the frame are pulled in.

  New store action `fitDrawingToSheet(id, { paper?, orientation?: 'landscape' | 'portrait' | 'auto', labels? })`: one undo entry; `'auto'` picks the orientation the drawing prints larger on; `labels` raises `meta.labelFontSize` when labels would print under 1.8 mm (never lowers it). New model helpers: `fillScale`, `fitBoxToSheet`, `legibleLabelFont`, type `SheetFit`. `fitSheet` is unchanged.

## 0.45.0

### Minor Changes

- [#90](https://github.com/NovaShang/sldeditor/pull/90) [`29d1018`](https://github.com/NovaShang/sldeditor/commit/29d1018bb1efe6a5217acd306c09051d4c9679f7) Thanks [@NovaShang](https://github.com/NovaShang)! - Add `setFileSaver()`: a replaceable hook for how files leave the editor. Every editor-side save — SVG, PNG, DXF, and the JSON fallback of `saveDiagram` — now goes through one saver, `(blob, filename, mime) => Promise<void> | void`, which defaults to the existing `<a download>` click. Hosts that run where a download does nothing (mobile WebViews, native shells) or that prefer the system share sheet can replace it once. Also exported: `getFileSaver`, `saveFile`, `anchorDownload`, and the `FileSaver` type. The default download now revokes its object URL after a short delay instead of in the same tick.

## 0.44.0

### Minor Changes

- [#88](https://github.com/NovaShang/sldeditor/pull/88) [`b82c640`](https://github.com/NovaShang/sldeditor/commit/b82c6405c2a73c8ca609fd87873e96227e3eee3c) Thanks [@NovaShang](https://github.com/NovaShang)! - Phones and tablets:
  - The property panel is a bottom sheet on phone-width editors (and in any editor too narrow for the floating column): at most half the height, collapsible by its handle or chevron, closed with ✕. It sits above the on-screen keyboard while one of its fields is focused, and the canvas pans so the selection stays visible above it. The selection toolbar stays clear of it.
  - On a coarse pointer: text fields, selects and text areas are 16px (iOS no longer zooms the page when one takes focus), menu rows are 44px tall, the panel's colour swatches, steppers and segmented choices are finger-sized, and the quick-start card's close button has a 44px target.
  - Touch wording on a coarse pointer for the quick-start card and the tool hints ("tap", "pinch to zoom", no "right-click" or "library on the left"), in all 11 languages.
  - New `menuItems` prop: host entries for the phone bottom bar's More (⋯) menu. While that bar shows it carries `data-ole-unified-bar`, so a host can fold its own floating buttons into the menu.

## 0.43.0

### Minor Changes

- [#86](https://github.com/NovaShang/sldeditor/pull/86) [`eda3b33`](https://github.com/NovaShang/sldeditor/commit/eda3b33c1061ef8af09c7f9270f937b7bb5c7478) Thanks [@NovaShang](https://github.com/NovaShang)! - Touch and phone fixes:
  - Two-finger pinch now zooms around the fingers' midpoint and pans with them. A second finger still cancels the one-finger gesture in progress, and lifting one finger no longer moves the view; the remaining finger keeps panning.
  - Box select on touch: on empty canvas, hold one finger still for 400 ms (a ring appears), then drag to draw the selection box. Dragging straight away still pans, and holding still for 700 ms still opens the context menu.
  - Popover menus (view, more, drawing tools, file, export) stay inside the window on short screens: they flip to the side with more room, cap their height and scroll, and slide back from a side edge. While a bottom-bar menu is open the bar sits above floating host chrome. The context menu scrolls when it is taller than the screen.
  - The selection toolbar is clamped inside the window, so rotate / mirror are never off-screen for a selection near an edge.
  - Keyboard shortcuts are hidden in the context menu and tool menus on coarse pointers.
  - On coarse pointers the wire tool snaps to a pin within 28 screen px (was 14) and taps a wire within 22 px (was 16); revealed pins are drawn at least 6 screen px across. Mouse behaviour is unchanged.

## 0.42.3

### Patch Changes

- [#84](https://github.com/NovaShang/sldeditor/pull/84) [`92e494c`](https://github.com/NovaShang/sldeditor/commit/92e494c77569b817b6a47a01aa003b5ccabbace6) Thanks [@NovaShang](https://github.com/NovaShang)! - A `layout` entry for something that is not an element (a device removed without its placement, a bus position written into `layout`) no longer sticks as error E004 on every compile: the editor drops such entries when a document is loaded and after every dispatch. New export `pruneStaleLayout` for hosts that edit documents outside the store.

## 0.42.2

### Patch Changes

- [#82](https://github.com/NovaShang/sldeditor/pull/82) [`2278bc6`](https://github.com/NovaShang/sldeditor/commit/2278bc69d8d6819c97b1efcb321d4404a731cbf6) Thanks [@NovaShang](https://github.com/NovaShang)! - Close an open size-grip gesture when another edit lands (or on undo/redo, or when the grip unmounts mid-drag), so a single undo can no longer roll back every edit made since the drag began.

## 0.42.1

### Patch Changes

- [#80](https://github.com/NovaShang/sldeditor/pull/80) [`11c2722`](https://github.com/NovaShang/sldeditor/commit/11c2722c11f2c69252d550c7b520e46788d5a278) Thanks [@NovaShang](https://github.com/NovaShang)! - Auto-layout: the symbol-overlap resolver no longer takes tens of seconds to minutes on large auto-placed drawings (~100+ devices). It now caches symbol boxes and pair splits, rescans only the pairs a shift can have changed, and fast-forwards branches that ping-pong until the pass cap, arriving at exactly the same shifts as before. Layouts are unchanged.

## 0.42.0

### Minor Changes

- [#78](https://github.com/NovaShang/sldeditor/pull/78) [`5a18c17`](https://github.com/NovaShang/sldeditor/commit/5a18c17f4d1d83dfc3900e62ff5778cd8bcc8381) Thanks [@NovaShang](https://github.com/NovaShang)! - Phone-width bottom bar and host-toolbar File menu.
  - **The unified bottom bar fits narrow phones.** Below about 480 px the bar was wider than the editor and ran off both edges, so the outline toggle and the View menu could not be reached. It never scrolls; instead, as the editor narrows, the outline toggle and then the Junction tool fold into More, then the buttons narrow, and only then do the labels go. Everything folded stays one tap away in More, and while the folded Junction tool is held, More lights up wearing its icon. New pure helper `denseBarFit` (in `hooks/bottom-bar`) does the arithmetic.
  - **`FileMenu` renders correctly in a host toolbar.** The library stylesheet is scoped under `.ole-root`, and a `FileMenu` mounted outside the editor got none of it: its icon fell back to lucide's 24 px default in the page's text colour. It now carries its own `ole-root ole-inline` scope (`display: contents`, so it adds no box).
  - **New `useFileActions` / `useFileShortcuts`** for hosts that draw the File menu in their own design system: the same New / Open / Save / Save As actions with labels in the editor's locale, and the ⌘O / ⌘S / ⌘⇧S shortcuts.

## 0.41.0

### Minor Changes

- [#76](https://github.com/NovaShang/sldeditor/pull/76) [`7d902d6`](https://github.com/NovaShang/sldeditor/commit/7d902d6e29881ae74c107819c0d8788e6980bf1e) Thanks [@NovaShang](https://github.com/NovaShang)! - Inverters get a rated power, and hosts can read where element labels are drawn.
  - `inverter` has a `Prated` param (rated AC output, stored in MW, shown on the label): `0.005` prints `5kW`, `2.5` prints `2.5MW`, and the property panel takes it in W / kW / MW or with a typed unit. It is a new key, so anything a drawing already keeps in an inverter's params — under any name, `P` included — renders exactly as before.
  - `elementLabelBoxes(model, { labelMode, labelFontSize, sheets })` returns each element label's world rectangle, placed exactly as the canvas and exporters place it, with full-width CJK characters measured at one em. For hosts checking labels for collisions.

## 0.40.0

### Minor Changes

- [#74](https://github.com/NovaShang/sldeditor/pull/74) [`8fde426`](https://github.com/NovaShang/sldeditor/commit/8fde426ef997ab46cd6b20fcb7337d9cc1dab552) Thanks [@NovaShang](https://github.com/NovaShang)! - `FileMenu` takes an `iconOnly` prop: the trigger drops its visible label (kept as the accessible name and tooltip) so a host toolbar that runs out of width on a phone can collapse it like its own buttons.

## 0.39.1

### Patch Changes

- [#72](https://github.com/NovaShang/sldeditor/pull/72) [`27f9cf6`](https://github.com/NovaShang/sldeditor/commit/27f9cf6003930eba12b6e75bd888814f2cd3f22a) Thanks [@NovaShang](https://github.com/NovaShang)! - Enclosure name tags export with `font-weight="bold"` instead of `600`, so SVG-to-PDF converters keep them in the sans-serif face instead of falling back to a serif one.

## 0.39.0

### Minor Changes

- [#70](https://github.com/NovaShang/sldeditor/pull/70) [`365ebae`](https://github.com/NovaShang/sldeditor/commit/365ebaee2a099c5cd47ff0d03200ab7b683b2c76) Thanks [@NovaShang](https://github.com/NovaShang)! - Enclosures, wire-crossing hops, and wrapped cable labels.
  - **Enclosure** (`annotations[].type: 'enclosure'`, tool `E`, in the Draw menu): a dashed frame around a panel, cabinet or junction box with a name / designation tag ("=+A1") drawn just above its top-left corner. It is selectable, resizable and recolourable like a rect. Dragging it moves only the frame; **Alt-dragging** carries everything inside it (devices, buses, junctions, annotations) in one undo step. Containment is geometric at drag time — nothing is stored, so nothing goes stale. A marquee catches an enclosure only when it covers it whole. Renders on the canvas and in SVG/PNG export, and to its own `ENCLOSURES` layer in DXF (declared only when a drawing has one). Localised in all 11 locales.
  - **Wire-crossing hops** (`meta.wireHops`): where two wires cross without connecting, one draws a small arc over the other — the vertical one at a horizontal/vertical crossing, otherwise the later wire. Junction dots, tees and shared endpoints never hop. Canvas and every export draw the same sampled geometry (`WireRender.drawn`). Absent = the previous look, so existing drawings are unchanged; File → New starts with hops on; toggle under View → Wire crossings. The crossing scan is now sort-based instead of all-pairs (≈20× faster on a 1,000-wire drawing), which also speeds up the legacy crossing break on the canvas.
  - **Long wire labels**: a label on a vertical run that would reach the next wire to its right (parallel feeders) wraps at word boundaries to fit the gap, on the canvas and in SVG and DXF. Labels that already fit are byte-identical.

## 0.38.0

### Minor Changes

- [#67](https://github.com/NovaShang/sldeditor/pull/67) [`44b1f67`](https://github.com/NovaShang/sldeditor/commit/44b1f675e90ac672b4865d5f32a8a17ada2fbaa9) Thanks [@NovaShang](https://github.com/NovaShang)! - Control-circuit symbols and editable title-block fields.
  - New symbols, converted from QElectroTech elements: solenoid valve (A1/A2, tag -MB), photocell / light-operated switch (13-14, tag -B), changeover contact (11-12-14; "add contact" offers it, so a DPDT relay is a coil plus two changeovers numbered 11-12-14 / 21-22-24), 2-pole contactor main contacts (1-2, 3-4, tag -KM), and PLC digital input / output cards with 8 channels each (L+, L-, I0.0…I0.7 / Q0.0…Q0.7, tag -K). Larger PLCs are several cards with the same tag; the next byte's addresses are set per card under Pin numbers. Search keywords in every UI language.
  - Title block: `meta.titleBlock.labels` renames a field and `meta.titleBlock.hidden` leaves it out, on every sheet, in the canvas and in SVG / PNG / PDF / DXF exports. A field whose row partner is hidden takes the whole row; a row with both hidden is dropped. The sheet inspector has a "Title-block fields" section for both. Documents without these settings render exactly as before.
  - New exports: `TITLE_BLOCK_FIELDS`, `TitleBlockField`, `isTitleBlockField`, `normalizeTitleBlockFields`.

- [#68](https://github.com/NovaShang/sldeditor/pull/68) [`dc0eda9`](https://github.com/NovaShang/sldeditor/commit/dc0eda983b2387adb438dacfd30d3c8e1c3659c3) Thanks [@NovaShang](https://github.com/NovaShang)! - Right-to-left layout and item provenance.
  - **RTL:** under `dir="rtl"` the editor chrome now mirrors — the library panel, outline, bottom toolbar row, properties panel, view toolbar, health panel and menus anchor with logical start/end instead of physical left/right. The drawing itself never mirrors (the canvas SVG is pinned to `direction: ltr`), so the canvas matches the exports in every language. Hosts can reserve room with the new logical `--ole-start-inset` / `--ole-end-inset`; the existing `--ole-left-inset` / `--ole-right-inset` keep working and stay physical. The Arabic, Persian and Hebrew place-tool hints no longer say the library is "on the left".
  - **Provenance:** elements, buses, junctions, wires and annotations accept an optional `by?: 'ai'` field (`Provenance` type) recording that an AI assistant created them; absent means the user. It survives save/load, is kept by edits, dropped from copies the user pastes, and never rendered or exported to SVG/PNG/PDF/DXF.

## 0.37.0

### Minor Changes

- [#65](https://github.com/NovaShang/sldeditor/pull/65) [`ff6b8b5`](https://github.com/NovaShang/sldeditor/commit/ff6b8b55d74a8124edb215b46828e77c57e88607) Thanks [@NovaShang](https://github.com/NovaShang)! - `onToolUse` now also reports the circuit gestures that are not palette tools, each time one completes: `add_contact` (a contact placed via "Add contact"), `quick_insert` (a pick placed from the `/` palette), `insert_on_wire` (a symbol dropped into a conductor), `rail_branch` (a conductor pulled out of a rail) and `rail_hang` (a symbol placed under a rail and wired to it). These events carry `kind: 'gesture'`; tool activations are unchanged. Opening a menu or starting a drag reports nothing.

  Power ratings read in the unit that fits: a value below 1 in MW / MVA / Mvar is labelled in kW / kVA / kvar (or W / VA / var), so a 0.006 MW load prints `6kW`. Stored values and their units are unchanged, ratings of 1 and above print as before, and the property panel takes a rating in any unit of its family (unit picker, or a typed suffix such as `6 kW`). `formatParamValue`, `parsePowerInput`, `convertPower`, `displayPowerUnit` and `powerUnitChoices` are exported for hosts.

  Text inside a symbol turned 180° (or turned 180° and mirrored) is drawn upright, in the box the turned symbol gives it — on the canvas and in SVG / PNG / PDF and DXF exports. 90° and 270° keep reading from the side.

## 0.36.2

### Patch Changes

- [#63](https://github.com/NovaShang/sldeditor/pull/63) [`5870a6a`](https://github.com/NovaShang/sldeditor/commit/5870a6a64212ced0ea9192ea9e4536267aa0e9f5) Thanks [@NovaShang](https://github.com/NovaShang)! - Releases are now published from GitHub Actions through npm trusted publishing, with provenance attached. No code changes.

## 0.36.1

### Patch Changes

- [#58](https://github.com/NovaShang/sldeditor/pull/58) [`27fc8c0`](https://github.com/NovaShang/sldeditor/commit/27fc8c0be8fe2494829cb8e8e00887df7c20b1c3) Thanks [@NovaShang](https://github.com/NovaShang)! - Circuit diagrams: deleting a device only closes the conductor back up when the device sat in line (contacts, push-buttons, switches, fuses, breakers, overload elements, terminals; new `series` library flag). Deleting a lamp, coil, motor or other load now leaves the rung open instead of drawing a wire straight from the supply to the return, and a switch between two different named potentials (rail L and rail N, conductors L1 and L2) is never healed into a short.

  A branch pulled out of a vertical rail now leaves it sideways from the pressed point, so the tap stays where you pressed, and the drag preview shows the same route the release stores.

## 0.36.0

### Minor Changes

- [#56](https://github.com/NovaShang/sldeditor/pull/56) [`56baf7b`](https://github.com/NovaShang/sldeditor/commit/56baf7b5ab337dc688aebd1d4676d6ab6c334afe) Thanks [@NovaShang](https://github.com/NovaShang)! - Drop a symbol on a wire to put it in line, and branch straight out of a rail.
  - **Drop on wire = insert.** Placing a symbol (place tool click, palette drag-and-drop) or dragging a loose, unconnected device onto a straight run of wire cuts the wire and connects the symbol in series, turned to lie along the run. A multi-pole device dropped across parallel phase conductors at its pole pitch goes into each of them. The ghost lights up the conductor(s) that will be cut and marks the cut points. Both halves keep the wire's label and colour; a hand-drawn route keeps its shape. Works on single-line and circuit diagrams.
  - **Delete heals (circuit diagrams).** Deleting a device that sits in series closes each conductor back up through its poles, in the same undo step.
  - **Branch from a rail (circuit diagrams).** In the select tool, pressing an unselected rail and dragging pulls a wire out of it, with the tap where you pressed; a click still selects the rail, and a selected rail drags as before.
  - **Hang from a rail (circuit diagrams).** A symbol placed below a rail (within reach, nothing in between) gets its top pin wired to the rail; a multi-pole device under L1/L2/L3 taps one phase per pole. The ghost previews the taps.
  - `connectWire` takes an optional route for the new wire.

## 0.35.0

### Minor Changes

- [#54](https://github.com/NovaShang/sldeditor/pull/54) [`7ed638c`](https://github.com/NovaShang/sldeditor/commit/7ed638cfe099c4347b72bba4265f4f73ea6de7f6) Thanks [@NovaShang](https://github.com/NovaShang)! - Circuit diagrams: "Add contact" and cursor quick-insert.
  - **Add contact** — select a coil, contactor or timer (or one of its contacts) and press **C**, use the new toolbar button, the right-click menu or the property panel: pick NO / NC (timers also on-/off-delay NO/NC; a -KM without main contacts also its 3-pole main contacts) and click to place. The new contact carries the device tag and the device's next free terminal numbers per IEC 60947-5-1 / EN 50005 (13-14, 21-22, 33-34, 41-42…; a timer's 55-56 / 67-68 first). Placing works like any place-tool click, including onto a pin.
  - **Typing a tag numbers the contact** — renaming a contact to an existing device's tag (e.g. `-KM1`) gives it that device's next free terminal numbers when its own are already taken there.
  - **Contacts of a device** — the property panel lists every piece carrying the selected device's tag with its terminal numbers; click one to jump to it.
  - **Quick insert** — press **/** over the canvas (or "Insert symbol…" in the right-click menu on empty canvas) to search the library right at the cursor: every word in any order, synonyms, the drawing type's symbols only. ↑/↓ and Enter place the pick at that spot with the usual snapping and pole magnet, or wired to the pin under the cursor. Localised in all editor languages.

## 0.34.0

### Minor Changes

- [#52](https://github.com/NovaShang/sldeditor/pull/52) [`26e27a6`](https://github.com/NovaShang/sldeditor/commit/26e27a604608bbf3229b8ad712a59d8797fc22f7) Thanks [@NovaShang](https://github.com/NovaShang)! - Symbol text stays readable, and hosts can see drawing-tool use.
  - Mirrored symbols no longer render their own text backwards (e.g. the "V" of a voltmeter, or any text in a document-defined symbol). Each `<text>` is counter-flipped about its anchor with its alignment swapped, on the canvas and in SVG/PNG export; DXF writes the text forwards with mirrored justification instead of the "backward" flag.
  - Text inside document-defined symbols (`customKinds`) is normalised for print: solid fill, no stroke, explicit font family and size. Text inherited `fill="none"` + `stroke` from a wrapping group printed as unreadable outlines in PDF/PNG, and an unsized text rendered at different sizes on canvas, in export and in DXF.
  - DXF export now descends into plain (untransformed) `<g>` groups in a symbol, and honours inherited `font-size` / `text-anchor`.
  - New `onToolUse?: (e: ToolUseEvent) => void` prop on `OneLineEditor`: called once each time the user switches to a drawing tool (wire, busbar, place, junction, text, rect, ellipse, line, table) with `{ tool, diagramType }`. `select`/`pan` and read-only mode are not reported.

## 0.33.1

### Patch Changes

- [`68e59cb`](https://github.com/NovaShang/sldeditor/commit/68e59cbac915dda91227c1b63e46870968677fd8) Thanks [@NovaShang](https://github.com/NovaShang)! - Placing and wiring multi-pole devices, and a few snapping fixes:
  - Placing a device from a pin of a multi-pole device now connects the matching pole (breaker 2 → contactor 1, 4 → 3, 6 → 5) instead of whichever pole sat nearest the cursor, lines the new device up so the conductor runs straight, and wires every matching pole pair in one step (one undo). Works from any outgoing pin, by tap or drag; the ghost previews every conductor. Single-pole chaining is unchanged.
  - A multi-pole device placed by clicking (or dropped from the library) just below or above another one snaps sideways — by up to one pole — so the poles line up, instead of landing one pole off.
  - Releasing a wire a few pixels off a pin, junction or bus now connects to it rather than creating a loose junction next to it. Releasing in open space still drops a junction.
  - Tapping a junction at the end of a horizontal run places the device hanging downward (and continues a vertical run straight on) instead of standing it on its head.
  - Fit view no longer zooms past 200% on a tiny drawing, and keeps the drawing clear of the bottom toolbar row and its hint.

- [`3a72ef7`](https://github.com/NovaShang/sldeditor/commit/3a72ef77f3ed669dffef09350dbaa53f29a3c151) Thanks [@NovaShang](https://github.com/NovaShang)! - Circuit diagrams: supply rails, library search and device tags
  - Supply rails can be drawn again on circuit diagrams: the busbar tool is back there as the **Rail** tool (hotkey B), with its own icon and hint, and the quick-start card teaches rails instead of busbars. A selected rail is titled "Supply rail", and one click on L1, L2, L3, N, PE, L, +24V or 0V names and colours it together. Wire and place hints say "rail" too. Single-line diagrams are unchanged ("Busbar").
  - Library search matches every word in any order ("push button", "contactor coil"), knows the everyday words for symbols ("lamp", "timer", "coil", "E-stop", "MCB", "overload", "terminal", in several languages), ranks name matches first, ignores accents, also matches English names in any UI language, and only lists symbols that belong in the current drawing type.
  - Devices placed on a circuit diagram get the next free IEC 81346 tag of their letter code (-Q1, -F2, -KM1, -K1, -KT1, -S3, -H1, -M1, -X2, -T1, -G1…) instead of names like "breaker-3p1". Contacts keep their old naming (their tag is their operator's).
  - The hint above the bottom toolbar no longer swallows drags onto pins underneath it.

- [`1c448f7`](https://github.com/NovaShang/sldeditor/commit/1c448f796667fd89bab5fa313856d5b4a8595240) Thanks [@NovaShang](https://github.com/NovaShang)! - Typing names no longer loses text or triggers shortcuts:
  - A name or value typed in the property panel is kept when you click the canvas to finish (it used to be thrown away), and is saved to the element you were editing even when the click selects another one.
  - Selecting another element no longer shows the previous element's half-typed text in its Name box (the "KM1↵KM1" carry-over).
  - The Name field and the on-canvas name editor (double-click a device): Enter finishes, Shift+Enter starts a second line, Escape cancels, clicking anywhere else saves. Clicking inside the on-canvas editor moves the caret instead of closing it.
  - Thin symbols such as contacts are easier to hit: every device is at least 24 px wide to the pointer at normal zoom, so a double-click to rename no longer misses and sends the typed name to the M / R / Backspace shortcuts. Symbols look exactly the same.
  - Single-key shortcuts stay inert while any text field or on-canvas editor is in use, including during IME composition.
  - Esc returns from the hand (pan) tool to the select tool.

## 0.33.0

### Minor Changes

- [`68e7610`](https://github.com/NovaShang/sldeditor/commit/68e76100c965e2fb95d4f0a81f0ca96ab2accbf1) Thanks [@NovaShang](https://github.com/NovaShang)! - Bottom toolbar row never overlaps any more, and circuit-diagram rails draw as conductors.
  - The outline tab, the main toolbar and the view toolbar now report their measured widths, and the row picks how far to collapse from what actually fits (labels → icons → one unified bar) instead of fixed width breakpoints. Between roughly 1000 and 1300 px the view toolbar used to cover Undo / Redo / Layout, and longer labels (German, Russian) collided earlier still. The main toolbar stays dead centre whenever it can; it drops its labels before it slides aside.
  - Circuit diagrams: no Busbar tool (button and `B` shortcut hidden, the quick-start busbar tip too; an active busbar tool drops back to Select). Buses on a circuit diagram are supply rails and draw at conductor weight instead of busbar weight, on the canvas and in SVG/PNG/PDF; a green-yellow rail gets PE stripes everywhere, DXF included.

## 0.32.0

### Minor Changes

- [`aee1ce5`](https://github.com/NovaShang/sldeditor/commit/aee1ce531b913ee2c8594602cdd235154f53d42b) Thanks [@NovaShang](https://github.com/NovaShang)! - Circuit diagrams. A document can now be a single-line diagram or an IEC circuit diagram (`meta.diagramType: 'circuit'`), switched from the view settings.
  - On circuit diagrams, pin designations (A1/A2, 13/14, 95/96, 1/3/5 → 2/4/6, U/V/W …) appear next to every terminal, solder dots mark every T at a pin or bus tap, and the toolbar offers **Number wires** (wire numbers by potential) in place of auto-layout.
  - 16 new symbols: 3-phase supply, 3-pole breaker / motor-protection breaker / fuse / switch-disconnector / contactor main poles / overload relay, 3-phase motor, 4-pole RCD, 1P+N MCB, terminal block, stop push-button, emergency stop, NC limit switch, overload auxiliary contacts. Existing coils, contacts, push-buttons and lamps carry IEC pin designations.
  - Wire inspector: one-click conductor presets L1 / L2 / L3 / N / PE (IEC 60445 colours; PE drawn green-yellow). Element properties: editable pin numbers per instance.
  - Health checks follow the drawing type: circuit diagrams check contacts against their coils by device tag instead of supply and loads.
  - `indicator-light` now has proper leads: its lower terminal moved from the circle's edge to the end of the lead (20 units lower), so wires attached to it re-route slightly.

  Single-line diagrams render and export exactly as before.

## 0.31.1

### Patch Changes

- [`7db5869`](https://github.com/NovaShang/sldeditor/commit/7db5869b8bd5835d4ecf439bf8ab85cbd1fcf03e) Thanks [@NovaShang](https://github.com/NovaShang)! - DXF export: labels in any language now open correctly in AutoCAD. Non-ASCII characters (Cyrillic, accented letters, Δ, Chinese) are written as `\U+XXXX` escapes under a declared code page instead of raw UTF-8, which R12 readers decoded as mojibake.

## 0.31.0

### Minor Changes

- [`8e4092e`](https://github.com/NovaShang/sldeditor/commit/8e4092e638faf049e80fea77ac9c71787e2ca64a) Thanks [@NovaShang](https://github.com/NovaShang)! - Drawing sheets (`diagram.sheets`): paper-sized frames (A4–A1, landscape/portrait) with a title block, side by side on one canvas.
  - Each sheet draws its border, inner border and title block from one shared layout (`sheetPrimitives`), so the canvas and every export agree. Shared title-block fields (project, client, designer, checker) live in `meta.titleBlock`; per-sheet fields (title, number, date, scale) live on the sheet; "sheet n of N" is automatic.
  - A drawing bigger than the paper enlarges the FRAME (`sheet.scale`, nice steps up to 1:20) rather than moving or shrinking the drawing; the export prints it back at paper size. The inspector shows the printed label height (warning below 1.8 mm) with a one-click "enlarge labels for print", and exports keep printed lines at ≥ 0.25 mm.
  - Click a sheet's border or title block to select it; dragging moves the sheet and everything on it in one undo step; Delete removes it (contents stay). Marquee never picks sheets.
  - Store actions: `addSheet`, `updateSheet`, `removeSheet`, `reorderSheet`, `moveSheet`, `fitSheet`, `enlargeLabelsForPrint`, `updateTitleBlock`, `setSelectedSheet`.
  - Export: `buildExportSvg` / `buildExportDxf` draw sheets and accept `region` (one sheet) and `minStrokeWidth`; helpers `sheetExportOptions`, `sheetExportRegion`, `sheetMinStroke`.
  - Off-page connectors without a `target` show their partner's sheet ("→ 2/3").
  - SmartSLD's old three-annotation frame (`frame_border` / `frame_inner` / `frame_title`) migrates to sheet 1 on load, unchanged in place, with its typed fields.
  - `<OneLineEditor onExportSheet>` host callback; `fitToWorldRect`; `sheetFieldLabels` / `sheetOfText`; `--ole-right-panel-reserve` CSS variable for hosts with floating corner buttons.

## 0.30.0

### Minor Changes

- [`9c00098`](https://github.com/NovaShang/sldeditor/commit/9c000988ee37051ad66b3596db783a374636b745) Thanks [@NovaShang](https://github.com/NovaShang)! - Drawing check polish, from a usability walkthrough:
  - Portaled overlays (hover label, tooltips) no longer stretch over the whole page: they mount inside a zero-size `.ole-root.ole-portal` wrapper, so their own utilities apply.
  - A wire end that only looks joined gets a one-click **Connect** in the panel (`mergeJunctionInto`), and dropping a lone junction on a pin, bus or joint connects it there.
  - The checks panel is opaque, stays open while the user edits (`UpwardPopover` `persistent`), has a close button, moves left of the properties panel, and fit/centre keep content out from under it (`data-ole-occludes`).
  - Messages name devices by name and type, list the unsupplied devices, and say which bus an unwired device is touching. Notes get a hollow dot while the panel is open; the picked issue gets a ring.
  - Load totals show kW, kVA and A; transformers in parallel share the load by rating (`LoadSummary.parallelWith`); "no ratings yet" instead of 0 %.
  - The intro waits for a pause, never shows over the quick-start card, and only counts as seen once acknowledged.
  - Unset numbers show empty with a "default" placeholder; MW fields show the kW value; labels wrap.
  - `useOnboarding` is exported, with a session-only `hide()`.
  - New `HealthEvent` type `fix`. Missing `cat.control` / `cat.passive` labels; the zh library falls back to the JSON's Chinese, never to English.

## 0.29.0

### Minor Changes

- [`2e251e9`](https://github.com/NovaShang/sldeditor/commit/2e251e90495710f49f6e8e6265f1a906a69e8641) Thanks [@NovaShang](https://github.com/NovaShang)! - Drawing health check. The editor now reads the topology the drawing already has and shows what a picture cannot: devices and buses with no wire, wires that end on a terminal or busbar without being joined to it ("looks connected, isn't"), devices with no path to a supply, a supply that feeds nothing, voltage levels joined without a transformer, transformer ratios that disagree with their buses, names that contradict their ratings, and load totals with transformer/UPS loading (overload past 125%, honest about loads without a rating). Markers sit on the canvas (never in exports), a Checks panel in the view toolbar lists everything, and "Intentional" dismissals are stored in `meta.healthDismissed`. `checkHealth(diagram, internal)` is exported for hosts; `onHealthEvent` reports opens/dismissals. Motors, EV chargers, sockets and luminaires gain a `P` (kW) parameter. Rules were tuned on real drawings to ≤ 10% false alarms.

## 0.28.0

### Minor Changes

- [`92e8979`](https://github.com/NovaShang/sldeditor/commit/92e8979eefd752547f6b0b6e54e3e228dcdd0978) Thanks [@NovaShang](https://github.com/NovaShang)! - Time-delay contacts and off-page connectors.
  - Four timer contacts from IEC 60617-07-05 under Control: on-delay NO, on-delay NC, off-delay NO, off-delay NC, each with an optional `delay` (s) shown beside the tag.
  - Continuation connectors (`continuation-out` / `continuation-in`, QElectroTech's folio-reference arrows). Two continuations with the same name are one conductor: the compiler merges their nodes, so a wire leaving one sheet and arriving on another is connected. The property panel shows the partner and jumps to it.
  - The property panel switches a contact between NO, NC and the four delayed forms, and a continuation between outgoing and incoming, in place — id, name, placement and wires are kept (`changeKind` store action, `lib/kind-families.ts`).
  - The hover tag showed every symbol's kind in Chinese whatever the UI language; it is localised now.

## 0.27.1

### Patch Changes

- [`842a6fb`](https://github.com/NovaShang/sldeditor/commit/842a6fb7ad23fdeb980ed55076bd226914e93ba5) Thanks [@NovaShang](https://github.com/NovaShang)! - French: the property panel's Label toggle now agrees with « Repère » (« Masqué »).

## 0.27.0

### Minor Changes

- [`5debe9d`](https://github.com/NovaShang/sldeditor/commit/5debe9d08c1b611ac771bcab0a54b649840e0ca2) Thanks [@NovaShang](https://github.com/NovaShang)! - Hide one element's label. `Element.labelHidden: true` drops that element's whole label block (name/ID and params) on the canvas and in the SVG/PNG/PDF and DXF exports, independent of the document-wide `meta.labelMode`. The property panel gains a Label row (Shown / Hidden). Previously the only per-element lever was clearing the name, which brings the ID back.

## 0.26.0

### Minor Changes

- [`f9ffde5`](https://github.com/NovaShang/sldeditor/commit/f9ffde5011d36820f91fe77b64c63de584331714) Thanks [@NovaShang](https://github.com/NovaShang)! - Resize a symbol by dragging any corner of its selection box, continuously from 25% to 400%, with wires, terminals and the label following live; one drag is one undo step, and the size catches on 100% on the way past. The properties panel's Size is now a typed percentage. New store API: `previewPlacement` / `endGesture` for transient, single-undo drags.

## 0.25.1

### Patch Changes

- [`9d32337`](https://github.com/NovaShang/sldeditor/commit/9d323372f80c89bfe4b085e1df729d6f758630f8) Thanks [@NovaShang](https://github.com/NovaShang)! - Fit view frames the whole drawing — wires, labels and free annotations (text, boxes, tables, lines) — not just devices. A drawing with a title block or legend far from the devices used to open showing only a fraction of itself; an annotation-only drawing was not fitted at all.

## 0.25.0

### Minor Changes

- [`6656579`](https://github.com/NovaShang/sldeditor/commit/66565795c056fc65a7446962dffa90881e125f7e) Thanks [@NovaShang](https://github.com/NovaShang)! - Symbols can be resized. A placement takes an optional `scale` (default 1, clamped 0.25–4); terminals, hit areas, selection boxes and label anchors move with it, while line weight and label text size stay the drawing's own. The properties panel gets a Size stepper (25%–400%, click the value to reset). DXF, SVG and PNG exports honour it. Absent `scale` serialises exactly as before.

## 0.24.0

### Minor Changes

- [`318bb3a`](https://github.com/NovaShang/sldeditor/commit/318bb3a42d393d2b3e29aef6c30b076ba4f8230b) Thanks [@NovaShang](https://github.com/NovaShang)! - Runtime stage 1: `<OneLineViewer>` + data bindings.

  A drawing can now carry `tags` (data-point declarations) and `bindings`
  (element property ← tag, through a `pass` or `discrete` mapping) inside the
  `DiagramFile`, and `<OneLineViewer>` renders it live against a host-provided
  `TagSource`. The library still fetches nothing: `TagSource` is two methods the
  host implements over whatever it has, and `createStaticTagSource()` is the
  in-memory reference for demos, tests and hosts that push their own updates.

  **On screen.** `alarm` colours the symbol stroke and the wires leaving it
  (`--ole-alarm-warn` / `--ole-alarm-alarm` / `--ole-alarm-fault`; fault blinks,
  not under `prefers-reduced-motion`). `value` is a small readout with the tag's
  unit, `badge` a pill on the top-right corner, `visible: false` hides the
  symbol, `label.text` replaces the label. A `bad` or `stale` sample greys the
  element and marks it with `?`. Updates are batched at 100 ms. Selection and
  hover are controllable (`selectedIds`, `hoveredId`) and reported
  (`onElementClick`, `onElementHover`, `onBackgroundClick`); `onReady` hands out
  `fit()` / `focus(id)` / `select(ids)`.

  **Not a second renderer.** The viewer mounts the editor's own canvas layers
  over a _private_, non-persisted store (`createEditorStore()`, reached by the
  layers through `EditorStoreContext`), so several viewers can share a page with
  an editor and none of them touches the autosaved document. Live values reach
  the layers through a `RuntimeContext` snapshot — the editor never mounts one
  and renders exactly as before.

  **Pure helpers** for authoring UIs and agents: `resolveBindings`,
  `bindingsOf`, `upsertBinding` (same target + prop overwrites),
  `removeBindings`. Deleting an element in the editor drops the bindings that
  target it; everything else round-trips verbatim, and files without the new
  fields load unchanged.

  Not in this release, by design: the binding author panel, slots, and the
  `linear` / `threshold` / `expr` mappings (unknown mapping types are skipped
  with a one-time warning so newer files still open).

## 0.23.0

### Minor Changes

- [`ed4240d`](https://github.com/NovaShang/sldeditor/commit/ed4240da847fff1cb2cecda70dc21820701e9cdb) Thanks [@NovaShang](https://github.com/NovaShang)! - Multi-line equipment names, draggable label blocks, and busduct symbols.

  Three of the four requests in the week of 2026-08-29 were about the same
  thing — the text beside a symbol is not editable enough to carry what an
  engineer needs to write next to a device.

  **Enter starts a new row in a name.** `Element.name` could always hold a
  newline, but nothing produced one and SVG collapsed it, so a stacked device
  tag ("QF1" over "630A/25kA") was impossible. Enter now inserts a line break in
  both places a name is typed — the canvas in-place editor and the property
  panel's Name field, which became a textarea for the same reason: a name typed
  on the canvas used to come back there as one run-on line. Escape, clicking
  away and ⌘/Ctrl+Enter commit. Escape keeps its existing meaning (commit, not
  cancel) rather than changing under users who already rely on it. Blank lines
  are dropped on commit, so a trailing Enter is not a gap.

  **Labels can be dragged off their anchor.** New optional
  `Element.labelOffset`, in world units, applied on top of the anchor the
  library entry declares — the block goes where you drop it and stays there
  through rotation and mirroring, because that is what "I moved this
  description clear of the wiring" means. Right-click → _Reset label position_
  puts it back. The offset is deleted rather than zeroed when a label returns to
  its anchor, so a drawing nobody has nudged still serialises byte-for-byte the
  way it did before this field existed, and the canvas, SVG/PNG and DXF paths
  all read it through the one shared placement function.

  The label block only takes pointer events under the select tool, so every
  other tool — and read-only mode, which attaches nothing but pan — still clicks
  straight through it.

  **Busduct (busway).** Two new `busbar`-category symbols converted from IEC
  60617-11-17: `busduct` (straight section) and `busduct-tap` (straight section
  with a fixed tap-off, which drops below the run where the loads hang). A
  busduct run is a two-port element you put in series, not a `Bus`. The elbow
  and tee are not included: QET draws them with the origin at a corner of the
  run, so canvas rotation would swing them off their own footprint.

- [`6132084`](https://github.com/NovaShang/sldeditor/commit/61320841998751c601b6eb1b01e829d4e7b65be9) Thanks [@NovaShang](https://github.com/NovaShang)! - Recolour a whole selection from the contextual toolbar.

  Colour has been on the model since 0.21 — elements, buses, wires and every
  annotation carry a `DiagramColor`, and the exporters resolve it for SVG, PNG
  and DXF — but the only way to set it was one object at a time. The palette
  that `COLOR_ORDER` was written for never got built.

  The floating selection toolbar now carries the six swatches, and one click
  paints everything currently picked: elements, buses, the selected wire and any
  annotations caught in the same marquee, all in a single undo entry. Junctions
  are skipped because they carry no colour of their own.

  Two details worth knowing:
  - `Default` **removes** the colour rather than storing the word, so a diagram
    nobody has coloured still serialises exactly as it did before colours
    existed — which the SVG and DXF writers depend on.
  - Picking the colour something already is, or recolouring a junction-only
    selection, pushes no undo entry. A history step that changes nothing visible
    means the next Ctrl+Z appears to do nothing.

  The swatch dots wear the same `ole-ink-*` classes the canvas uses, so they show
  the real ink in both themes instead of a hard-coded hex that would disagree
  with one of them.

- [`ed4240d`](https://github.com/NovaShang/sldeditor/commit/ed4240da847fff1cb2cecda70dc21820701e9cdb) Thanks [@NovaShang](https://github.com/NovaShang)! - IEC ⇄ ANSI symbol standard, as a document setting.

  Asked for as "give selection of symbol variation. in example for Circuit
  breaker, we can select either to use IEC symbol or ANSI". It is a per-DRAWING
  switch rather than a per-element one because that is how the choice is really
  made: a sheet follows one standard throughout, and one mixing an IEC breaker
  with an ANSI one is a mistake, not a feature. `DiagramMeta.symbolStandard`
  (absent → `iec`); the picker sits with the label controls in the view menu.

  **Switching standards only changes the drawing.** A `LibraryVariant` carries
  artwork and frame and nothing else — no terminals, params, state or category —
  so pins cannot move, wires cannot re-route, and the compiler sees an identical
  model either way. The build script _enforces_ it: a variant whose frame does
  not still contain the base entry's terminals fails the build. Resolution
  happens once, in `compile()`, on the library map every renderer already reads,
  which is what keeps the canvas, the SVG/PNG export, the DXF export and the
  palette from drifting apart.

  **Two symbols actually differ**, both traced from IEEE Std 315-1975 (ANSI
  Y32.2-1975) — whose own copyright page grants use of the individual symbols —
  and measured off the figures at 300 dpi rather than drawn from memory:
  - **Circuit breaker → the square**, §9.4.4. The figure is a true square with
    lead ≈ 0.66 × the side entering dead centre; in this entry's frame that is an
    18-unit square with 11 units of lead. The clause's note says it may be used
    on a power diagram without further identification, which is this exact use.
  - **Fuse → the S**, §9.1.1 third alternate. 67 px tall × 27 px wide in the
    standard (2.5 : 1), upper half bowing right and lower half left; here a
    28-unit S, 12 wide. The rectangle forms above it in the same clause are the
    ones the standard marks IEC — they are what this entry already drew.

  **Nothing else got a variant, deliberately.** Reading the standard rather than
  assuming: its disconnect (§4.6.1), its one-line two-winding transformer
  (§6.4.15, the interlocking-circle form) and its instrument transformers are
  marked IEC-harmonised — the ANSI and IEC one-line symbols are the same drawing,
  and manufacturing a difference would be inventing, not converting. Section 9's
  bow form (§9.4.1) is the other admissible ANSI breaker and could be offered
  later as a second choice.

  The label anchor moves with the drawing (the IEC breaker's sits at x=6, inside
  the ANSI square), and `iec` deletes the field rather than storing the word, so
  a drawing that never touched the setting still serialises byte-for-byte the way
  it did before the setting existed.

## 0.22.0

### Minor Changes

- [`0594993`](https://github.com/NovaShang/sldeditor/commit/0594993e5bf2f085451aa4f6b6d001dca470992e) Thanks [@NovaShang](https://github.com/NovaShang)! - A document can define its own symbols, and the drawing tools collapse into one button.

  **`DiagramFile.customKinds`** — symbols that live in the drawing rather than in
  the shipped library, satisfying the same `LibraryEntry` contract a built-in
  does. A custom kind is a real device everywhere it counts: it compiles, wires
  up, joins connectivity nodes, raises diagnostics and exports to SVG and DXF
  through exactly the paths a built-in uses. No parallel machinery exists for it.

  This is aimed at the ceiling fixed pin counts create. `panelboard` has one
  terminal, `dc-combiner` is fixed at four strings, and a terminal strip is
  parameterised by how many ways it has — so those things could not be modelled
  at all, and users drew them by hand instead. A definition may also carry
  `stretchable`, which until now only `busbar` used.

  Symbols are embedded, never referenced: a drawing travels through public links,
  forks and downloads, and a reference would hand the recipient a file full of
  kinds they cannot resolve. Ids carry a `custom:` prefix and anything else is
  dropped — "define a new symbol" and "redefine `breaker` for everyone who opens
  this file" are very different features.

  New API for embedding hosts:
  - `mergeCustomKinds`, `isCustomKind`, `CUSTOM_KIND_PREFIX` — the merged lookup,
    also published on `InternalModel.library`.
  - `sanitizeSymbolSvg`, `validateCustomKind` — the two gates a generated symbol
    must pass. The sanitiser is an allowlist measured from the 92 shipped
    symbols, not designed: exactly the 9 elements and 24 attributes they use,
    which is also exactly what the DXF translator can emit. `validateCustomKind`
    catches symbols that are safe but wrong in a way every future use inherits —
    chiefly a two-terminal device whose pins share neither axis, which renders a
    jogged wire in every drawing forever.
  - `onCreateComponent` on `<OneLineEditor>`, surfaced as a button in the
    component palette. Authoring a symbol means asking an AI agent, which lives
    in the host app.
  - `removeCustomKind` on the store, which refuses while instances are placed and
    returns the count so a confirmation can say something true.

  **Stroke width now works.** `.ole-ann-rect-border` and `.ole-ann-line` declared
  `stroke-width: 1` in CSS, and a CSS declaration always beats the SVG
  presentation attribute the shape sets — so every annotation stayed a hairline
  whatever the property panel said. The exporters write the attribute explicitly
  and were correct all along, which is why this survived a test asserting
  `stroke-width="3"` in exported SVG.

  **The five drawing tools are behind one "Draw" button.** Flat, they were half
  the toolbar. Hotkeys are unchanged. Stroke style and weight are now shown as
  little lines rather than named, which fits a narrow panel in any language.

  **Document-defined symbols get their own palette group**, first and counted,
  plus a `custom` tag on the row for when a search cuts across groups.

## 0.21.0

### Minor Changes

- [`42734b0`](https://github.com/NovaShang/sldeditor/commit/42734b0c25909f3cdb0d284c94fea5f805c480eb) Thanks [@NovaShang](https://github.com/NovaShang)! - Free drawing gets colour, an ellipse tool, and real line styles.

  Free annotations were the escape hatch users reached for whenever the
  electrical model couldn't express what they needed — and the hatch was
  monochrome, rectangle-only and hairline-thin. This makes it a first-class way
  to draw.
  - **Ellipse / circle tool** (`O`). Anchored by a bounding box like a rect, so
    it inherits the same drag-to-draw gesture, 8 resize grips and marquee
    behaviour; Shift constrains to a circle.
  - **Named ink palette** — `red`, `blue`, `green`, `amber`, `gray` — on
    elements, buses, wires and every annotation kind. Names rather than free hex
    because the canvas has a dark theme: each name resolves to a value that
    reads correctly in both, and to an ACI index in DXF. Exposed as
    `NAMED_COLORS` / `COLOR_ORDER` / `inkClass` / `exportInk` / `dxfColor` for
    embedding apps that want to offer the same six colours.
  - **Stroke styles and weights** — `dotted` joins `solid`/`dashed`, and shapes
    take `strokeWidth` 1/2/3.
  - **Wire labels take their wire's ink**; element labels deliberately do not.
    A device tag (QF1, 630 A) is identity and stays neutral, which is what
    electrical CAD does — the conductors carry the colour, not the tags. A wire
    label is a phase designation, and phase colour-coding is the canonical
    reason to colour a conductor at all, so a black `L1` beside a brown
    conductor reads as a mistake.

  Colour reaches element symbols without touching any of the 91 element-library
  files: the stylesheet already rewrote their literal black to `currentColor`,
  so the canvas needed one `color` declaration, and the SVG exporter performs
  the identical substitution on the markup it inlines.

  Every new field is optional, and `default` resolves to exactly what the
  renderers emitted before: a diagram with no colour fields produces
  byte-identical SVG and DXF, verified by diffing both against the previous
  release.

  Note for DXF: an ellipse is written as a closed `POLYLINE`, not an `ELLIPSE`
  entity — `ELLIPSE` arrived in R13 and this writer declares `AC1009` (R12),
  the same version mismatch that once made every exported file unreadable.

## 0.20.1

### Patch Changes

- [`3eba53d`](https://github.com/NovaShang/sldeditor/commit/3eba53dd44f2696d160aca2b181b340a51cc8b7e) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix DXF export producing files no CAD reader can open.

  The writer declared `$ACADVER = AC1009` (AutoCAD R12) and then emitted
  `LWPOLYLINE`, an entity that did not exist until R14, without the
  `AcDbEntity`/`AcDbPolyline` subclass markers R13+ readers require. Every reader
  lost: one honouring the header skipped the entity — and since every wire and bus
  is a polyline, the electrical content simply vanished — while one going by
  entity type rejected the whole file. `ezdxf` raises `DXFStructureError` and
  cannot even recover it. Users saw it as "the DXF I downloaded is blank".

  Polylines are now emitted as R12 `POLYLINE`/`VERTEX`/`SEQEND` with the required
  `66` flag, preserving the closed bit. `$ACADVER` stays `AC1009`, which is the
  honest declaration: the rest of the file is R12-shaped, with no BLOCKS section
  and no entity handles, so promoting the version would mean adding handles
  everywhere.

  Also writes `$EXTMIN`/`$EXTMAX`, which were never emitted. With no stored
  extents and no VPORT table a CAD app opens on a default window near the origin;
  single-line diagrams commonly sit at negative Y and run well past x = 1000, so
  the drawing was off-screen on open — the other thing users mean by "blank". A
  drawing with no finite geometry gets no extents at all rather than a fabricated
  rectangle.

  Verified against `ezdxf` on a real 55-element diagram: 401 entities, 56 on the
  WIRES layer, extents `(50, -693.75) → (1450, 40)`, zero audit errors.

## 0.20.0

### Minor Changes

- [`9fba580`](https://github.com/NovaShang/sldeditor/commit/9fba5806a9913634a69abb4f5c7f7dd73bfe5f8c) Thanks [@NovaShang](https://github.com/NovaShang)! - Marquee selection now includes annotations, group moves carry them, and a group move finally translates manual wire waypoints.

  Users draw cabinets: a dashed rectangle around a section, a title, a few notes. Selecting that region and moving it did not work — the marquee collected devices, buses and junctions but never annotations, so the frame and its labels stayed behind while the equipment moved.
  - **Marquee picks up annotations.** Shift-marquee toggles them like anything else, and an annotation caught in a selection is highlighted.
  - **Group moves translate annotations**, in the same dispatch as the rest, so a whole gesture is still one undo entry. Grabbing a selected annotation now drags the entire selection rather than collapsing it to that one object.
  - **Manual wire waypoints translate with a group move — but only when BOTH endpoints are moving.** This fixes a bug that predates the selection work: `compile` rebases only a path's first and last points to live terminal positions and passes the interior verbatim, so moving two connected devices left every bend pinned at its old absolute coordinate. A wire routed out to x=400 to dodge something kept that detour while the devices slid past it, and because the path is re-normalised to stay orthogonal the result looked like a plausible-but-wrong route rather than an obviously broken one. Moving only one end still leaves the waypoints alone, which is correct — there the user is repositioning a device and the route should re-adapt. The rule lives in the drag commit, not the compiler, because only the drag knows whether a move was a group translate or a single reposition.

  **Breaking:** `EditorState.selectedAnnotation: AnnotationId | null` becomes `selectedAnnotations: AnnotationId[]`. Single-annotation affordances (resize grips, the annotation inspector, click-again-to-edit) now key off the exported `soleSelectedAnnotation(state)` selector, which resolves to null unless that annotation is the entire selection.

  Also: the multi-selection readout said "N elements selected" and now says "N objects selected" in all 11 languages, since the set can hold annotations.

## 0.19.1

### Patch Changes

- [`4f5b1a2`](https://github.com/NovaShang/sldeditor/commit/4f5b1a23b41ccbc560128bf7ad53f9b61b8696b8) Thanks [@NovaShang](https://github.com/NovaShang)! - Raise the view toolbar above host chrome so its Labels popover is usable.

  The toolbar container is `absolute z-20`, which makes it a stacking context — so the upward popover added with the label size control could not escape it no matter what z-index the popover itself carried. Any embedding app with its own floating buttons over the bottom-right corner (SmartSLD's help/feedback pills are `fixed z-40`) covered the popover, leaving the segmented mode control and the size stepper unclickable. Found by driving the deployed app, not the editor in isolation, which is why the earlier in-editor testing missed it.

  The container is now `z-50`. Host side panels are unaffected: they are expected to move this toolbar aside via `--ole-right-inset` rather than paint over it.

## 0.19.0

### Minor Changes

- [`c673648`](https://github.com/NovaShang/sldeditor/commit/c673648dd0e0c264b2e80eba61da4f776b2a6737) Thanks [@NovaShang](https://github.com/NovaShang)! - Make element and wire **label type size adjustable per document**, and rebuild the label control so the current mode is actually legible.

  This comes from a real user: "My problem is that the names are too small when printed on an A4". They worked around it by dropping floating text annotations on top of their diagram purely to get bigger type — rational, because free annotations shipped a 5–32px size picker while element labels were hardcoded at 7 in three separate places with no runtime control at all.
  - New optional `DiagramMeta.labelFontSize` (canvas units). Absent → 7, so every existing diagram renders byte-identically; values are clamped to 5–32 by every renderer. Setting it back to 7 removes the field rather than storing it.
  - Threaded through **all three** renderers — canvas, SVG/PNG export and DXF export — so what you see is what you export. Line stacking, the wire-label offset and the baseline nudge all scale with it (exact at the default), so multi-line labels don't collide at larger sizes. The halo stroke deliberately does not scale.
  - `ExportOptions` / `DxfExportOptions` gain `labelFontSize`. **Embedding apps must pass `meta.labelFontSize` into their own export calls**, or exports will render at 7 while the canvas shows the user's size.
  - The label control in the view toolbar was a single unlabeled icon that cycled off → id → all, with the current state visible only on hover. It is now a small panel with a segmented Off / ID / ID + params control plus a size stepper, so the active mode is readable at a glance.

## 0.18.0

### Minor Changes

- [`715f51e`](https://github.com/NovaShang/sldeditor/commit/715f51ee1a5e926582e05e24177e6276a3c8d961) Thanks [@NovaShang](https://github.com/NovaShang)! - Add a **luminaire / lighting-load** element, and make **protection-device ratings render on the canvas**.

  Both changes come from reading what users actually draw. Across 163 real diagrams, roughly 70% of all free-annotation objects turned out to be plain text — largely device ratings typed by hand next to a device ("4P 40A 30mA", "3P+N 6A 10kA", "IΔN=0.03A") — and "lighting" was the most-requested symbol that the library genuinely did not have.

  **Luminaire** (`luminaire`, category `load`): IEC 60617-11-15-04, the general luminaire symbol. It is deliberately distinct from `indicator-light`, which is chapter 08's signalling lamp — reusing that would have drawn a lighting circuit and a panel pilot lamp identically. QET draws the tube centred on x=5; it is translated 5 units so it centres on the symbol axis, which keeps its single top terminal axis-aligned and therefore out of the W101 jogged-wire diagnostic.

  **Ratings on canvas**: the `labelMode: 'all'` mechanism (the default) has always rendered library params flagged `showOnCanvas`, on canvas and in SVG/PNG/DXF export alike — but only 10 of 92 kinds had any param flagged, and they were the power-systems-study symbols (transformer MVA, load MW, busbar kV). The LV protection devices people actually annotate were unreachable: `breaker`, `fuse` and `disconnector` declared no params at all, so their property panel offered nothing to fill in, while `rcd` and `gfci-breaker` exposed `In`/`IDn` fields whose values could never reach a label. Now:
  - `breaker` — new `In` (A), `poles` (P), `Icu` (kA)
  - `fuse`, `disconnector` — new `In` (A)
  - `rcd` (`IDn`), `gfci-breaker` (`In`, `IDn`) — existing params now flagged

  No defaults were added, and nothing is retroactive: a param whose value equals its library default is not stored on the element, so existing diagrams gain no labels until someone sets a rating explicitly.

## 0.17.0

### Minor Changes

- [`14ed296`](https://github.com/NovaShang/sldeditor/commit/14ed296f88a681dbf5eac75a4057771615d436ff) Thanks [@NovaShang](https://github.com/NovaShang)! - Expand localization from 2 to 11 languages. Adds Spanish, French, German, Portuguese, Japanese, Russian, Persian (Farsi), Arabic, and Hebrew alongside the existing English and Chinese, covering both the UI strings and the electrical component library. Non-canonical locales are partial and fall back to **English** (previously the fallback was Chinese). The active locale is still driven by the host via the `locale` prop / `useLocale`; `navigator.language` auto-detection now maps to any supported locale. RTL languages (fa/ar/he) render translated text in the existing LTR layout.

## 0.16.0

### Minor Changes

- [`2767678`](https://github.com/NovaShang/sldeditor/commit/2767678db9ed50bfb03d5f65dbcf0adc1cd456d8) Thanks [@NovaShang](https://github.com/NovaShang)! - Add two elements to the renewable/power-electronics library: **DC/DC converter** and **MPPT controller**. Both use the authoritative IEC 60617 DC/DC-converter symbol (QET `en_60617_06_14_02`) with top→bottom flow — DC/DC converter has generic `t_in`/`t_out` terminals, MPPT has `t_pv` (top) / `t_bat` (bottom). There is no dedicated IEC symbol for an MPPT charge controller; the accepted SLD convention is the DC/DC-converter block distinguished by label. Fills a recurring gap in solar/off-grid single-line diagrams (MPPT and DC-DC chargers previously had to be faked with annotation boxes).

## 0.15.1

### Patch Changes

- [`587839f`](https://github.com/NovaShang/sldeditor/commit/587839f17646ed4738f7825cadb7775ed5702b00) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix the tool tooltip colliding with the mode-hint bar. Hovering a tool showed its tooltip in the same band as the persistent hint bar above the toolbar, so the two translucent panels overlapped and the tooltip looked covered. The hint now fades out while the pointer is over the toolbar (its layout space is preserved so the bar doesn't jump) — you see the hint at rest and the tooltip on hover.

## 0.15.0

### Minor Changes

- [`3e57c5f`](https://github.com/NovaShang/sldeditor/commit/3e57c5fc3d478c8c6f8ca451e8fb383c09f47795) Thanks [@NovaShang](https://github.com/NovaShang)! - Annotation shapes — rectangles, lines and tables, alongside the existing text notes, so a diagram can be dressed up into a finished drawing sheet.
  - **Rectangle / group frame** (F): drag to draw (Shift for a square); solid or dashed stroke, optional faint tint fill, and an optional corner label — the dashed-box-around-a-cabinet convention. Purely decorative: the interior is click-transparent so it never blocks selecting the devices inside it.
  - **Line** (L): drag to draw (Shift snaps to 45°); solid/dashed, with optional end or both-ends arrowheads for leaders and dividers. Endpoints are draggable after the fact.
  - **Table** (D): drag to sweep out an N×M grid with a live column×row count, or click for a default 3×3. Double-click any cell to edit inline with spreadsheet keys (Tab across, Enter down, Esc to close); drag the outer grips to scale or the internal borders to size individual columns/rows; add/remove rows and columns from the property panel.

  Editing model: click to select, click again (or double-click) to edit — text opens its inline editor, a table opens the cell under the cursor. A floating ✓ / ✕ toolbar follows the active editor (Enter / ✓ confirm, Esc / ✕ cancel), and a bottom hint tells the user how to edit whatever is selected. Text/table content, and property-panel edits like table row/column count, repaint live.

  All shapes get 8-point resize handles (line gets per-vertex grips), participate in select / move / copy-paste / delete / undo-redo, are theme-aware, and render identically in SVG, PNG and DXF exports (and the AI `render_diagram` feedback raster). `DiagramFile.annotations` is now a discriminated union (`text | rect | line | table`); files written before this release load unchanged (a typeless annotation is treated as text). New exports on the public API: `Annotation`, `RectAnnotation`, `LineAnnotation`, `TableAnnotation`, and the `annotationKind` / `isTextAnnotation` helpers.

## 0.14.0

### Minor Changes

- [`2129a5d`](https://github.com/NovaShang/sldeditor/commit/2129a5d11495051e6680674689532bbd5db412d1) Thanks [@NovaShang](https://github.com/NovaShang)! - Junction dots now follow the schematic solder-dot convention instead of always being drawn. A visible dot appears at rest only where 3+ conductors meet (a real tee/cross); a corner or pass-through junction (degree ≤ 2) stays hidden so the canvas isn't peppered with unnecessary dots. Hidden junctions still reveal themselves whenever the user might act on them — on hover of the junction or a connected wire, while a drawing/placing tool (wire/place/junction/busbar) is active, and on selection — and the wide invisible hit target keeps every junction clickable regardless. Exports (SVG/PNG, and the AI `render_diagram` raster) now omit degree ≤ 2 dots, matching the convention. `ResolvedJunction` gains a `degree` field, and the canvas host carries a `data-tool` attribute reflecting the active tool.

## 0.13.1

### Patch Changes

- [`c4d167a`](https://github.com/NovaShang/sldeditor/commit/c4d167abf546abceb3f30f0387dc9fa929218c2f) Thanks [@NovaShang](https://github.com/NovaShang)! - Symbol orientation + embed-inset fixes:
  - **panelboard orientation** — the distribution-centre symbol was drawn incoming-at-bottom (terminal `orientation: 's'`), which is upside down for a load (a load center takes its feeder from above). Flipped it vertically so the incoming terminal is at the top (`'n'`, matching the `load` / `ev-charger` convention) with the branch ways at the bottom.
  - **pv orientation** — the PV generator's DC terminal exited east at an off-axis point (`x: 50`), forcing layouts to shift downstream symbols by +50x to avoid a jogged wire. Moved it to the panel's bottom edge on the symbol axis (`x: 0`, `orientation: 's'`) so PV feeds straight down into a combiner/inverter like every other source.
  - **embedder inset regression** — `.ole-root` redeclared the embedder inset variables (`--ole-*-inset`) from `env(safe-area-inset-*)`, shadowing a host's own value for every floating panel inside the editor. An embedding app that reserved right-edge space (e.g. for a side panel) had its properties panel drawn underneath that space. Safe-area now lives in separate `--ole-safe-*` variables and the floating chrome sums the two, so both the host inset and the mobile safe-area are honored.

## 0.13.0

### Minor Changes

- [`afdeeaf`](https://github.com/NovaShang/sldeditor/commit/afdeeaf46950675c3f4c5c835607aed4b750d41f) Thanks [@NovaShang](https://github.com/NovaShang)! - New `label` field on wires (`Wire.label?: string`) — a short text rendered mid-wire, intended for phase designations (L1 / L2 / L3 / N / PE). The label anchors at the midpoint of the wire's longest rendered segment, offset clear of the line, and always stays upright: centered above horizontal runs, flowing right of vertical ones. Editable via a new Label input in the properties panel when a wire is selected, included in SVG/PNG and DXF exports, and carried through to `WireRender.label` for embedding apps. Labels survive copy/paste and wire splits, and round-trip untouched through save/load.

## 0.12.1

### Patch Changes

- [`43cd53d`](https://github.com/NovaShang/sldeditor/commit/43cd53d0abe9cacf44e42bbc9fccec09f88f1acc) Thanks [@NovaShang](https://github.com/NovaShang)! - Fixes from SmartSLD production sessions and the W26 expert review:
  - Note fields in the properties panel now autosave while typing (debounced ~350ms) and flush on blur/unmount, so a note can no longer be lost by clicking away or closing the panel. Enter still inserts a newline.
  - Element name labels are rotation/mirror-aware: at rot 180 the label sits beside the symbol instead of striking through it, and at rot 90/270 it centers below/above the symbol. Applied consistently to the canvas, SVG/PNG export, and DXF export.
  - Breaker terminal pin digits ("1"/"2") no longer clutter diagrams and exports: they are hidden during normal viewing (fixing the garbled look of rot-90 bus-tie breakers) and excluded from SVG/PNG/DXF exports entirely, appearing only while the wire/place tool is active or the breaker is selected.

## 0.12.0

### Minor Changes

- [`c6b2ad2`](https://github.com/NovaShang/sldeditor/commit/c6b2ad2b4f51efaa127a04882aa5b326e9349751) Thanks [@NovaShang](https://github.com/NovaShang)! - Add `panelboard` element (IEC 60617 "distribution centre" — a load-center / distribution-board symbol with its incoming terminal at the bottom), and export `TextAnnotation`, `AnnotationId`, and `newAnnotationId` so embedding apps can create free-text annotations programmatically.

## 0.11.0

### Minor Changes

- [`94ca999`](https://github.com/NovaShang/sldeditor/commit/94ca9993630ee49e76ccef5b4c4101d352297ae5) Thanks [@NovaShang](https://github.com/NovaShang)! - Add a `readOnly` prop to `<OneLineEditor>` for a view-only share/viewer mode. All pan/zoom/touch gestures (wheel, trackpad, pinch, multi-touch, space+drag) and fit-to-content on load are preserved, while every editing interaction and all editing chrome (tool/property panels, contextual + library popovers, onboarding, right-click / long-press menu, keyboard shortcuts) are disabled. The passed `diagram` always wins over any persisted document in this mode, and a read-only instance never writes to storage — so mounting a viewer can't clobber the editor's autosaved work.

## 0.10.5

### Patch Changes

- [`fba4981`](https://github.com/NovaShang/sldeditor/commit/fba4981fa2411012c2df943e8e6ff856514ffc72) Thanks [@NovaShang](https://github.com/NovaShang)! - Onboarding step 3 now makes clear a busbar is a shared rail, not a connecting wire — countering the common misuse of drawing a bus to join two devices. Title changed to "A busbar is a shared rail, not a wire" and the body steers point-to-point connections to the wire tool.

## 0.10.4

### Patch Changes

- [`1925613`](https://github.com/NovaShang/sldeditor/commit/1925613e1bcb1d89cb7b963f25f79f408aa5d877) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix positionless junctions collapsing when wired to other junctions. The fallback that positions a junction without explicit coordinates only counted device/bus neighbours, so a chain of coordinate-less junctions (e.g. collection-junction → main-junction) landed on top of each other or at the origin. Junction→junction wires now contribute, and the fallback is solved iteratively so device/bus anchors propagate along the chain — junctions spread to sensible positions instead of collapsing.

## 0.10.3

### Patch Changes

- [`8e9746b`](https://github.com/NovaShang/sldeditor/commit/8e9746b0990d8cd320cb19ed9a695ac8a5e45aa9) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix the inverter symbol's orientation. It was the only converter in the library drawn DC-top / AC-bottom — the opposite of every other AC/DC converter (rectifier, converter-bidir, power-supply are all AC-top / DC-bottom), so in a normal PV-below-grid-above layout it rendered upside-down. A full vision audit of all 88 symbols confirmed the inverter is the only one affected.

  The fix adds a declarative `transform` (flipV / flipH / rotate180) to the library build pipeline that re-orients a converted QET symbol's graphic **and** terminals together about the viewBox centre, and applies `flipV` to the inverter. The inverter now presents t_ac on top and t_dc on bottom.

  Note: diagrams that reference `inverter.t_dc` / `inverter.t_ac` will have those endpoints remap to the corrected physical terminals — which fixes (rather than breaks) diagrams drawn with the natural PV → inverter → grid flow.

## 0.10.2

### Patch Changes

- [`f94e909`](https://github.com/NovaShang/sldeditor/commit/f94e909c0646f6ced92d1b1e6ccae32b86054448) Thanks [@NovaShang](https://github.com/NovaShang)! - Default element label position moved from the symbol's top-right to its right edge, vertically centered. Labels without an explicit per-symbol anchor (currently all of them) now sit beside the middle of the symbol, which reads better for typical one-line names. Shared with the SVG/DXF exporters, so exported labels move too.

- [`245f531`](https://github.com/NovaShang/sldeditor/commit/245f531f4ad9b31e0e73628c0a52bba5db698d90) Thanks [@NovaShang](https://github.com/NovaShang)! - Render junctions as a smaller, less prominent dot (visible radius 4 → 2.5). The click/drag target is unchanged, so junctions are still easy to grab; they just read as a discreet connection point rather than a heavy blob.

## 0.10.1

### Patch Changes

- [`7c4cc7e`](https://github.com/NovaShang/sldeditor/commit/7c4cc7e39fb97d4376acdd3d20d45f0134850cac) Thanks [@NovaShang](https://github.com/NovaShang)! - Auto-remove junctions left orphaned by a delete. When deleting a wire (or an element/node whose removal drops wires), any junction that was an endpoint of a removed wire and now has no remaining connection is deleted in the same step. Junctions that still have another wire, and standalone junctions the user placed deliberately, are kept. This stops bus-less diagrams from accumulating dangling connection dots after edits.

## 0.10.0

### Minor Changes

- [`b6166d7`](https://github.com/NovaShang/sldeditor/commit/b6166d78bba9c7dd7a1455946eba7f5244723740) Thanks [@NovaShang](https://github.com/NovaShang)! - Pull a wire out of a junction in the select tool. A solo-selected junction now shows a small wire-pull handle offset from its dot; dragging the handle starts a wire from the junction (resolving to a connectable, a wire-tap, or empty space → a new junction, with the live preview), while dragging the dot itself still moves the junction. This closes the last gap in the unified gesture model: a junction is now a full peer of a device terminal as a select-tool wire source, without overloading its move gesture.

## 0.9.1

### Patch Changes

- [`115e5be`](https://github.com/NovaShang/sldeditor/commit/115e5be4c002db1d8f9bba0db44f9b20294f498e) Thanks [@NovaShang](https://github.com/NovaShang)! - Show the dashed wire preview while dragging a wire out of a selected element's terminal in the select tool. The gesture already created the wire on release, but `WirePreview` only renders when `wireDragFrom` is set and the select-tool path never set it — so there was no rubber-band line and users couldn't tell a wire was being created. The select-tool drag now feeds the same drag-origin the wire tool uses (and clears it on end), so the preview line + landing marker show throughout the drag.

## 0.9.0

### Minor Changes

- [`0bcd974`](https://github.com/NovaShang/sldeditor/commit/0bcd9747086b8e6636c6226360c7e18d8ec30a94) Thanks [@NovaShang](https://github.com/NovaShang)! - Unify the place/connect gestures now that junctions are first-class, so bus-less diagrams feel the same as bus-based ones:
  - **Drag a connected element out of a junction.** In place mode you can already drag a new element off a bus to create it pre-connected; the same gesture now works from a junction. `resolvePlaceSource` treats a junction as a valid place source (orientation points from the junction toward the cursor so the body extends away), and the dashed placement preview works too.
  - **Free-ended wires from a selected terminal.** In the select tool, dragging a wire out of a selected element's terminal now uses the same resolution as the dedicated wire tool: the far end can land on a connectable (pin/bus/junction), tap into an existing wire, or fall in empty space — which mints a junction (a free end). Previously the select-tool drag only connected when it landed on another existing connectable. The shared logic lives in a new `wire-drag` module used by both tools.

  Selecting and dragging a junction or bus body in the select tool still moves it (unchanged); start a wire from those with the wire tool.

## 0.8.0

### Minor Changes

- [`6bbff6d`](https://github.com/NovaShang/sldeditor/commit/6bbff6d5d4e27fbad81282174a7f87ad15a21371) Thanks [@NovaShang](https://github.com/NovaShang)! - Non-bus-first onboarding + crossing-vs-connecting wire gaps

  **Onboarding.** The first-run card no longer teaches "draw a busbar first". It now leads with the general flow — place a component → wire pins together (drag into empty space to drop a junction) → reach for a busbar only when several circuits share one rail — matching the free-wire / junction model.

  **Crossing ≠ connecting.** Where two wires of different electrical nodes cross with no junction, the under-wire is now drawn with a small gap at the crossing, so a crossover reads unambiguously as _not connected_. A junction dot remains the only "connected" signal. Hit-testing/selection still spans the whole wire (the gap is visual only).

## 0.7.0

### Minor Changes

- [`05706ac`](https://github.com/NovaShang/sldeditor/commit/05706ac51510a46ffe29584c55da44b0f99fa663) Thanks [@NovaShang](https://github.com/NovaShang)! - Top-down tree layout for bus-less diagrams + forgiving wire-tap snap

  **Bus-less auto-layout.** Radial / tree circuits (a source → chain → branches at junctions, with no busbar) previously fell into a weak seed-and-grid fallback that crammed everything into a thin horizontal strip with mixed rotations. They now get a proper **top-down tidy-tree** layout: the source at the top, flow descending, branches spreading horizontally at each junction, and devices rotated so the upstream terminal faces up. Junctions are positioned as the hub of their net (the tree branches _at_ the junction). Bus-structured diagrams are unaffected — the tree pass only runs for connected components with no bus and no explicit placement, and its placements are frozen against the bus cleanup sweeps.

  **Wire-tap snap.** Dropping a wire near an existing wire now snaps onto it and taps in a junction within a forgiving screen-space tolerance (not just an exact hit), making the "tap a line" gesture reliable at any zoom.

## 0.6.1

### Patch Changes

- [`4274948`](https://github.com/NovaShang/sldeditor/commit/4274948d00ad961ec30151812f587ebea580e28f) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix: junctions couldn't be dragged in the select tool

  `SelectTool` only collected buses and layout-placed devices into the drag set, so a selected junction (which lives outside `internal.layout`, like a bus) produced an empty drag set and the gesture never started. Junctions are now a third draggable category alongside buses — drag-to-move with live preview, marquee box-selection, and clean rollback on gesture cancel.

## 0.6.0

### Minor Changes

- [`169bdb3`](https://github.com/NovaShang/sldeditor/commit/169bdb32fadce9a4ee07f4ab99cdd948b4c9b903) Thanks [@NovaShang](https://github.com/NovaShang)! - Fix reversed terminal IDs on `transformer-2w`, `ct`, `pt`, `fuse`, and `grounding-transformer`

  These five elements inherited their terminal order straight from the QElectroTech source, which lists the bottom terminal first — so `t1` ended up at the bottom and `t2` at the top, the opposite of the library-wide convention (`t1` = top/north, `t2` = bottom/south) that every other two-terminal element follows. Because auto-layout derives a symbol's rotation from the local Y of the pin wired to the upper bus, wiring an upper bus to `t1` made these symbols render rotated 180° with awkward wire routing.

  Terminal geometry is unchanged; only the `t1`/`t2` assignment is swapped so it matches the convention. The `grounding-transformer` wiring in the `complex-substation` fixture was updated to keep pointing at the same physical terminals.

  Note: any saved diagram that references `<id>.t1` / `<id>.t2` on these kinds will have those endpoints remapped to the opposite physical terminal. For diagrams that were authored assuming the standard `t1` = top convention (including AI-generated ones), this corrects the rendering.

- [`235a171`](https://github.com/NovaShang/sldeditor/commit/235a171ca9a96d86c77bb90bc1a3966bfeef4795) Thanks [@NovaShang](https://github.com/NovaShang)! - Add free-standing **junctions** and free-drawn wires

  Wires no longer need two pre-existing anchors. The wire tool now connects from any starting point — a device pin, a bus, a junction, or **empty space** — to any ending point. Releasing in empty space drops a **junction** (a first-class point connection node) and wires to it; releasing on an existing wire taps in a junction and splits that wire, all as a single undo step. This removes the old workaround where users (and the AI agent) fabricated thin buses to stand in for ordinary point-to-point wiring.

  New model surface:
  - `DiagramFile.junctions: Junction[]` — a junction is a peer to `Bus` with point geometry `{ at: [x, y] }` (no span). Ids share the element/bus namespace (prefix `J`).
  - `WireEnd` widens to `TerminalRef | BusId | JunctionId`; a bare wire end now resolves to a bus **or** a junction.
  - New exports: `Junction`, `JunctionId`, `JunctionLayout`, `ResolvedJunction`, `newJunctionId`, and `InternalModel.junctions`.
  - New `JunctionTool` (toolbar + `J` hotkey) to place a junction deliberately.

  Backward compatible: existing diagrams (no `junctions`) load and render unchanged; explicit placements are still frozen by auto-layout, and junctions are connectivity-transparent so device-to-device chains wired through a junction lay out as before.

## 0.5.0

### Minor Changes

- [`f3ccce3`](https://github.com/NovaShang/sldeditor/commit/f3ccce362a6e7fc76bdb56d14583c89de4041ed8) Thanks [@NovaShang](https://github.com/NovaShang)! - Auto-layout now treats explicit placements as authoritative: the overlap-resolution and repack passes (6b/6c/6d) never move user/AI-provided element positions or rewrite explicit bus geometry, and overlap shifts move by the actual overlap amount instead of the colliding pair's union width (which compounded into huge displacements on dense layouts).

## 0.4.0

### Minor Changes

- [`1c74081`](https://github.com/NovaShang/sldeditor/commit/1c740812ee87ed6243b9d379530d52ab6d9cc918) Thanks [@NovaShang](https://github.com/NovaShang)! - Auto-layout: fix overlapping / sprawling layouts in complex diagrams.
  - Multiple sources/transformers feeding one bus no longer stack on the same column (co-tier feeds are spread laterally).
  - Same-tier independent buses are packed tightly to their actual extent instead of sprawling to fixed wide spans.
  - Parallel-branch tap slots now size to their subtree width, so a CT feeding a load + earthing switch no longer collides with adjacent taps.
  - Bus-less / sparse diagrams (e.g. a PV string → inverter chain) lay out as vertical chains instead of dumping into a fallback grid.
  - Verified zero symbol overlaps across the repro + clean diagram set; 90/90 tests pass.

  i18n: added English names, descriptions, and param/state labels for all 41 library symbols introduced in v0.3 (resistor, relays, power-electronics, instruments, PLC/UPS, …). They previously fell back to their Chinese names in English mode.

## 0.3.0

### Minor Changes

- [`bb8867e`](https://github.com/NovaShang/sldeditor/commit/bb8867ee5832820901ce2528ac959ee794845f33) Thanks [@NovaShang](https://github.com/NovaShang)! - Expand the element library 47 → 88, sourced from the QElectroTech / IEC 60617 collection via the build pipeline:
  - passives: resistor, capacitor, inductor, diode, zener, thyristor, triac, IGBT
  - control / signalling: indicator light, push-button, relay coil, NO/NC contacts, bell, buzzer, siren, selector / limit / proximity switch, time relay
  - protective relays: overcurrent (50/51), undervoltage (27), reverse-power (32), distance (21), phase-failure, Buchholz (63), general measuring relay
  - instruments: power-factor meter, synchronoscope, varmeter, thermocouple
  - distribution / misc: terminal-junction, socket-outlet, fuse switch-disconnector, heater, voltage regulator, DC motor
  - labelled boxes (no standard IEC symbol): PLC, UPS, switched-mode PSU, genset

  Adds `passive` and `control` palette categories. Also fixes text-entity double-escaping in the element build pipeline — relay function glyphs (`U<`, `Z<`, `m<3`) were rendering as literal `&lt;`.

## 0.2.0

### Minor Changes

- [`b40c61a`](https://github.com/NovaShang/sldeditor/commit/b40c61a72733ea0623a9b24071ed2ddc442a89cd) Thanks [@NovaShang](https://github.com/NovaShang)! - Drag a selected bus to move it. SelectTool and PanTool now track each selected bus's `geometry.at`, preview the drag with a `translate(dx dy)` on the wrapper `<g>`, and commit the move through `moveElements` (which routes bus ids to a `bus.layout.at` patch). Buses also now inherit theme color via `currentColor` instead of the hardcoded `black`.

  Also fixes a bug where a bus body click was eaten by the connected wire's 12px hit polyline (which sits above the bus in z-order, so clicks near a wire endpoint resolved to the wire instead of the bus). SelectTool now walks the click stack when the immediate hit-test misses, and rewrites the target to the underlying bus when the cursor's wire is endpoint-connected to it. Wires that merely cross a bus mid-path still select normally on click.

## 0.1.0

### Minor Changes

- [`9661e98`](https://github.com/NovaShang/sldeditor/commit/9661e9814e7e5f57a8170c88a30b03b472531664) Thanks [@NovaShang](https://github.com/NovaShang)! - Edit wire paths with vertex/midpoint handles. Selecting a wire reveals draggable corner handles (orthogonal-constrained) and segment midpoints that bend a segment perpendicular to its axis; double-click a vertex to remove it. A new "Reset to auto-route" action in the contextual toolbar clears the manual path.

  Manual paths now track their connected elements: the compiler rebases the first/last point of `Wire.path` to the current terminal/bus world coords on every compile, and `normalizePath` (new in `src/model/wire-path.ts`) folds duplicates, removes collinear runs, and converts any diagonal segment into an L-corner — so user edits and persisted legacy paths both render cleanly.

  `deleteSelectedWire` now freezes the auto-laid-out positions of the non-bus elements it touches into `diagram.layout`, matching the existing behavior of `deleteSelectedNode`. Removing the wire that anchors a downstream element to a bus no longer causes that element to relocate.

## 0.0.2

### Patch Changes

- [`cf59604`](https://github.com/NovaShang/sldeditor/commit/cf596043472caec8572b5491ac199992809d9ad2) Thanks [@NovaShang](https://github.com/NovaShang)! - Include element labels and free text annotations in SVG/PNG exports — previously only DXF carried them, leaving the raster/vector outputs missing the IDs, showOnCanvas params, and any notes the user dropped via the text tool. `downloadSvg` / `downloadPng` now honor `labelMode` and accept an `annotations` array (defaults wired through `ExportMenu`). Label/annotation positioning matches the canvas exactly because all three surfaces — `AnnotationLayer`, DXF, SVG — now share a single helper module.
