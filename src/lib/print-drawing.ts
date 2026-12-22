/**
 * The browser's own Print (Ctrl/Cmd+P) puts the drawing on paper, not the
 * application around it.
 *
 * `beforeprint` is the last moment the page can change, so the pages are
 * built there: one per drawing sheet at its paper size, or the whole drawing
 * fitted to a single page when it has no sheets. A print-only stylesheet
 * hides everything else, and all of it is gone again on `afterprint`.
 */

import type { InternalModel } from '../compiler/internal-model';
import { paperMm, type DiagramFile } from '../model';
import { buildExportSvg, type ExportOptions } from './export-image';
import { sheetExportOptions } from './export-sheets';

export interface PrintPages {
  /** Page sizes and visibility rules. */
  css: string;
  /** One standalone SVG per page. */
  pages: string[];
}

/** Margin around a drawing that has no sheet of its own. */
const LOOSE_MARGIN_MM = 10;

export function buildPrintPages(d: DiagramFile, internal: InternalModel): PrintPages {
  const base: ExportOptions = {
    title: d.meta?.title,
    labelMode: d.meta?.labelMode,
    labelFontSize: d.meta?.labelFontSize,
    annotations: d.annotations,
    sheets: d.sheets,
    titleBlock: d.meta?.titleBlock,
  };
  const css = [
    '@media screen{.ole-print{display:none!important}}',
    '@media print{',
    'html,body{height:auto!important;overflow:visible!important;margin:0!important;padding:0!important;background:#fff!important}',
    'body>*:not(.ole-print){display:none!important}',
    '.ole-print-page{overflow:hidden;break-inside:avoid;break-after:page}',
    '.ole-print-page:last-child{break-after:auto}',
    '.ole-print-page svg{display:block;width:100%;height:100%}',
    '}',
  ];
  const sheets = d.sheets ?? [];
  if (sheets.length === 0) {
    const svg = buildExportSvg(internal, base);
    const [, w, h] = /viewBox="\S+ \S+ (\S+) (\S+)"/.exec(svg) ?? [];
    const landscape = Number(w) >= Number(h);
    css.push(
      `@page{size:${landscape ? 'landscape' : 'portrait'};margin:${LOOSE_MARGIN_MM}mm}`,
      // A hair short of the page, or rounding pushes out an empty second one.
      '.ole-print-page{width:100%;height:calc(100vh - 1mm)}',
    );
    return { css: css.join('\n'), pages: [svg] };
  }
  const pages = sheets.map((sheet, i) => {
    const [w, h] = paperMm(sheet.paper, sheet.orientation);
    css.push(
      `@page ole-sheet-${i}{size:${w}mm ${h}mm;margin:0}`,
      `.ole-print-page:nth-child(${i + 1}){page:ole-sheet-${i};width:${w}mm;height:${h - 0.5}mm}`,
    );
    return buildExportSvg(internal, { ...base, ...sheetExportOptions(sheet) });
  });
  return { css: css.join('\n'), pages };
}

/** Put the pages in the document; the returned function takes them out. */
export function mountPrintPages({ css, pages }: PrintPages): () => void {
  const style = document.createElement('style');
  style.textContent = css;
  const box = document.createElement('div');
  box.className = 'ole-print';
  box.setAttribute('aria-hidden', 'true');
  box.innerHTML = pages
    .map((svg) => `<div class="ole-print-page">${svg.replace(/^<\?xml[^>]*\?>\s*/, '')}</div>`)
    .join('');
  document.head.appendChild(style);
  document.body.appendChild(box);
  return () => {
    style.remove();
    box.remove();
  };
}
