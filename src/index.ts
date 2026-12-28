import './styles.css';
import { usePanels } from './hooks/use-panels';

export { OneLineEditor } from './OneLineEditor';
export type { OneLineEditorProps } from './OneLineEditor';
export type { OneLineEditorProps as SldEditorProps } from './OneLineEditor';

// Read-only runtime viewer + the data-binding layer it evaluates. The
// binding helpers are pure so a host can author bindings in its own UI (or
// from an agent) and run them through its own undo history.
export { OneLineViewer } from './OneLineViewer';
export type { OneLineViewerProps, OneLineViewerApi } from './OneLineViewer';
export { createStaticTagSource, toTagValue } from './runtime/tag-source';
export type { TagSource, StaticTagSource } from './runtime/tag-source';
export {
  resolveBindings,
  bindingsOf,
  upsertBinding,
  removeBindings,
} from './runtime/bindings';
export type { ResolvedElementProps } from './runtime/bindings';

export type {
  AlarmLevel,
  Annotation,
  AnnotationFill,
  AnnotationId,
  AnnotationKind,
  AnnotationPatch,
  AnnotationStroke,
  AnnotationStrokeWidth,
  BindableProp,
  Binding,
  BoxAnnotation,
  Bus,
  BusId,
  BusLayout,
  DiagramColor,
  DiagramFile,
  DiagramMeta,
  DiagramType,
  DiagramVersion,
  Element,
  ElementId,
  EllipseAnnotation,
  EnclosureAnnotation,
  Junction,
  JunctionId,
  JunctionLayout,
  LibraryEntry,
  LibraryLabelAnchor,
  LibraryParamField,
  LibrarySource,
  LibraryStateField,
  LibraryStretchable,
  LibraryTerminal,
  LibraryAuxTerminal,
  TerminalRole,
  LineAnnotation,
  LineArrow,
  Mapping,
  NodeId,
  Orientation,
  ParamValue,
  PinName,
  CablePlace,
  Placement,
  Provenance,
  RectAnnotation,
  TableAnnotation,
  Tag,
  TagPrimitive,
  TagQuality,
  TagType,
  TagValue,
  TextAnnotation,
  TerminalRef,
  Wire,
  WireEnd,
  WireId,
} from './model';

export { annotationKind, isTextAnnotation } from './model';

// Drawing sheets (paper frames + title block). Geometry and the shared
// title-block layout, so a host can lay out pages (PDF) exactly as drawn.
export type {
  Sheet,
  PaperId,
  PaperSeries,
  TitleBlockLogo,
  TitleBlockCell,
  SheetOrientation,
  SheetFit,
  TitleBlockShared,
  TitleBlockField,
  SheetOwnField,
  SheetSharedField,
  SheetPrimitives,
  SheetFieldLabels,
} from './model';
export {
  PAPER_MM,
  PAPER_ORDER,
  PAPER_LABEL,
  paperSeries,
  paperSeriesOrder,
  defaultPaperSeries,
  largerPapers,
  usesLetterPaper,
  isPaperId,
  isInchPaper,
  paperSizeText,
  printedSizeText,
  sheetMarginMm,
  titleBlockSize,
  titleBlockLogo,
  LOGO_MAX_CHARS,
  UNITS_PER_MM,
  MM_PER_UNIT,
  NICE_SCALES,
  SHEET_OWN_FIELDS,
  SHEET_SHARED_FIELDS,
  TITLE_BLOCK_FIELDS,
  isTitleBlockField,
  normalizeTitleBlockFields,
  PRINT_TEXT_MIN_MM,
  PRINT_TEXT_TARGET_MM,
  PRINT_STROKE_MIN_MM,
  clampSheetScale,
  paperMm,
  sheetRect,
  sheetContentArea,
  formatSheetScale,
  printedMm,
  labelFontForPrint,
  fitScale,
  FIT_MARGIN_MM,
  fillScale,
  fitBoxToSheet,
  legibleLabelFont,
  sheetAroundBox,
  sheetIndexAt,
  migrateLegacyFrame,
  pruneStaleLayout,
  sheetPrimitives,
  DIAGRAM_TYPES,
  diagramTypeOf,
  isCircuitDiagram,
  entryFitsDiagramType,
  pinLabelOf,
  allTerminals,
  terminalRole,
  numberWiresByPotential,
  isWireNumber,
  // What a new drawing starts with: hops, and the symbols of the user's region.
  defaultSymbolStandard,
  newDrawing,
} from './model';

