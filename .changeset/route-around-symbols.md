---
'sldeditor': minor
---

An automatic wire no longer runs through symbols. Where the plain one-corner route would cross a device (the one it starts from included), a pin it is not joined to, or lie on top of another conductor, it leaves the pin the way the pin faces and goes round, on the side without a device name where there is a choice. Clear wires and hand-drawn routes keep their exact line, in saved drawings too.

The wire you pull and the wires of a device you drag now show the route they will have, and turn amber where a new wire could only run across a symbol. The drawing check lists such wires (`wire-crosses`); `findMisreadWires` gives hosts the same result with the symbol, the pins and the spot.
