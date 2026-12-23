---
"sldeditor": minor
---

- **A dot always means connected.** A wire dropped on or pulled from a crossing joins every wire there, like the junction tool, and so does a junction or a loose wire end moved or pasted onto a wire. All wires that will be joined light up first.
- A wire that comes to lie under a dot without being joined there is drawn apart from it: it hops the dot where wire hops are on (in exports too), and breaks beside it on the canvas otherwise. The drawing check reports it and can connect it.
- **Deleting a junction keeps the wires that run through it**, with label, cable and colour: a crossing is two crossing wires again, a T loses only its branch. Where two different cables meet the junction stays. Shift + Delete removes the wires too.
- New store action `putJunctionOnWire(id, wire, at)`. `addJunction` and `connectWire` join every wire at the spot; `addJunction` returns the connection point that is there already, if there is one.