// Named ink palette — exposed so an embedding app can offer the same six
// colours in its own UI (and resolve them for its own export paths) instead
// of hard-coding hex values that would drift from the editor's.
export { COLOR_ORDER, NAMED_COLORS, dxfColor, exportInk, inkClass } from './lib/colors';
export { useHostActions } from './hooks/use-host-actions';
export { showHealthNow } from './health/pace';
/** 'mod+shift+S' as the user's keyboard and the editor's language write it:
 *  "⌘⇧S", "Strg+Umschalt+S". For the shortcuts in a host's own menus. */
export { shortcut as shortcutLabel } from './i18n';
/** Open the drawing settings (type, symbol standard, labels, wire crossings),
 *  for an entry in the host's own menu. */
export const openDrawingSettings = (): void => usePanels.getState().setSettingsOpen(true);
// What an assistant's answer changed, framed on the drawing with a word to each
// (a circuit is one frame) until something is selected or marked again.
export { markChanges, clearMarks } from './canvas/marks';
export type { Mark } from './canvas/marks';
/** What the property card is headed by: "F2 Socket outlet". Null when nothing
 *  is selected. For the line that says what a message is about. */
export { useSelectionTitle } from './components/shell/selection-title';
// The whole circuit that is selected, if one is.
export { useSelectedCircuit } from './components/shell/CircuitCard';
// The parts the bars and menus of the shell are made of, for a host's own bar
// beside them. Outside the editor they need the class `ole-shell` around them.
export { MenuItem, MenuSeg, MenuSwitch, ShellMenu } from './components/shell/ShellMenu';
export { fitToSheetSoon, goToSheet, useSheetInView } from './canvas/sheet-nav';
export { useOnboarding } from './hooks/use-onboarding';
export type { HostActions, HostMenuItem } from './hooks/use-host-actions';
export type { ColorSpec } from './lib/colors';
// Circuit diagrams: the IEC 60445 conductor presets (colour + designation)
// the wire and rail inspectors offer, so a host's agent writes exactly the
// same pairs.
export {
  CONDUCTOR_PRESETS,
  RAIL_PRESETS,
  applyConductor,
  applyRailPreset,
  longestWire,
  nodeHasConductor,
  railHasPreset,
  wireHasConductor,
} from './lib/conductors';
export type { ConductorPreset, RailPreset } from './lib/conductors';
// Gates on a document-defined symbol. Exported because the app that hosts the
// agent is the one that has to run them before a generated kind reaches a file.
export {
  ALLOWED_ELEMENTS,
  ALLOWED_ATTRS,
  sanitizeSymbolSvg,
  validateCustomKind,
} from './lib/custom-kind';
export type { SanitizeResult, KindProblem } from './lib/custom-kind';

// Compiler / runtime model — exported so library consumers can build their
// own renderers or analysis tools on top of the same DiagramFile pipeline.
export {
  compile,
  LIBRARY,
  getLibraryEntry,
  mergeCustomKinds,
  isCustomKind,
  CUSTOM_KIND_PREFIX,
  emptyInternalModel,
  resolvePlacement,
  transformPoint,
  transformOrientation,
  orientationVec,
} from './compiler';
export type {
  BusGeometry,
  ConnectivityNode,
  Diagnostic,
  InternalModel,
  ResolvedBus,
  ResolvedElement,
  ResolvedJunction,
  ResolvedPlacement,
  TerminalGeometry,
  WireRender,
} from './compiler';

export { useEditorStore, createEditorStore, soleSelectedAnnotation } from './store';
export type { EditorState } from './store';

// Drafts — the browser-side copy of the drawing and the ring of previous ones,
// for hosts that open their own documents in the same store.
export {
  setDraftPersistence,
  stashDraft,
  listDraftBackups,
  restoreDraftBackup,
  hasDiagramContent,
  isUntouchedTemplate,
  withBackupRoom,
} from './store';
export type { DraftBackup } from './store';

// ID allocator — for embedding apps (e.g. AI agents) that build elements
// programmatically and need to mint stable ids without colliding with the
// existing diagram. `wireIdFromEnds` produces deterministic content-hash
// WireIds so the same endpoint pair always maps to the same id.
// `newCircuitTag` / `newPlacedElement`: the IEC 81346 tag (-KM2) a circuit
// diagram's device gets when placed by hand.
export {
  circuitTagCode,
  newAnnotationId,
  newBusId,
  newCircuitTag,
  newElementId,
  newJunctionId,
  newPlacedElement,
  wireIdFromEnds,
} from './store/id-allocator';

