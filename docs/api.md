# API reference

Everything exported from `sldeditor`. The canonical source is [`src/index.ts`](../src/index.ts); this page groups the exports by what you'd reach for.

---

## `<OneLineEditor>`

The full editor surface. Renders the canvas, palettes, toolbars, panels, and registers keyboard shortcuts.

```tsx
import { OneLineEditor, type OneLineEditorProps } from 'sldeditor';

<OneLineEditor
  className="h-screen w-screen"
  diagram={initialDiagram}
  locale="en"
  theme="dark"
/>
```

### Props (`OneLineEditorProps` / alias `SldEditorProps`)

| Prop | Type | Notes |
|---|---|---|
| `className` | `string?` | The root div always has `ole-root` and fills its container (`width: 100%; height: 100%` at zero specificity, so your own class or inline style wins). |
| `diagram` | `DiagramFile?` | Initial state. **Only seeded if the store is empty** — preserves in-progress work across remounts. Use the store directly to force-replace. |
| `locale` | `'en' \| 'zh'?` | Force UI language. Falls back to localStorage / `navigator.language`. |
| `theme` | `'light' \| 'dark'?` | Force color mode. Falls back to localStorage / `prefers-color-scheme`. Applied via the `dark` class on `<html>`. |
| `projectName` | `string?` | What the host calls the project. A new first sheet starts with it in the title block; never written over a project name that is there. |
| `onAskAi` | `(text: string) => void` | Offers "Ask AI" beside a selection and gets what the user writes there, see [Asking the host's assistant](#asking-the-hosts-assistant). |
| `printDrawing` | `boolean?` | Default `true`: the browser's Print (Ctrl/Cmd+P) prints the drawing, one page per sheet at its paper size, or fitted to one page when it has no sheets. Applies only while the editor fills at least 60 % of the window, so an editor inside an article does not take over printing that article. `false` leaves printing to you. |

---

## `<OneLineViewer>` — read-only runtime viewer

The editor's canvas without the editing: same layers, same `compile()`, driven by a **private** store (several viewers may share a page with an editor and none of them touch its persisted document). Pan (drag / middle button / space) and zoom (wheel / pinch) work; tools, shortcuts, toolbars, context menu and the grid are absent.

```tsx
import { OneLineViewer, createStaticTagSource, type TagSource } from 'sldeditor';
import 'sldeditor/style.css';

const tags = createStaticTagSource({ 'QF1/health': 'critical', 'QF1/I': 128.4 });

<OneLineViewer
  diagram={diagram}          // a DiagramFile carrying `bindings`
  tags={tags}                // any TagSource — omit for a static drawing
  selectedIds={selected}     // controlled selection (optional)
  onElementClick={(id) => setSelected([id])}
  onBackgroundClick={() => setSelected([])}
  onReady={(api) => (viewer.current = api)}
/>
```

### Props (`OneLineViewerProps`)

| Prop | Type | Notes |
|---|---|---|
| `diagram` | `DiagramFile` | Required. Re-renders (and refits) when the reference changes. |
| `tags` | `TagSource?` | Live data. Bindings resolve against `tags.get()`; the viewer subscribes once to every path the bindings mention and re-resolves at most every 100 ms. |
| `selectedIds` | `string[]?` | Controlled selection. Omit to let `api.select()` drive it. |
| `hoveredId` | `string \| null?` | Controlled hover highlight. `undefined` = follow the pointer. |
| `onElementClick` | `(id, ev) => void` | Click on a device, bus, junction or a device's label. |
| `onElementHover` | `(id \| null) => void` | Pointer entered / left an element. |
| `onBackgroundClick` | `() => void` | Click on empty canvas. |
| `theme` | `'light' \| 'dark'?` | Sets `dark` on the viewer's **own** root, never on `<html>`. Omit to follow a `.dark` ancestor. |
| `className`, `style` | | The root always has `ole-root ole-viewer` and fills its container (`width: 100%; height: 100%` at zero specificity) — give the parent a height, or override with your own class / `style`. |
| `fit` | `boolean?` | Fit the diagram on mount, on diagram change and on resize. Default `true`. |
| `onReady` | `(api: OneLineViewerApi) => void` | Called once per mount. |

### `OneLineViewerApi`

`fit()` refits the whole diagram; `focus(id)` centres and zooms to an element / bus / junction; `select(ids)` replaces the selection (no-op while `selectedIds` is controlled).

### What a binding looks like on screen

All colours are CSS custom properties read with a fallback (`var(--ole-alarm-warn, …)`), so a host sets `--ole-alarm-warn` / `--ole-alarm-alarm` / `--ole-alarm-fault` / `--ole-selection` on any ancestor — its wrapper, `:root`, the viewer's own `style` — and the value is honoured. The defaults live on `.ole-root` as `--ole-alarm-*-default` and are never what you override.

| Prop | Rendering |
|---|---|
| `alarm` | `none` no change; `warn` → `--ole-alarm-warn` (`#faad14`); `alarm` → `--ole-alarm-alarm` (`#fa8c16`); `fault` → `--ole-alarm-fault` (`#f5222d`) and blinks (not under `prefers-reduced-motion`). Colours the symbol stroke **and** the wires leaving it. |
| `value` | Small readout at the symbol's bottom-right, with the `unit` of the tag declared in `diagram.tags`. |
| `badge` | Pill on the symbol's top-right corner; takes the alarm colour when the element is alarmed. |
| `visible` | `false` hides the symbol and its label (wires stay). |
| `label.text` | Replaces the structural label block. |
| quality `bad` / `stale` | Symbol greyed + a `?` marker on its top-left corner. `bad` samples are not applied; `stale` ones are (last known value). |
| selection / hover | `--ole-selection` (falls back to the theme's `--selection`) dashed box; hover recolours the symbol. |

## Data binding: `TagSource`, `resolveBindings`, `upsertBinding`, …

The library never fetches data. A host implements `TagSource` (two methods) over whatever it has — WebSocket, MQTT, polling REST — and the viewer does the rest.

```ts
interface TagSource {
  get(path: string): TagValue | undefined;
  subscribe(paths: string[], onChange: (changes: Record<string, TagValue>) => void): () => void;
}
interface TagValue { v: unknown; q?: 'good' | 'bad' | 'stale'; t?: number }
```

- `createStaticTagSource(initial?)` — in-memory reference implementation with `set(path, value)` / `setMany(values)`; values may be bare primitives or full `TagValue`s (`toTagValue` normalises).
- `resolveBindings(diagram, tags)` → `Record<targetId, ResolvedElementProps>` — pure; what the viewer computes on every update. `quality` is the worst of the target's bound tags, or `'unbound'` when none has a value.
- `bindingsOf(diagram, target)` — the target's bindings.
- `upsertBinding(diagram, binding)` — add, or replace the one on the same `target` + `prop`. Returns a new file.
- `removeBindings(diagram, target, prop?)` — drop one prop's binding or all of the target's. Returns a new file (the same object when nothing matched).

The editor keeps `tags` / `bindings` verbatim and removes a binding only when its target element is deleted.

---

## Diagram store: `useEditorStore`

The single source of truth for the editor. Built on [zustand](https://github.com/pmndrs/zustand) — selector, subscribe, and shallow comparison all work as usual.

```ts
import { useEditorStore, type EditorState } from 'sldeditor';

function Wired() {
  const diagram = useEditorStore((s) => s.diagram);
  return <pre>{JSON.stringify(diagram, null, 2)}</pre>;
}

// Imperative access (e.g. inside event handlers, AI tool callbacks)
useEditorStore.getState().setDiagram(nextDiagram);
useEditorStore.subscribe((s) => console.log('diagram changed:', s.diagram));
```

`EditorState` includes the diagram, selection, viewport, undo stack, and the action creators that mutate them. Inspect [`src/store`](../src/store) for the full shape.

`setDiagram` replaces the document: it clears undo and forgets the open file, so the next save asks where to. For an edit the user can undo, use `dispatch`.

### Editing the selection

What the keyboard, the menu and the selection toolbar do is on the store, each as one undo step:

| Action | What it does |
|---|---|
| `nudgeSelection(dx, dy)` | Moves the selection; calls in quick succession are one undo step. |
| `arrangeSelection(op, grid?)` | `left`, `centerX`, `right`, `top`, `centerY`, `bottom`, `distributeX`, `distributeY`. Devices line up by their pins. |
| `duplicateSelection()` | A copy of the selection as one group at the end of its row, on the same bus. |
| `pasteClipboard({ at, grid, pointed })` | Pastes with its middle at `at`, or beside it when something stands there. `pointed: false`: nobody chose the place, so it keeps off wires and labels too. Without `at`: 20 units off the original. |
| `deleteSelection({ closeWires })` | `closeWires: false` takes the wires of an in-line device away; by default they are closed where that is safe. Returns `true` when a wire was left open because it was not. |
| `changeKind(id, kind)` | Another type in place. Returns `{ loose, removed, dropped }`: wires that now end free, wires taken away for lack of room, ratings the new type does not have. |

### Hints on the drawing

"Not finished yet" hints appear after a pause in the work, when the checks are opened and when the built-in export menu is. If your app has its own export button, call `showHealthNow()` when it is pressed.

### New drawings and drawing settings

`newDrawing(type?, standard?)` returns the empty document File → New starts from: wire hops on, and ANSI symbols where `defaultSymbolStandard()` says so (US, Canada, Puerto Rico, by the time zone of the clock, and by language only when the zone is UTC or unknown; IEC anywhere else). `openDrawingSettings()` opens the settings card (the drawing, its sheet and title block, how it is shown), for an entry in the host's own menu. `useOpenProblems()` is the number the editor's checks button shows and `openChecks()` opens the card behind it (`closeChecks()` puts it away, for a menu to export with: `openBeforeExport` does it by itself): on a phone there is no such button, and the host's menu has the entry. A host with a card for what a picture did not say for certain (`meta.unsure`) sets `useUnsureCard.setState({ open })`: the checks then lead to it and count what is open on all sheets, and call `open()`. `unsureOnSheet(diagram, sheetId)` gives the places of one sheet, the settled ones too.

`shortcutLabel('mod+shift+S')` returns a shortcut as the interface language and the system write it ("Strg+Umschalt+S", "⌘⇧S"), so that a host's own menu matches the editor's.

### Drafts and previous drawings

The store saves its document in the browser whenever the document changes. Each tab keeps its own draft across a reload (`sessionStorage`); a new tab starts from the latest one (`localStorage`). When `setDiagram`, File > Open or File > New replaces a drawing, or another tab takes over the shared draft, the drawing that would be lost goes into a ring of the last 30. Nothing is saved while the editor is `readOnly`.

```ts
import {
  setDraftPersistence, stashDraft, listDraftBackups, restoreDraftBackup, hasContent, hasDiagramContent,
  isBlankPage, isUntouchedTemplate, withBackupRoom,
} from 'sldeditor';

// A host that opens its own (cloud) document in the editor:
setDraftPersistence(false);                     // before setDiagram
useEditorStore.getState().setDiagram(cloudDoc);
// …and when it closes:
setDraftPersistence(true);                      // this tab's draft is back on the canvas

// A template, not the user's work: until its first edit it is never put among the previous drawings.
useEditorStore.getState().setDiagram(template, { template: true });
```

| Function | |
|---|---|
| `setDraftPersistence(on): void` | `false`: the store neither reads nor writes drafts, and `setDiagram` keeps nothing. `true`: resumes and loads this tab's draft into the store, undo cleared. On by default; a repeated call does nothing. Turn it off as well for content that is not the user's work (a demo, an animation), or every `setDiagram` takes a place in the ring. |
| `stashDraft(): boolean` | Puts the current draft into the ring. While persistence is off, or the editor is `readOnly`, that is the stored draft, not the document on the canvas. `true` when the drawing is in the ring; `false` when there was nothing to keep (a blank page, an untouched template) or storage refused it. |
| `isUntouchedTemplate(diagram?): boolean` | The drawing on the canvas (or the given document from the store) was set with `{ template: true }` and is as it came. Survives a reload and holds in other tabs; undoing back to it counts. Replace it without asking. |
| `withBackupRoom(save): boolean` | Runs `save` (a `localStorage` write that returns whether it succeeded). While it fails, the oldest previous drawing is dropped and it runs again. Wrap writes that must not fail because the ring filled the storage the page shares. |
| `listDraftBackups()` | `{ id, savedAt, title, names, elementCount }[]`, newest first. `savedAt` is epoch ms, `title` is `meta.title` or `null`, `names` the first three names in the drawing, `elementCount` counts devices, buses and annotations. |
| `restoreDraftBackup(id): boolean` | Puts a previous drawing on the canvas and the current one into the ring. `false`, with nothing changed, when the entry is gone, the current drawing cannot be kept, persistence is off or the editor is `readOnly`. |
| `hasDiagramContent(diagram): boolean` | Whether there is anything to export or print: devices, buses, junctions, wires, annotations, tables or sheets. |
| `hasContent(diagram): boolean` | Whether anything is drawn. An empty sheet is still a blank page. |
| `isBlankPage(diagram): boolean` | Nobody would miss it: nothing is drawn, and there is at most one sheet, whose title block says only what a new sheet comes with. A blank page is never put among the previous drawings; one with a client, a number, a logo or captions of one's own is. |

`FileMenu` lists the previous drawings; a host menu built on `useFileActions` gets them from `listBackups()` (ready-made `title` and `detail`) and `onRestore(id)`, under `labels.restore`.

---

## Compiler: `compile()`

Turn a `DiagramFile` into an `InternalModel` with resolved placement geometry, terminal positions, and connectivity nodes. Use it when you want to **render** a diagram without the editor (a read-only viewer, an alternative renderer, an analyzer) or **inspect topology** (e.g. find islands).

```ts
import { compile } from 'sldeditor';

const model = compile(diagram);
// model.busses, model.elements, model.wires, model.nodes, model.diagnostics
```

Related exports:

- `LIBRARY` — full element registry (symbol metadata, terminals, params, sources)
- `getLibraryEntry(libraryId)` — look up one entry
- `emptyInternalModel` — sensible empty state
- `resolvePlacement`, `transformPoint`, `transformOrientation`, `orientationVec` — geometry helpers used inside `compile`, exposed for renderers that need the same transforms

Types: `BusGeometry`, `ConnectivityNode`, `Diagnostic`, `InternalModel`, `ResolvedBus`, `ResolvedElement`, `ResolvedPlacement`, `TerminalGeometry`, `WireRender`.

---

### Params on the drawing

A library entry declares its params (`LibraryEntry.params`), the `busbar` entry those of a `Bus`, `wireParams(standard)` those of a `Wire`. What prints beside the object:

| `showOnCanvas` | Prints |
|---|---|
| `true` | whenever it has a value |
| `'listed'` | when it has a value and the object names it in `labelParams` |
| absent | never |

Params declared since 0.52 are `'listed'`, so a file that already carried a value under the same name looks as it did. You rarely write `labelParams`: an edit through the store (`dispatch` included) lists every such param it fills in. Two cases need a host's help:

- You **generate a whole document and load it as a file** or only render it: write `labelParams` yourself, e.g. `{ params: { uk: 6 }, labelParams: ['uk'] }`.
- You **put an older version back through `dispatch`**: `keepWireRoutes(version)` keeps its labels as well as its lines.

`LibraryParamField.ansi` holds the American notation of the same quantity (`uk=6%` / `6%Z`), used when `meta.symbolStandard` is `'ansi'`. `standard` marks a rating that comes from the tests of one standard (`Up`, `VPR`): offered on drawings of that standard, and printed the same on both. A wire's `size` is stored with its unit; `dispatch` adds the one usual for the drawing (mm², or AWG / kcmil) to a bare number whose unit is certain.

An edit through the store also looks for room for the text it enters, and writes what it found to `Element.labelPlace` and `Wire.cablePlace`. You need not write either; leave them on objects you copy or put back. A document without them is drawn with the text in its usual place.

`labelParams` may also name a param that is always printed. It then prints by today's rules (`480V` rather than `0.48kV` on an ANSI busbar), which an edit through the store sees to; without it the text stays as older versions wrote it.

### Automatic values and links between sheets

`Element.autoParams` / `Wire.autoParams` name the params the editor works out itself: `In` and `tripCurve` of the device of a circuit, `size` of its cables. The value is in `params` like any other. Every edit through the store (`dispatch` included) keeps them up to date, in the same undo step, and takes a name off the list when the edit wrote another value there. Without `autoParams` nothing is ever worked out.

`Element.fedFrom`, on the incoming device of a board, is the id of the device of the circuit that feeds it, where the drawing has no wire or off-page connector between the two.

- `sizeCircuit(input)`: one circuit by IEC 60364 or, for `standard: 'ansi'`, by the NEC. `sizingOf(diagram, model, id)`: the same for a circuit that is drawn. Estimates; `assumptions` says what they rest on.
- `resizeAuto`, `withAuto`, `withManual`: work the marked params out, mark them, take the mark off. Each returns a new document.
- `supplyPath(diagram, model, id)`, `suppliedBy(diagram, model, id)`: the way up to the supply, and what the drawing says about opening something. `suppliedBy` is for reading a drawing, not for switching: it names nothing to operate and proves nothing dead. `mayStay` is still connected to a supply, or may be (`still`, contactors without a position in `unset`, an automatic changeover in `auto`); `off` goes off; `offWithOther` goes off and has another supply (`others`) behind an open switch. `incoming` and `outgoing` may keep the two sides live, `now` tells a switch that stands `open` from one without a supply (`dead`), `unset` counts the switches taken as closed, `unlinked` the boards whose supply is not known, `ownSupply` those on further sheets drawn with an unnamed source of their own while a feeder of another sheet could be what feeds them. A source symbol named after a circuit, board or sheet of the drawing ("From F6") is not linked yet: `supplyPath` ends there with `unknownUpstream` and the name in `from`, `upstreamCandidates` puts that circuit first (`named`), and until it is linked it still counts as a supply of its board. With `fedFrom` on it the symbol is the end of that line and no supply. A supply need not be drawn to count: a loose switch, an arrow or a terminal on the supply side, an incomer by its name, a busbar at the top. `noSource` says that this part of the drawing has no source symbol. `openEnds` are the circuits on the side that is cut off whose end is not drawn: any of them may be a supply, so name them. A load held by two supplies is in `mayStay`, whichever is nearer, unless a source on its own section still holds it and the other one reaches it here only over a bus tie, or is solar or a battery: those are only counted, in `elsewhere`. Show it with a warning to check on site and test for voltage.
- `addCircuits(diagram, model, busId, rows)`: a circuit for every row (`{ kind?, name?, kw?, hp?, metres?, phases?, phase?, breaker?, tripCurve?, size?, cableType? }`) at the end of a busbar or in a free slot, on the rows and in the numbering of those beside it. Returns `{ diagram, added, failed }`; rows without room are in `failed` (the editor then offers the next paper size or a new sheet that carries the busbar on), and what a row does not say and cannot be worked out stays open. Dispatch the result as one step, then `watchBoard(busId)` to have the main switch looked at. `rowOfText(readLoadText(text, locale))` makes a row of a typed line: power, length and phases, and `L2`, `C16`, `3G2.5` as phase, breaker and cable. A phase is written as the board names it.
- `phase` of a protective device (`"L2"`, or as the busbar names it) and `demand` (0 to 1, absent = 1) are optional params. `demand` of a load is its demand factor, that of a busbar the simultaneity factor; they multiply, for what is added up above the circuit (main switch, transformer), and never for the circuit's own breaker and cable. A busbar never counts for less than its largest load, and a feeder is never sized below the full current of its largest load. `"50%"` and `"0,5"` are read; what cannot be a factor counts as 1. A level of `supplyPath` says which were used (`factors`, `byFactors` where it is enough only with them), and `withMargin` where only the margins of the estimate make it too small. With factors or `fedFrom` in a drawing the sums of `checkHealth` are those of `supplyPath`. When every single-phase circuit of a board has its phase, the main switch is checked on the line that carries most, else with an even spread (`level.spread`, `level.line`).
- `rcdType` (`AC`, `A`, `F`, `B`) of `rcd`, `rcd-4p` and `gfci-breaker` is the kind of residual current it sees, printed behind the current on an IEC drawing (`30mA A`; `follows` in the library). It is `'listed'`: list it in `labelParams` when you generate a document; `gfci-breaker` has `poles` as well.
- `overloadAbove(diagram, model, busId)`: the first device on the way up that is not enough, also after the main switch was changed.
- `mainSwitchCheck`, `fixesFor`, `upstreamCandidates`, `withFedFrom`, `readLoadText`.

In the editor these are the tabs "Fed from" and "Feeds" in the card of a circuit, a load, a switch, a transformer or a busbar, also with `readOnly`. The way is lit on the drawing with dashed links between the sheets, and a board whose feeder is not known asks for it once: chosen from the likeliest circuits or pointed at on the drawing, and stored as `fedFrom`.

`sldeditor/load-calc` has the arithmetic of a load list alone (`calculate`, `plainNumber`, …) for pages that load without the editor.

### Wire routing in older and generated documents

A wire without a `path` is automatic. How it runs is written in the document, so every renderer agrees:

| Field | Meaning |
|---|---|
| `meta.wireRouting` absent | Every automatic wire takes the plain way, straight or with one corner, whatever lies under it. Documents from before 0.50 look exactly as they did, for good. |
| `meta.wireRouting: 'around'` | A wire whose plain way would cross a symbol, a pin it is not joined to or another conductor goes round it. |
| `route: 'plain'` on a wire | This wire keeps its plain way all the same: a line of an older drawing that nobody has touched. |

You rarely set these. Every edit through the store (`dispatch` included) writes them when the two ways differ: new wires and wires of a moved device are routed, the others stay. Opening writes nothing. Two cases need a host's help:

- You **generate a whole document and load it as a file** (`setDiagram`, the `diagram` prop) or only render it (`compile`): set `meta.wireRouting: 'around'` to get the routing.
- You **put an older version back through `dispatch`**: `dispatch(() => keepWireRoutes(version))` keeps its lines; without it they count as new wires.

`findReroutable(diagram, model)` says which wires would come out better, and `store.rerouteWires(ids)` routes them again in one undo step.

## ID allocation: `newBusId`, `newElementId`, `wireIdFromEnds`

For embedders that mint diagram entities programmatically (importers, AI tool-calls):

```ts
import { newBusId, newElementId, wireIdFromEnds } from 'sldeditor';

const id = newElementId(diagram);   // unique within `diagram.elements`
const busId = newBusId(diagram);
const wireId = wireIdFromEnds(endA, endB); // deterministic content-hash
```

`newElementId(diagram, kind)` gives short IEC 81346 designations (`QF1`, `FU1`, `KM1`), unique in the drawing. A device keeps its id for good: existing ids are never renamed.

A busbar you create on a single-line diagram shows its name only with `showName: true`, which is what the editor's own busbar tool sets. Without it the drawing looks as it did before the setting existed.

`wireIdFromEnds` is stable: the same endpoint pair always produces the same id, so re-running an importer won't create duplicate wires.

---

## Theme: `applyTheme`, `getInitialTheme`

The `theme` prop on `<OneLineEditor>` covers the common path. Use these for **pre-mount** theming (avoid the flash) or to drive theme from outside the React tree:

```ts
import { applyTheme, getInitialTheme, type Theme } from 'sldeditor';

applyTheme(getInitialTheme()); // call as early as possible
```

`applyTheme` adds/removes the `dark` class on `<html>` and writes localStorage.

---

## i18n: `useLocale`

```ts
import { useLocale, type Locale } from 'sldeditor';

const locale = useLocale((s) => s.locale);
useLocale.getState().setLocale('zh');
```

Use this to sync your host app's language picker with the editor.

---

## Bundled toolbar widgets

If the bundled toolbar gives you what you need, you can skip them — they're already rendered inside `<OneLineEditor>`. But if you're building a custom toolbar (or want the file/export UI inside a different chrome), they're available as standalone components:

- `FileMenu` — new / open / save / save-as / recent files (operates on the editor store + browser file APIs)
- `ExportMenu` — SVG / PNG / DXF export

---

## Export primitives

For consumers building their own export UI (e.g. cloud apps with custom file-naming, batch export, cloud upload):

```ts
import {
  buildExportSvg,   // (diagram) => string
  downloadSvg,      // (diagram, filename?) => void
  downloadPng,      // (diagram, filename?, { scale? }) => void
  buildExportDxf,   // (diagram, options?) => string
  downloadDxf,      // (diagram, filename?, options?) => void
  type DxfExportOptions,
} from 'sldeditor';
```

`buildExportSvg(model, { pdfText: true })` prepares the SVG for a PDF set with the built-in fonts (jsPDF, svg2pdf.js): signs those fonts lack, such as Δ, Ω, ≥, √ and →, are drawn as outlines, so the page can stay vector with selectable text. Text in a script of its own (Chinese, Cyrillic, Arabic…) is left as it is and still needs a font.

### Before you print

A wide drawing shrunk onto A4 prints its labels at half a millimetre, and enlarging them can run them into each other. Ask before you write the file:

```ts
import { advisePrint, checkPrint, hasDiagramContent, useEditorStore } from 'sldeditor';

const { diagram, internal, applyPrintPlan } = useEditorStore.getState();
if (!hasDiagramContent(diagram)) return;                 // nothing drawn: say so, write nothing

// Millimetres on paper per canvas unit: the scale your page fit uses.
const mmPerUnit = Math.min(pageWidthMm / drawingWidth, pageHeightMm / drawingHeight);
const { small, labelMm, overlaps } = checkPrint(diagram, internal, mmPerUnit);

if (small || overlaps.length > 0) {
  const plan = advisePrint(diagram, internal);           // smallest paper that reads, A4 upwards ('letter' as third argument: US sizes)
  if (plan) applyPrintPlan(plan);                        // when the user accepts; one undo step
  // null: not even the largest paper of the series is enough, the drawing needs several sheets
}
```

| Function | |
|---|---|
| `checkPrint(diagram, internal, mmPerUnit, sheet?)` | `{ labelMm, small, overlaps }`. `small`: labels print below `PRINT_TEXT_MIN_MM`. `overlaps`: pairs of devices whose labels collide because the labels were enlarged; what already touches at the default size is not counted. |
| `advisePrint(diagram, internal, from?, sheet?)` | `PrintPlan \| null`: paper, orientation, frame and label size with readable labels that stay clear of each other. |
| `useEditorStore.getState().applyPrintPlan(plan, sheetId?)` | Changes that sheet, or adds one, and sets the label size. Returns the sheet's id. |

For a drawing that has sheets, pass the sheet as the last argument and `MM_PER_UNIT / (sheet.scale ?? 1)` as `mmPerUnit`.

### DXF with blocks

`buildExportDxf(model, { blocks: true })` writes one block per symbol kind and one insert per device. The label lines are attributes (`NAME`, then a tag per rating such as `IN`); values the label leaves out are invisible attributes. Block content is on layer 0, colour BYBLOCK, so it follows the insert. Without `blocks` symbols are loose lines and texts.

---

## Viewport helpers: `fitToContent`, `fitToContentSoon`

After a big programmatic edit (loaded a new diagram, ran an importer), call `fitToContentSoon()` to reset the viewport. The `Soon` variant waits a few RAF ticks for the new DOM to attach before measuring.

```ts
import { fitToContentSoon } from 'sldeditor';

useEditorStore.getState().setDiagram(newDiagram);
fitToContentSoon();
```

`fitToSheetSoon()` frames what is being looked at instead: the sheet in view when the drawing has several, else the whole drawing. Call it when the room for the canvas changes. The editor opens on the first sheet by itself.

### Panels that float over the editor

A fit (the Fit button, the automatic fits and these helpers) keeps the drawing clear of whatever covers the canvas. The editor knows its own panels; mark yours with an attribute, and it is measured each time:

| Attribute | Put it on | Effect |
|---|---|---|
| `data-ole-occludes` | a panel at the left or right side, e.g. a chat or a parts list | The drawing is fitted into the width beside it. |
| `data-ole-bottom-chrome` | a bar or sheet along the bottom, in the lower half of the canvas | The drawing is fitted into the height above it. |
| `data-ole-top-chrome` | a bar along the top, in the upper half of the canvas | The drawing is fitted into the height below it. |

```tsx
{chatOpen && <aside className="chat" data-ole-occludes="">…</aside>}
```

Set it on the box that is actually painted, only while the panel is visible. The element can be anywhere in the document. Side panels that together would leave less than 360 px of the canvas free (less than half of it, on a canvas under 720 px) are ignored, so a small window does not squeeze the drawing into a strip. Nothing refits by itself when a panel opens; call `fitToContentSoon()` if you want that. What the user selects slides clear of the editor's own properties panel, and stays clear of marked panels while it does.

### Room for the host's own bars

The editor's bars float 14 px from the edges. In the top row the views (the drawing, the table of its circuits) are in the middle and the settings at the end; below the settings the column of the sheets, with the cards beside it; at the bottom the main toolbar in the middle and the checks at the end. The two in the middle stand in the middle of the editor, whatever a host's panel covers of it. The top start corner is free for the host: mark the bar there `data-ole-top-chrome`, and the views fold to one name with a menu where it reaches them. These custom properties go on any ancestor of the editor:

| Property | Meaning |
|---|---|
| `--ole-start-inset`, `--ole-end-inset` | Width a host panel takes at that side. The cards and the column of the sheets keep to what is left, and the toolbar moves aside until it is 8 px clear of the panel. The drawing still fills the window; mark the panel `data-ole-occludes` as well. |
| `--ole-start-corner` | Width of something the host keeps in the bottom start corner, e.g. a one-line input. The toolbar moves aside for it. |
| `--ole-bottom-inset` | Height the host takes at the bottom. |

What the editor tells the host, for its style sheet:

| Attribute or property | On | Says |
|---|---|---|
| `data-ole-corner-raised` | the toolbar's column | There is no room beside `--ole-start-corner`: lift what stands there above the toolbar. |
| `data-ole-unified-bar` | the toolbar's column | The toolbar is in its phone form. |
| `--ole-nav-full` | the document element | Natural width of the bar with the views in the middle of the top row, with all its words, whether or not it is folded. `0px` where there is none (a circuit diagram, a phone). Fold the host's own bar by it. |
| `--ole-viewbar-width` | the document element | Width of the bar at the top end. |
| `data-ole-view` | the editor's outermost box | `drawing` or `table` (the circuits listed, to be edited there; undo and redo in place of the toolbar). |

```css
.app:has([data-ole-corner-raised]) .ask-line { bottom: 84px; }
```

### Asking the host's assistant

With `onAskAi`, the bar beside a selection starts with "Ask AI", which opens a line to write on; the callback gets the text, and `useEditorStore.getState().selection` says what it is about. `useSelectionTitle()` is that as words ("F2 Socket outlet"). One press on a part of a circuit still selects only that part, but the card, and the title ("F4 Oven, the whole circuit"), are about the whole circuit until the part is pressed again. `useCircuitInHand()`, or `circuitInHand()` outside React, says so: `{ circuit, title, part? }`, null when the selection stands for itself. Give the AI `circuit.ids` then. `markChanges([{ ids, tag }])` frames what the answer changed, with a word to each, until the user selects something; `clearMarks()` takes the frames away.

### Beside the drawing

| Export | What it does |
|---|---|
| `withSizeUnit(size, standard)` | A cross-section with the unit it gets when it is entered (`5G2.5` is stored as `5G2.5 mm²`): for comparing a size with the stored one. |
| `unsureSpots`, `unsureValue`, `withUnsureValue`, `withUnsureKept` | Places of a picture that could not be read for certain, kept in `meta.unsure`: which there are, what the drawing says there, and deciding one or all (use them in `dispatch`). A spot goes when what it is about is deleted or becomes a kind without that param, goes on with the wire that takes over its cable, and is decided when its value is changed anywhere; taking the value away opens it again. |
| `UnsureField`, `useUnsureTitle` | The field to type what such a place is, and what it is called. |
| `showOnDrawing(ids)` | Goes to these: in the part no panel covers, and close enough to read their names. |
| `useSideWindow` | One window beside the drawing: `open({ id, title, hint?, actions?, content, onClose? })`, `close(id?)`. The user resizes it, and its size is kept per `id`. On a phone it fills the screen. |
| `useCardOverride` | A card of yours where the card of the selection stands: `open({ id, title, body, yields?, onClose? })`, `close(id?)`. With `yields` it makes way while something is selected. |
| `useHighlight` | `show({ owner, lit, bad?, dim?, tags?, links?, dimLess?, clearOfNames?, yielding? })` lights up elements, busbars and wires, puts labels beside them and dashed links between them; a tag with `onPress` is a button, one with `tone: 'wrong'` or `'unsure'` a red or amber number; `clear(owner)` takes it away. `dimLess` fades the rest only a little, `clearOfNames` keeps the labels off printed names, `yielding` keeps them off every other device too (smaller, or left out where there is no room), and a link with `curved` goes from side to side on one sheet. Not in exports or on paper. |
| `FixBar`, `FixLine`, `FixHint` | Offer a `Fix`: in a card, with a preview on the drawing before it is confirmed; in a line of text; beside an element. One undo step each. |
| `hasNewBeforeExport({ document?, sheetId? })`, `openBeforeExport({ exports, document?, sheetId?, paper?, fileName? })`, `closeBeforeExport()` | The card before an export. Ask first whether there is something new to say; `document` is your name for the document, so that the same list does not come twice. `exports` are the ways out, `{ format, run }`, the one asked for first: `run` is called inside the press, then the card closes. Never in the read-only view. While the card is open the answer is no, so that a format picked beside it starts at once. It closes when another document is loaded. |
| `prepareBeforeExport({ sheetId?, paper? })` | Works out the answer for the next two calls a little at a time, so that a large drawing does not hold up the page. Resolves false when the drawing changed meanwhile. |
| `openMaterialList({ fileName? })`, `materialList(diagram, internal)` | The material list in the side window, and its lines as data. The rules of counting are at the top of [`material-list.ts`](../src/lib/material-list.ts). |

Call `open` again with the same `id` to change what is shown.

---

## Data-model types

Re-exported from [`src/model`](../src/model) for typed embedders:

- `DiagramFile`, `DiagramMeta`, `DiagramVersion`
- `Bus`, `BusId`, `BusLayout`
- `Element`, `ElementId`
- `Wire`, `WireId`, `WireEnd`
- `Placement`, `Orientation`, `NodeId`
- `TerminalRef`, `PinName`, `ParamValue`
- Runtime: `Tag`, `TagType`, `TagValue`, `TagQuality`, `TagPrimitive`, `Binding`, `BindableProp`, `Mapping`, `AlarmLevel`, `ResolvedElementProps`
- Library types: `LibraryEntry`, `LibraryLabelAnchor`, `LibraryParamField`, `LibrarySource`, `LibraryStateField`, `LibraryStretchable`, `LibraryTerminal`

`LibraryParamField` may carry `options` (the only values the field takes, e.g. trip curves B, C, D, K, Z) and `prefixes` (the numeric field whose printed value it goes in front of: `C` + `16` prints `C16`); `follows` puts a value behind that of another param (`30mA` + `A` prints `30mA A`). Pass them on when you describe the library to an agent. `LibraryTerminal.current` is `'ac'` or `'dc'` where the device itself fixes it.

See [data-model.md](./data-model.md) for the full schema.
