---
"sldeditor": minor
---

Properties and ratings

- Ratings come right under the name, colour and size last and folded. The id a device shows on the drawing is its name in the panel too, not grey placeholder text. A switch reads Closed or Open, a fuse Intact or Blown, a transfer switch Normal, Emergency or Off.
- Several objects can be edited at once: the panel shows the ratings, state, label and note they share, "Mixed" where they differ, and one edit goes to all of them in one undo step. Units are converted where kinds store them differently. Buttons narrow a mix down to one kind. The wires between the selected devices take a cable in the same place.
- New ratings, empty until filled in and printed once they are: voltage and short-circuit level of a supply; rated current, short-time withstand and SCCR of a busbar; impedance and vector group of transformers, and the ratings of three-winding and auto-transformers; the IEC and the UL ratings of surge arresters (Ur, Uc, Up… and MCOV, VPR…); ratio, accuracy and burden of instrument transformers; kVA, voltage and power factor of generators; current and horsepower of motors, drives and soft starters; fuse class and breaking capacity; frame size of breakers; current, utilization category and NEMA size of contactors; rated current of load, DC, transfer and fuse switches and reclosers; coil voltage; overload setting.
- A wire has a cable type and a cross-section (`Wire.params`), printed beside the line under its label.
- On a drawing to ANSI one quantity is written the American way: `5.75%Z`, `500MVAsc`, `28A FLA`, `400AF`, `480V`. A rating that comes from one standard's own tests (Up or VPR, Uc or MCOV, Icw or SCCR, gG or class J, T2 or Type 2) keeps its mark whatever the drawing's standard is; the panel offers those of the drawing's standard and any that has a value. The rule is at `LibraryParamField.ansi`.
- A cross-section keeps the unit it was entered in: `2` on an ANSI drawing is stored as `2 AWG`, `95` on an IEC one as `95 mm²`.
- A field takes back what the drawing prints and any unit of the same quantity (`400AF`, `25000 A` in kA, `1.6 kA` in A, `1/2` HP, `3P+N`). A number alone is in the unit beside the field, which is no longer remembered from the last device. A value a thousand times off is asked about; a negative one or a power factor over 1 is refused.
- Volts below 1 kV read and write as volts on ANSI drawings. A busbar in an existing drawing keeps its text until its voltage is entered again.
- A label with new ratings, and the cable of a wire, go to the nearest place clear of wires and other text when their usual one is taken. All other labels stay where they are.
- Existing drawings look and export as before. New params are declared `showOnCanvas: 'listed'` and print only where the object lists them in `labelParams`; every edit through the store keeps that list. A value an older file holds under such a name is shown in the panel with a button that puts it on the drawing. New exports: `wireParams`, `paramLines`.
