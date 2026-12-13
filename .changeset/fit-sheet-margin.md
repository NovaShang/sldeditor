---
"sldeditor": patch
---

Fit drawing to sheet now frames the drawing's full ink — device labels at the label size the fit settles on, wires, wire labels and annotations — and keeps a 3 mm paper margin (`FIT_MARGIN_MM`) inside the drawing area, so the outermost busbar or label no longer touches or crosses the frame. `fillScale` and `fitBoxToSheet` take an optional margin in mm.
