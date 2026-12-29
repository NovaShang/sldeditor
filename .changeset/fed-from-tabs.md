---
"sldeditor": minor
---

Single-line diagrams: the card of a circuit, load, switch, transformer or busbar says where it is fed from and what it feeds. The way to the supply lights up over all sheets, each level with its current and rating; what is too small is marked, with the change that puts it right. With two supplies it says which one feeds now. "Feeds" lists what opening something affects by the drawing: first, in amber, what may stay on, then what goes off, apart where another supply is drawn; the list can be exported. A board whose feeder the drawing does not name asks once and keeps the answer (`Element.fedFrom`). Seen from far, every sheet has its number over it. In the read-only view the tabs are there to read.

A source symbol that is named after something on the drawing ("From F6") is offered to be linked to that circuit. A board on another sheet that is drawn with an unnamed source of its own is mentioned as not counted. Vehicle chargers count with a power factor of 1 everywhere, also in the load of transformers in the drawing check.

The list is for reading the drawing. It always carries the warning that it is no switching order and no proof that anything is dead, and names nothing to operate. Whatever is not certain (automatic changeovers, UPSs, inverters, a second supply, contactors without a position) counts as what may stay on. A copied board does not keep the feeder of the original.
