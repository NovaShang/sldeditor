---
"sldeditor": minor
---

Paper, title block and DXF

- US papers: Letter, Legal, Tabloid (Ledger), ANSI C, D and E, ARCH B, C, D, E1 and E, at their exact sizes, with the 0.50 in border and the title-block sizes of ASME Y14.1. They come first on a drawing with ANSI symbols, where Letter is the usual paper, and after a sheet of that series. Existing sheets stay as they are. `advisePrint` moves up within the series of the paper it starts from.
- Click a value in the title block and type; Tab goes to the next one, Enter ends. A new sheet has its project (new prop `projectName`), title, date and scale filled in. "Sheet n of N" can be typed over (`Sheet.sheetNo`). Long text is set smaller or on two lines from the first edit on.
- Company name and logo (`TitleBlockShared.company`, `logo`): a PNG or JPEG kept in the drawing, at most 64 KB, drawn on the canvas and in SVG, PNG, PDF and print. The DXF has the name only.
- Company, logo and people typed once are offered on the next drawing. They stay in this browser (localStorage `sldeditor:title-block`).
- Off-page connectors: continue on another sheet, or pick the partner, in the properties panel.
- Labels that are made larger step aside for each other. A drawing that is only opened stays as it was.
- An empty sheet is no longer reported as too small to read.
- DXF: `buildExportDxf(model, { blocks: true })` writes one block per symbol kind with name and ratings as attributes; the editor's own menu does so. Without the option the file is as before, except that inverters and panelboards, which were missing from it, are now drawn.
- New exports: `paperSeries`, `paperSeriesOrder`, `defaultPaperSeries`, `largerPapers`, `usesLetterPaper`, `isPaperId`, `isInchPaper`, `paperSizeText`, `printedSizeText`, `sheetMarginMm`, `titleBlockSize`, `titleBlockLogo`, `LOGO_MAX_CHARS`.
