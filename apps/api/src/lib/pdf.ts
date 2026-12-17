import PDFDocument from 'pdfkit';
import { fmtMm, type PlanInput, type PlanOutput, type SheetLayout } from '@panelura/contracts';

interface PdfMeta {
  projectName: string;
  revision: number;
  inputHash: string;
}

const A4_LANDSCAPE: [number, number] = [841.89, 595.28];
const M = 36;

/** The standard PDF fonts have no ₹ glyph; "Rs." prints everywhere without embedding a font. */
const rs = (paise: number) => `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Manufacturing pack: summary + BOM, cut list, one page per sheet layout with
 * cut sequence, part labels and an assembly guide. Content depends only on the
 * plan (no clocks), so the same revision always produces the same document.
 */
export function manufacturingPdf(input: PlanInput, plan: PlanOutput, meta: PdfMeta): Promise<Buffer> {
  const doc = new PDFDocument({
    size: A4_LANDSCAPE,
    margin: M,
    info: { Title: `${meta.projectName} — manufacturing pack`, Creator: 'Cut-List Planner', CreationDate: new Date(0), ModDate: new Date(0) },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const materials = [input.cabinet.carcassMaterial, input.cabinet.backMaterial];
  const materialName = (id: string) => materials.find((m) => m.id === id)?.name ?? id;
  const footer = `${meta.projectName} · revision ${meta.revision} · engine ${plan.engineVersion} · input ${meta.inputHash.slice(0, 12)}`;

  const heading = (text: string) => {
    doc.font('Helvetica-Bold').fontSize(16).fillColor('#111').text(text, M, M);
    doc.moveDown(0.5);
  };
  const footerLine = () => {
    doc.font('Helvetica').fontSize(7).fillColor('#777').text(footer, M, A4_LANDSCAPE[1] - M + 8, { lineBreak: false });
  };

  // ---- 1. Summary + BOM
  heading(`${meta.projectName} — manufacturing pack`);
  const c = input.cabinet;
  doc.font('Helvetica').fontSize(10).fillColor('#222').text(
    `${c.name}: ${c.widthMm} W x ${c.heightMm} H x ${c.depthMm} D mm · ${c.backType} back · ${plural(c.shelfCount, 'shelf', 'shelves')} · ${plural(c.doorCount, 'door', 'doors')}\n` +
      `Kerf ${input.nest.kerfMm} mm · sheet trim ${input.nest.trimMm} mm · edge band ${c.edgeBandThicknessMm} mm (${c.edgeBandDeductFromCut ? 'taken off cut size' : 'added to cut size'})`,
  );
  doc.moveDown();
  table(doc, ['Item', 'Quantity', 'Parts', 'Waste', 'Cost'], [
    ...plan.bom.materials.map((m) => [m.name, plural(m.sheets, 'sheet', 'sheets'), String(m.partCount), `${(m.wasteBp / 100).toFixed(1)}%`, rs(m.cost)]),
    [`Edge banding ${c.edgeBandThicknessMm} mm`, `${(plan.bom.edgeBandLength / 10_000).toFixed(2)} m`, '', '', rs(plan.bom.edgeBandCost)],
    ['Total materials', '', '', '', rs(plan.bom.totalCost)],
  ], [300, 110, 70, 70, 110]);
  doc.moveDown().font('Helvetica').fontSize(8).fillColor('#555')
    .text('Costs use catalog prices. Hardware and labour are not included. Waste counts whole sheets bought, including reusable offcuts.');
  footerLine();

  // ---- 2. Cut list
  doc.addPage();
  heading('Cut list');
  table(doc, ['ID', 'Part', 'Qty', 'Material', 'T', 'Finished L x W', 'Cut L x W', 'Grain', 'Band', 'Machining'],
    plan.cabinet.panels.map((p) => [
      p.id, p.name, String(p.qty), materialName(p.materialId), fmtMm(p.thickness),
      `${fmtMm(p.finishedLength)} x ${fmtMm(p.finishedWidth)}`, `${fmtMm(p.cutLength)} x ${fmtMm(p.cutWidth)}`,
      p.grain === 'length' ? 'length' : '-', p.edges.join(' ') || '-', p.machining.join('; ') || '-',
    ]),
    [34, 80, 28, 120, 26, 90, 90, 44, 64, 194],
  );
  doc.moveDown().font('Helvetica').fontSize(8).fillColor('#555')
    .text('All sizes in mm. L runs along the grain. Edge codes: L1/L2 long edges (front edge = L1), W1/W2 short edges.');
  footerLine();

  // ---- 3. Sheets
  for (const sheet of plan.nest.sheets) {
    doc.addPage();
    sheetPage(doc, sheet);
    footerLine();
  }

  // ---- 4. Labels (3 x 8 grid)
  doc.addPage();
  heading('Part labels');
  const parts = plan.nest.sheets.flatMap((s) => s.placements.map((p) => ({ p, s })));
  const cols = 4;
  const lw = (A4_LANDSCAPE[0] - 2 * M) / cols;
  const lh = 58;
  parts.forEach(({ p, s }, i) => {
    const slot = i % (cols * 8);
    if (i > 0 && slot === 0) {
      footerLine();
      doc.addPage();
      heading('Part labels (continued)');
    }
    const x = M + (slot % cols) * lw;
    const y = M + 30 + Math.floor(slot / cols) * lh;
    const panel = plan.cabinet.panels.find((x) => x.id === p.panelId)!;
    doc.rect(x + 2, y, lw - 4, lh - 6).lineWidth(0.5).strokeColor('#999').stroke();
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#111').text(`${p.key}  ${p.label}`, x + 8, y + 5, { width: lw - 16, lineBreak: false });
    doc.font('Helvetica').fontSize(8).fillColor('#333')
      .text(`${fmtMm(panel.cutLength)} x ${fmtMm(panel.cutWidth)} x ${fmtMm(panel.thickness)} mm`, x + 8, y + 19, { lineBreak: false })
      .text(`Sheet ${s.index} · ${s.materialName}`, x + 8, y + 30, { width: lw - 16, lineBreak: false })
      .text(`Band: ${panel.edges.join(' ') || 'none'}${panel.grain === 'length' ? ' · grain along length' : ''}`, x + 8, y + 41, { lineBreak: false });
  });
  footerLine();

  // ---- 5. Assembly guide
  doc.addPage();
  heading('Assembly guide');
  doc.font('Helvetica').fontSize(10).fillColor('#222');
  assemblySteps(input).forEach((step, i) => doc.text(`${i + 1}. ${step}`, { paragraphGap: 6 }));
  footerLine();

  doc.end();
  return done;
}

function assemblySteps(input: PlanInput): string[] {
  const c = input.cabinet;
  const steps = [
    'Check every part against the cut list and labels before assembly. Edge-band all marked edges and trim flush.',
  ];
  if (c.backType === 'grooved') {
    steps.push(`Machine the back grooves in both sides, the top and the bottom: ${c.backMaterial.thicknessMm + 0.5} mm wide, ${c.grooveDepthMm} mm deep, ${c.backSetbackMm} mm from the rear edge.`);
  }
  if (c.backType === 'grooved') {
    steps.push('Fix the bottom between the two sides, flush at the front.');
    steps.push('Slide the back down into the grooves of the sides and bottom.');
    steps.push('Fix the top between the sides, engaging the back in its groove. Check the carcass is square by measuring both diagonals.');
  } else {
    steps.push('Fix the bottom, then the top, between the sides, flush at the front.');
    steps.push('Square the carcass by measuring both diagonals, then fix the back onto the rear edges.');
  }
  if (c.shelfCount > 0) steps.push(`Fit ${plural(c.shelfCount, 'shelf', 'shelves')} at the marked positions.`);
  if (c.toeKickHeightMm > 0) steps.push(`Fix the plinth ${c.toeKickSetbackMm} mm back from the carcass front.`);
  if (c.doorCount > 0) steps.push(`Hang ${plural(c.doorCount, 'full-overlay door', 'full-overlay doors')} with a ${c.doorGapMm} mm gap. Drill hinge cups to the hinge manufacturer's template.`);
  return steps;
}

