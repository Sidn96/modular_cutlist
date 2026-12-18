import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { fmtMm, type PlanOutput } from '@panelura/contracts';

const MM = 72 / 25.4;
const A4: [number, number] = [210 * MM, 297 * MM];

/**
 * Label stock. A4 sheets match common sticker sizes (24-up 70 x 37 mm,
 * 65-up 38.1 x 21.2 mm); thermal prints one 100 x 50 mm label per page.
 * Margins centre the grid on the sheet. Print at 100% scale ("actual size").
 */
export const LABEL_FORMATS = {
  'a4-24': { name: 'A4, 24 per sheet (70 x 37 mm)', page: A4, cols: 3, rows: 8, w: 70, h: 37 },
  'a4-65': { name: 'A4, 65 per sheet (38.1 x 21.2 mm)', page: A4, cols: 5, rows: 13, w: 38.1, h: 21.2 },
  'thermal-100x50': { name: 'Thermal roll, 100 x 50 mm', page: [100 * MM, 50 * MM] as [number, number], cols: 1, rows: 1, w: 100, h: 50 },
} as const;
export type LabelFormat = keyof typeof LABEL_FORMATS;
export const LABEL_FORMAT_IDS = Object.keys(LABEL_FORMATS) as [LabelFormat, ...LabelFormat[]];

export interface LabelMeta {
  projectName: string;
  revision: number;
  /** Opened by the QR code: the part in the project, for signed-in team members only. */
  partUrl: (panelId: string) => string;
}

/** Draw a QR code as filled squares (one rectangle per horizontal run of dark modules). */
function drawQr(doc: PDFKit.PDFDocument, text: string, x: number, y: number, size: number) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const quiet = 1;
  const cell = size / (n + 2 * quiet);
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!modules.get(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < n && modules.get(r, c)) c++;
      doc.rect(x + (start + quiet) * cell, y + (r + quiet) * cell, (c - start) * cell, cell);
    }
  }
  doc.fillColor('#000').fill();
}

/**
 * One label per physical part, in sheet order, so labels can be stuck on as
 * parts come off the saw. Deterministic: no clocks in the document.
 */
export function labelsPdf(plan: PlanOutput, format: LabelFormat, meta: LabelMeta): Promise<Buffer> {
  const f = LABEL_FORMATS[format];
  const doc = new PDFDocument({
    size: f.page,
    margin: 0,
    autoFirstPage: false,
    info: { Title: `${meta.projectName} — part labels`, Creator: 'Panelura', CreationDate: new Date(0), ModDate: new Date(0) },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const panels = new Map(plan.cabinet.panels.map((p) => [p.id, p]));
  const parts = plan.nest.sheets.flatMap((s) => s.placements.map((p) => ({ p, s })));
  const perPage = f.cols * f.rows;
  const w = f.w * MM;
  const h = f.h * MM;
  const left = (f.page[0] - f.cols * w) / 2;
  const top = (f.page[1] - f.rows * h) / 2;
  const small = f.h < 30;
  const pad = (small ? 1.5 : 2.5) * MM;

  parts.forEach(({ p, s }, i) => {
    const slot = i % perPage;
    if (slot === 0) doc.addPage();
    const x = left + (slot % f.cols) * w;
    const y = top + Math.floor(slot / f.cols) * h;
    const panel = panels.get(p.panelId)!;
    const qr = h - 2 * pad;
    const textW = w - qr - 3 * pad;
    const size = `${fmtMm(panel.cutLength)} x ${fmtMm(panel.cutWidth)} x ${fmtMm(panel.thickness)}`;

    if (format !== 'thermal-100x50') doc.rect(x + 0.5, y + 0.5, w - 1, h - 1).lineWidth(0.25).strokeColor('#bbb').stroke();
    drawQr(doc, meta.partUrl(p.panelId), x + w - pad - qr, y + pad, qr);

    const tx = x + pad;
    let ty = y + pad;
    const line = (text: string, font: string, pt: number) => {
      doc.font(font).fontSize(pt).fillColor('#000').text(text, tx, ty, { width: textW, height: pt * 1.2, lineBreak: false, ellipsis: true });
      ty += pt * 1.2;
    };
    if (small) {
      line(p.key, 'Helvetica-Bold', 7);
      line(size, 'Helvetica', 5.5);
      line(panel.edges.length ? `Band ${panel.edges.join(' ')}` : 'No band', 'Helvetica', 5.5);
    } else {
      const big = format === 'thermal-100x50';
      line(p.key, 'Helvetica-Bold', big ? 16 : 10);
      line(p.label, 'Helvetica-Bold', big ? 10 : 7.5);
      line(`${size} mm`, 'Helvetica', big ? 10 : 7.5);
      line(s.materialName, 'Helvetica', big ? 8.5 : 6.5);
      line(`Band: ${panel.edges.join(' ') || 'none'}`, 'Helvetica', big ? 8.5 : 6.5);
      if (p.grain) line('Grain along length', 'Helvetica', big ? 8.5 : 6.5);
      line(`${s.offcutId ? 'Offcut' : 'Sheet'} ${s.index} · ${meta.projectName} r${meta.revision}`, 'Helvetica', big ? 7.5 : 5.5);
    }
  });
  if (parts.length === 0) {
    doc.addPage();
    doc.font('Helvetica').fontSize(9).text('No parts to label.', 10, 10);
  }
  doc.end();
  return done;
}
