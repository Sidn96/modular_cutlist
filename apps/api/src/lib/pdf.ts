import PDFDocument from 'pdfkit';
import { cabinetsOf, fmtMm, normalizePlanInput, projectMaterials, type CabinetConfig, type PlanInput, type PlanOutput, type SheetLayout } from '@panelura/contracts';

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
export function manufacturingPdf(rawInput: PlanInput, plan: PlanOutput, meta: PdfMeta): Promise<Buffer> {
  const input = normalizePlanInput(rawInput);
  const doc = new PDFDocument({
    size: A4_LANDSCAPE,
    margin: M,
    info: { Title: `${meta.projectName} — manufacturing pack`, Creator: 'Panelura', CreationDate: new Date(0), ModDate: new Date(0) },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const materials = projectMaterials(input);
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
  const cabinets = cabinetsOf(input);
  const band = input.cabinet;
  doc.font('Helvetica').fontSize(10).fillColor('#222').text(
    cabinets.map((c, i) => `${cabinets.length > 1 ? `C${i + 1} ` : ''}${describe(c)}`).join('\n') +
      `\nKerf ${input.nest.kerfMm} mm · sheet trim ${input.nest.trimMm} mm · edge band ${band.edgeBandThicknessMm} mm (${band.edgeBandDeductFromCut ? 'taken off cut size' : 'added to cut size'})`,
  );
  doc.moveDown();
  table(doc, ['Item', 'Quantity', 'Parts', 'Waste', 'Cost'], [
    ...plan.bom.materials.map((m) => [m.name, plural(m.sheets, 'sheet', 'sheets'), String(m.partCount), `${(m.wasteBp / 100).toFixed(1)}%`, rs(m.cost)]),
    ['Edge banding', `${(plan.bom.edgeBandLength / 10_000).toFixed(2)} m`, '', '', rs(plan.bom.edgeBandCost)],
    ['Sheet goods and banding', '', '', '', rs(plan.bom.totalCost)],
    ...plan.bom.hardware.map((h) => [h.spec ? `${h.name} (${h.spec})` : h.name, `${h.qty} ${h.qty === 1 ? h.unit.replace(/s$/, '') : h.unit}`, '', '', rs(h.cost)]),
    ['Hardware', '', '', '', rs(plan.bom.hardwareCost)],
    ['Total', '', '', '', rs(plan.bom.grandTotal)],
  ], [300, 110, 70, 70, 110]);
  doc.moveDown().font('Helvetica').fontSize(8).fillColor('#555')
    .text('Costs use catalog and hardware prices from the design. Labour is not included. Waste counts whole sheets bought, including reusable offcuts.');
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

function describe(c: CabinetConfig): string {
  const parts = [
    `${c.name}: ${c.widthMm} W x ${c.heightMm} H x ${c.depthMm} D mm`,
    `${c.backType} back`,
    plural(c.shelfCount, 'shelf', 'shelves') + (c.partitionCount > 0 ? ' per bay' : ''),
    plural(c.doorCount, 'door', 'doors'),
  ];
  if (c.partitionCount > 0) parts.push(plural(c.partitionCount, 'partition', 'partitions'));
  if (c.drawerCount > 0) parts.push(plural(c.drawerCount, 'drawer', 'drawers'));
  if (c.hangingRail) parts.push('hanging rail');
  return parts.join(' · ');
}

function assemblySteps(input: PlanInput): string[] {
  const cabinets = cabinetsOf(input);
  const steps = [
    'Check every part against the cut list and labels before assembly. Edge-band all marked edges and trim flush.',
  ];
  cabinets.forEach((c, i) => {
    const tag = cabinets.length > 1 ? `C${i + 1} ${c.name} (parts C${i + 1}-…): ` : '';
    const add = (s: string) => steps.push(tag + s);
    if (c.backType === 'grooved') {
      add(`Machine the back grooves in both sides, the top and the bottom: ${c.backMaterial.thicknessMm + 0.5} mm wide, ${c.grooveDepthMm} mm deep, ${c.backSetbackMm} mm from the rear edge.`);
      add('Fix the bottom between the two sides, flush at the front.');
      add('Slide the back down into the grooves of the sides and bottom.');
      add('Fix the top between the sides, engaging the back in its groove. Check the carcass is square by measuring both diagonals.');
    } else {
      add('Fix the bottom, then the top, between the sides, flush at the front.');
      add('Square the carcass by measuring both diagonals, then fix the back onto the rear edges.');
    }
    if (c.partitionCount > 0) add(`Fix ${plural(c.partitionCount, 'partition', 'partitions')} between the top and bottom, in front of the back, at equal bay widths.`);
    if (c.hangingRail) add('Fit the hanging rail sockets in the left bay, 60 mm below the top, and drop the rail in.');
    if (c.shelfCount > 0) add(`Fit ${plural(c.shelfCount, 'shelf', 'shelves')}${c.partitionCount > 0 ? ' in each shelf bay' : ''} on shelf pins at the marked positions.`);
    if (c.drawerCount > 0) {
      add(`Build ${plural(c.drawerCount, 'drawer box', 'drawer boxes')}: drawer ends between the drawer sides, bottom fixed underneath. Check each box is square.`);
      add('Fix the runners to the carcass sides at the heights in the cut list, then to the drawer sides, and hang the drawers.');
      add('Screw each drawer front to its box from inside, keeping the door gap all round.');
    }
    if (c.toeKickHeightMm > 0) add(`Fix the plinth ${c.toeKickSetbackMm} mm back from the carcass front.`);
    if (c.doorCount > 0) add(`Hang ${plural(c.doorCount, 'full-overlay door', 'full-overlay doors')} with a ${c.doorGapMm} mm gap. Hinge cup positions are on each door's cut-list line; confirm them against your hinge template.`);
  });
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
