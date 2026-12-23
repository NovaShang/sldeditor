---
"sldeditor": patch
---

- DXF text has the size it has on screen. A font size was written as the DXF text height, which CAD programs read as the height of capitals, so all text came out about 40 % too large. Notes and box labels also stand at the right height now, and arrowheads and other filled shapes are solid.
- Connection dots are in the DXF of single-line diagrams too: where the SVG has one, filled, on the layer of the wires.
- Long text in a title block never leaves its cell: up to three lines, broken inside a long word when needed, and cut with an ellipsis when that is still too long. The drawing keeps the full text.
- A logo file over 20 MB is refused as too large instead of unreadable.
