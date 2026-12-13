---
"sldeditor": minor
---

Fit drawing to sheet. The sheet inspector's fit button now sizes the frame so the drawing fills the sheet's drawing area at the exact ratio, instead of rounding up to the next "nice" enlargement (which could print everything up to ~20 % smaller than the paper allows). A drawing smaller than the paper now gets a frame smaller than the paper (`SHEET_SCALE_MIN` is 0.5, shown as "2 : 1"), so it prints larger instead of sitting in a corner. With a single sheet, the whole drawing is fitted, so parts left outside the frame are pulled in.

New store action `fitDrawingToSheet(id, { paper?, orientation?: 'landscape' | 'portrait' | 'auto', labels? })`: one undo entry; `'auto'` picks the orientation the drawing prints larger on; `labels` raises `meta.labelFontSize` when labels would print under 1.8 mm (never lowers it). New model helpers: `fillScale`, `fitBoxToSheet`, `legibleLabelFont`, type `SheetFit`. `fitSheet` is unchanged.
