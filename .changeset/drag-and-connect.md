---
"sldeditor": minor
---

Dragging and connecting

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
