import { useState } from 'react';
import { MAX_STOCK_OFFCUTS, projectMaterials, type Me, type PlanInput, type StockOffcut } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { Button } from '../../components/common/ui';

interface OffcutRow {
  id: string;
  lengthMm: string | number;
  widthMm: string | number;
  status: string;
  material: { code: string; name: string };
  reservation: { projectId: string } | null;
}

/** Stock offcuts this project can cut from: free ones, plus ones reserved for it, in its materials. */
export function pickOffcuts(rows: OffcutRow[], input: PlanInput, projectId: string): StockOffcut[] {
  const codes = new Set(projectMaterials(input).map((m) => m.id));
  return rows
    .filter((o) => codes.has(o.material.code) && (o.status === 'available' || o.reservation?.projectId === projectId))
    .map((o) => ({ id: o.id, materialId: o.material.code, lengthMm: Number(o.lengthMm), widthMm: Number(o.widthMm) }))
    .slice(0, MAX_STOCK_OFFCUTS);
}

export function OffcutStock({ inputs, me, projectId, readOnly, onChange }: {
  inputs: PlanInput; me: Me; projectId: string; readOnly: boolean; onChange: (update: (i: PlanInput) => PlanInput) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const using = inputs.nest.stockOffcuts?.length ?? 0;

  if (me.entitlements.inventory !== 'full') {
    return <p className="note">Cutting from offcuts in stock is part of the Professional plan.</p>;
  }
  const refresh = async () => {
    setBusy(true);
    setNote(null);
    try {
      const [free, reserved] = await Promise.all([
        api<OffcutRow[]>('/v1/offcuts?status=available'),
        api<OffcutRow[]>('/v1/offcuts?status=reserved'),
      ]);
      const picked = pickOffcuts([...free, ...reserved], inputs, projectId);
      onChange((i) => ({ ...i, nest: { ...i.nest, stockOffcuts: picked } }));
      setNote(picked.length ? null : 'No offcuts in stock match this project’s materials.');
    } catch (e) {
      setNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="field" style={{ display: 'block' }}>
      <span>Offcuts in stock</span>
      <p className="note">{using ? `Cutting from ${using} offcut${using === 1 ? '' : 's'} before new sheets.` : 'Parts are cut from new sheets only.'}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        <Button variant="secondary" busy={busy} disabled={readOnly} onClick={refresh}>{using ? 'Refresh from stock' : 'Use offcuts in stock'}</Button>
        {using > 0 && <Button variant="ghost" disabled={readOnly} onClick={() => onChange((i) => { const nest = { ...i.nest }; delete nest.stockOffcuts; return { ...i, nest }; })}>Stop using</Button>}
      </div>
      {note && <p className="note">{note}</p>}
    </div>
  );
}
