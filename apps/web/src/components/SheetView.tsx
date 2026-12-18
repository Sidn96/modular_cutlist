import { useState } from 'react';
import type { SheetLayout } from '@panelura/contracts';
import { fmtMm } from '@panelura/contracts';

export function SheetView({ sheets }: { sheets: SheetLayout[] }) {
  const [showCuts, setShowCuts] = useState(false);
  return (
    <div className="sheets">
      <label className="sheet-toggle">
        <input type="checkbox" checked={showCuts} onChange={(e) => setShowCuts(e.target.checked)} /> Show cut sequence
      </label>
      {sheets.map((s) => <Sheet key={s.index} sheet={s} showCuts={showCuts} />)}
    </div>
  );
}

function Sheet({ sheet: s, showCuts }: { sheet: SheetLayout; showCuts: boolean }) {
  const pad = 400;
  const font = 260;
  return (
    <figure className="sheet">
      <figcaption>
        <strong>{s.offcutId ? `Offcut ${s.index}` : `Sheet ${s.index}`}</strong>{s.offcutId && <span className="ok"> (from stock)</span>} · {s.materialName} · {fmtMm(s.sheetLength)} × {fmtMm(s.sheetWidth)} mm ·{' '}
        {s.placements.length} parts · {(s.utilization * 100).toFixed(1)}% used · {s.offcuts.length} reusable offcut{s.offcuts.length === 1 ? '' : 's'} ·{' '}
        <span className="ok">guillotine-checked, {s.cuts.length} cuts</span>
      </figcaption>
      <svg viewBox={`${-pad} ${-pad} ${s.sheetLength + 2 * pad} ${s.sheetWidth + 2 * pad}`} role="img"
        aria-label={`Sheet ${s.index} layout`}>
        <rect x={0} y={0} width={s.sheetLength} height={s.sheetWidth} className="sheet-bg" />
        <rect x={s.trim} y={s.trim} width={s.sheetLength - 2 * s.trim} height={s.sheetWidth - 2 * s.trim} className="sheet-trim" />
        <text x={s.sheetLength / 2} y={-120} className="dim" fontSize={font}>{fmtMm(s.sheetLength)} (grain →)</text>
        {s.offcuts.map((o, i) => (
          <g key={`o${i}`}>
            <rect x={o.x} y={o.y} width={o.w} height={o.h} className="offcut" />
            <text x={o.x + o.w / 2} y={o.y + o.h / 2} className="offcut-label" fontSize={Math.min(font, o.h / 3, o.w / 8)}>
              offcut {fmtMm(o.w)}×{fmtMm(o.h)}
            </text>
          </g>
        ))}
        {s.placements.map((p) => {
          const f = Math.min(font, p.h / 3.2, p.w / 7);
          return (
            <g key={p.key}>
              <rect x={p.x} y={p.y} width={p.w} height={p.h} className="part" />
              <text x={p.x + p.w / 2} y={p.y + p.h / 2 - f * 0.2} className="part-label" fontSize={f}>
                {p.key} {p.label}
              </text>
              <text x={p.x + p.w / 2} y={p.y + p.h / 2 + f * 1.1} className="part-dim" fontSize={f * 0.85}>
                {fmtMm(p.rotated ? p.h : p.w)} × {fmtMm(p.rotated ? p.w : p.h)}{p.rotated ? ' ⟲' : ''}{p.grain ? ' ↔' : ''}
              </text>
            </g>
          );
        })}
        {showCuts && s.cuts.map((c) => {
          const [x1, y1, x2, y2] = c.axis === 'x' ? [c.at, c.from, c.at, c.to] : [c.from, c.at, c.to, c.at];
          return (
            <g key={`c${c.order}`}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="cut" />
              <circle cx={x1} cy={y1} r={110} className="cut-dot" />
              <text x={x1} y={y1 + 40} className="cut-num" fontSize={130}>{c.order}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
