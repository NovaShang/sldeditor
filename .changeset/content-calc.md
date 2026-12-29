---
"sldeditor": minor
---

Breakers and cables can be worked out from the load, the length and the drawing standard, and are kept up to date (`autoParams`): IEC 60364 or NEC, several motors on one breaker each by its own rule, vehicle chargers, fuses. An estimate by the reference tables, with what was taken for granted. The way of the supply can be followed across sheets, over off-page arrows and `fedFrom` links, with currents, voltage drop and what stops when a device is opened. `sldeditor/load-calc` is the load calculation on its own.

Changed for existing drawings: a feeder that goes to another board over off-page arrows of one name is now in the circuit list. It was taken for a section switch between the two busbars and left out. In the drawing check, transformers one above the other are no longer taken as parallel, each carries the whole load behind it, so one that is too small is now reported.

With demand or simultaneity factors, or boards linked by `fedFrom`, the load sums of the drawing check follow the supply trace: factors, links and the switches as drawn. Drawings without them keep their figures. A main switch is compared with the current it would be chosen for: 125 % of continuous loads (NEC), motors with their losses.
