---
"sldeditor": minor
---

A circuit is added from the plus at a busbar: picked from a list or typed in one line ("EV charger 11 kW 25 m"), shown before it is made, sized, on the least loaded phase. The main switch is checked with it. Loads have a demand factor (`demand`) that counts for what is added up above their circuit, and residual current devices a type (`rcdType`).

A click on a part of a circuit shows the card of the circuit, a second one that of the part; what is selected, dragged and deleted stays the part. `useCircuitInHand` and `circuitInHand` tell a host. A full sheet offers the next paper size or a new sheet that carries the busbar on, for one circuit as for a pasted list. New breakers always get a name.

Changed for existing drawings: `demand` of a busbar is now called "Simultaneity factor". In the current of a switch a vehicle charger without a power factor counts with 1 instead of 0.9.