// Locale store — exposed so embedding apps can sync the editor's UI language
// with their own i18n system.
export { useLocale } from './i18n';
export type { Locale } from './i18n';

// Theme primitives — exposed so embedding apps can drive color mode (the
// `theme` prop on `<OneLineEditor>` covers the common case; `applyTheme` is
// here for hosts that need to flip the editor's theme outside the React tree,
// e.g. before the editor mounts to avoid a flash of the wrong palette).
export { applyTheme, getInitialTheme } from './hooks/use-theme';
export type { Theme } from './hooks/use-theme';

// Optional toolbar widgets — file ops + image export. For embedding apps that
// want a "local file" mode without their own persistence layer.
export { FileMenu, type FileMenuProps } from './components/FileMenu';
export {
  useFileActions,
  useFileShortcuts,
  type FileActions,
  type FileBackupItem,
} from './hooks/use-file-actions';
export { ExportMenu } from './components/ExportMenu';

// Viewport helpers — embedders that perform programmatic edits (AI tool
// calls, importing from another format, etc.) can call `fitToContentSoon`
// to reset the canvas to fit the new diagram once the DOM updates settle.
export { fitToContent, fitToContentSoon, fitToWorldRect } from './canvas/fit-to-content';
export { sheetFieldLabels, sheetOfText } from './i18n/sheet-labels';

// Image export primitives — exposed so consumers (e.g. cloud apps with their
// own naming/persistence) can build their own export UI on top of the same
// SVG/PNG pipeline the bundled ExportMenu uses.
export { buildExportSvg, downloadSvg, downloadPng } from './lib/export-image';
export { buildExportDxf, downloadDxf } from './lib/export-dxf';
export { setFileSaver, getFileSaver, saveFile, anchorDownload } from './lib/file-saver';
export type { FileSaver } from './lib/file-saver';
export type { DxfExportOptions } from './lib/export-dxf';
// Where each element's label block is drawn (world rectangles, the extents the
// exporters frame) — for hosts checking labels for collisions.
export { elementLabelBoxes } from './lib/element-labels';
export type { LabelBox } from './lib/element-labels';

// Power ratings (W/kW/MW, VA/kVA/MVA, var/kvar/Mvar): what a canvas label
// prints for a param, and conversions to the library's stored unit — for
// hosts that read or write params outside the property panel.
export {
  convertPower,
  displayPowerUnit,
  formatParamValue,
  parsePowerInput,
  powerUnitChoices,
} from './lib/power-units';

// Params: what a device, busbar or wire prints for them, and the params a wire
// takes (a device's are in its `LIBRARY` entry, a busbar's in `busbar`).
export { paramLines } from './lib/param-labels';
export { wireParams } from './model';

// Drawing health check — the same report the canvas markers and checks panel
// show, for hosts that want it elsewhere (an AI agent reading the drawing,
// analytics). Pure: pass the document and its compiled model.
export { checkHealth, parseRatio, sameVoltageLevel } from './health';
export type { HealthCode, HealthIssue, HealthReport, HealthSeverity, LoadSummary } from './health';
export type { HealthEvent } from './hooks/use-host-actions';
export type { GestureId, ToolUseEvent } from './hooks/use-tool-use';
// Wires drawn through a symbol or over a pin they are not joined to: the test
// behind the `wire-crosses` issue, with the symbol, the pins and the spot, for
// hosts that have to say what to do about it (an AI agent's layout check).
// Wires of older drawings keep their lines (see `DiagramMeta.wireRouting`).
// `keepWireRoutes` is for a host that puts an older document in place of the
// open one with `dispatch`: it writes down that its lines are to stay.
export { findReroutable, keepWireRoutes } from './compiler';
export type { Reroutable } from './compiler';
export { findMisreadWires } from './compiler/wire-clearance';
export type { MisreadWire } from './compiler/wire-clearance';
// Will it read on paper: label height and collisions for a sheet or for an
// export without sheets, and the paper that solves both (`applyPrintPlan` on
// the store puts it in place).
export { advisePrint, checkPrint } from './lib/print-check';
export type { PrintCheck, PrintPlan } from './lib/print-check';
export { sheetExportRegion, sheetMinStroke, sheetExportOptions } from './lib/export-sheets';
