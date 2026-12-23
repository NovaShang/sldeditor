---
"sldeditor": minor
---

Properties and ratings

- Ratings come right under the name, colour and size last and folded. The id a device shows on the drawing is its name in the panel too, not grey placeholder text. A switch reads Closed or Open, a fuse Intact or Blown, a transfer switch Normal, Emergency or Off.
- Several objects can be edited at once: the panel shows the ratings, state, label and note they share, "Mixed" where they differ, and one edit goes to all of them in one undo step. Units are converted where kinds store them differently. Buttons narrow a mix down to one kind. The wires between the selected devices take a cable in the same place.
- New ratings, empty until filled in and printed once they are: voltage and short-circuit level of a supply; rated current and short-time withstand of a busbar; impedance and vector group of transformers, and the ratings of three-winding and auto-transformers; type, Ur, Uc, In, Imax, Iimp and Up of surge arresters; ratio, accuracy and burden of instrument transformers; kVA, voltage and power factor of generators; current and horsepower of motors, drives and soft starters; fuse class and breaking capacity; frame size of breakers; current, utilization category and NEMA size of contactors; rated current of load, DC, transfer and fuse switches and reclosers; coil voltage; overload setting.
- A wire has a cable type and a cross-section (`Wire.params`), printed beside the line under its label.
- On a drawing to ANSI the ratings go by their American names and marks: `5.75%Z`, `500MVAsc`, `28A FLA`, `MCOV=320V`, `VPR=700V`, `Class J`, `3#4/0 AWG THHN`.
- Voltages can be typed in volts or kilovolts.
- Existing drawings look and export as before. New params are declared `showOnCanvas: 'listed'` and print only where the object lists them in `labelParams`; every edit through the store keeps that list. A value an older file holds under such a name is shown in the panel with a button that puts it on the drawing. New exports: `wireParams`, `paramLines`.