function table(doc: PDFKit.PDFDocument, header: string[], rows: string[][], widths: number[]) {
  const startX = M;
  let y = doc.y;
  const draw = (cells: string[], bold: boolean) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#111');
    const heights = cells.map((cell, i) => doc.heightOfString(cell, { width: widths[i]! - 6 }));
    const h = Math.max(...heights) + 6;
    if (y + h > A4_LANDSCAPE[1] - M - 10) {
      doc.addPage();
      y = M;
    }
    let x = startX;
    cells.forEach((cell, i) => {
      doc.text(cell, x + 3, y + 3, { width: widths[i]! - 6 });
      x += widths[i]!;
    });
    y += h;
    doc.moveTo(startX, y).lineTo(startX + widths.reduce((a, b) => a + b, 0), y).lineWidth(0.3).strokeColor('#bbb').stroke();
  };
  draw(header, true);
  rows.forEach((r) => draw(r, false));
  doc.y = y + 4;
  doc.x = M;
}

function sheetPage(doc: PDFKit.PDFDocument, s: SheetLayout) {
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#111')
    .text(`Sheet ${s.index} — ${s.materialName} — ${fmtMm(s.sheetLength)} x ${fmtMm(s.sheetWidth)} mm`, M, M);
  doc.font('Helvetica').fontSize(9).fillColor('#333')
    .text(`${s.placements.length} parts · ${(s.utilization * 100).toFixed(1)}% used · kerf ${fmtMm(s.kerf)} · trim ${fmtMm(s.trim)} · ${plural(s.offcuts.length, 'reusable offcut', 'reusable offcuts')} · guillotine-checked, ${s.cuts.length} cuts in order`);

  const top = M + 40;
  const availW = A4_LANDSCAPE[0] - 2 * M;
  const availH = A4_LANDSCAPE[1] - top - M - 20;
  const k = Math.min(availW / s.sheetLength, availH / s.sheetWidth);
  const X = (v: number) => M + v * k;
  const Y = (v: number) => top + v * k;

  doc.rect(X(0), Y(0), s.sheetLength * k, s.sheetWidth * k).fillAndStroke('#f3eee6', '#8a7f6e');
  doc.rect(X(s.trim), Y(s.trim), (s.sheetLength - 2 * s.trim) * k, (s.sheetWidth - 2 * s.trim) * k).dash(3, { space: 2 }).strokeColor('#b3a896').stroke().undash();
  for (const o of s.offcuts) {
    doc.rect(X(o.x), Y(o.y), o.w * k, o.h * k).fillAndStroke('#e3f4e9', '#1e8a4c');
    doc.font('Helvetica').fontSize(6).fillColor('#1e8a4c').text(`offcut ${fmtMm(o.w)} x ${fmtMm(o.h)}`, X(o.x) + 2, Y(o.y) + 2, { width: o.w * k - 4, lineBreak: false });
  }
  for (const p of s.placements) {
    doc.rect(X(p.x), Y(p.y), p.w * k, p.h * k).fillAndStroke('#d6e4fb', '#2f6fd6');
    const size = Math.max(5, Math.min(9, (p.h * k) / 4));
    const [l, w] = p.rotated ? [p.h, p.w] : [p.w, p.h];
    doc.font('Helvetica-Bold').fontSize(size).fillColor('#111').text(`${p.key} ${p.label}`, X(p.x) + 2, Y(p.y) + 2, { width: p.w * k - 4, lineBreak: false });
    doc.font('Helvetica').fontSize(size * 0.9).fillColor('#333')
      .text(`${fmtMm(l)} x ${fmtMm(w)}${p.rotated ? ' (rotated)' : ''}${p.grain ? ' grain->' : ''}`, X(p.x) + 2, Y(p.y) + 2 + size * 1.3, { width: p.w * k - 4, lineBreak: false });
  }
  for (const cut of s.cuts) {
    const [x1, y1, x2, y2] = cut.axis === 'x' ? [cut.at, cut.from, cut.at, cut.to] : [cut.from, cut.at, cut.to, cut.at];
    doc.moveTo(X(x1), Y(y1)).lineTo(X(x2), Y(y2)).lineWidth(0.8).strokeColor('#d6452f').stroke();
    doc.circle(X(x1), Y(y1), 5).fill('#d6452f');
    doc.font('Helvetica-Bold').fontSize(6).fillColor('#fff').text(String(cut.order), X(x1) - 5, Y(y1) - 2.5, { width: 10, align: 'center', lineBreak: false });
  }
}
