import { useEffect, useRef } from 'react';
import type { Panel, SheetMaterial } from '@panelura/contracts';
import { fmtMm } from '@panelura/contracts';

/** `highlight`: a panel id to scroll to and mark (from a part label's QR code). */
export function CutListTable({ panels, materials, highlight }: { panels: Panel[]; materials: SheetMaterial[]; highlight?: string | null }) {
  const row = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => { row.current?.scrollIntoView({ block: 'center' }); }, [highlight]);
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ID</th><th>Part</th><th>Qty</th><th>Material</th><th>T</th>
            <th>Finished L × W</th><th>Cut L × W</th><th>Grain</th><th>Edge band</th><th>Machining</th>
          </tr>
        </thead>
        <tbody>
          {panels.map((p) => (
            <tr key={p.id} ref={p.id === highlight ? row : undefined} className={p.id === highlight ? 'bg-accent/15' : undefined} aria-current={p.id === highlight ? 'true' : undefined}>
              <td>{p.id}</td>
              <td>{p.name}</td>
              <td className="num">{p.qty}</td>
              <td>{materials.find((m) => m.id === p.materialId)?.name ?? p.materialId}</td>
              <td className="num">{fmtMm(p.thickness)}</td>
              <td className="num">{fmtMm(p.finishedLength)} × {fmtMm(p.finishedWidth)}</td>
              <td className="num strong">{fmtMm(p.cutLength)} × {fmtMm(p.cutWidth)}</td>
              <td>{p.grain === 'length' ? '↕ length' : '—'}</td>
              <td>{p.edges.length ? p.edges.join(' ') : '—'}</td>
              <td className="small">{p.machining.join('; ') || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        L = along the grain. Edge codes: L1/L2 are the long edges (front edge is L1), W1/W2 the short edges.
        All sizes in mm.
      </p>
    </div>
  );
}
