import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, Card, EmptyState, ErrorBanner, Field, PageLoader } from '../../components/common/ui';

interface Stock { materialId: string; code: string; name: string; quantity: number }
interface Offcut { id: string; lengthMm: string; widthMm: string; status: string; material: { name: string }; reservation: { projectId: string } | null }

export function InventoryPage() {
  const me = useSession((s) => s.me)!;
  const [stock, setStock] = useState<Stock[] | null>(null);
  const [offcuts, setOffcuts] = useState<Offcut[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [oc, setOc] = useState({ materialId: '', lengthMm: '', widthMm: '' });

  const load = useCallback(async () => {
    try {
      setStock(await api<Stock[]>('/v1/stock'));
      setOffcuts(await api<Offcut[]>('/v1/offcuts?status=available'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const level = me.entitlements.inventory;
  const canStock = level !== 'none';
  const canOffcuts = level === 'full';

  const move = async (materialId: string, sign: 1 | -1) => {
    const n = Math.trunc(Number(qty[materialId] ?? 0));
    if (!n) return;
    setError(null);
    try {
      await api(`/v1/stock/${materialId}/transactions`, { method: 'POST', body: { delta: sign * n, reason: sign > 0 ? 'receive' : 'consume' } });
      setQty({ ...qty, [materialId]: '' });
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      {error && <ErrorBanner message={error} />}
      {level === 'none' && <EmptyState title="Inventory starts on the Starter plan" body="Track sheet stock and record what each project uses. Professional adds reusable offcuts and reservations. Any stock you recorded earlier is shown below, read-only." action={<Link className="text-accent2" to="/app/billing">See plans</Link>} />}
      {level === 'basic' && <p className="text-xs text-muted">Starter includes sheet stock. Offcut tracking and reservations are on Professional and above.</p>}
      <Card title="Sheet stock">
        {stock === null ? <PageLoader /> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted"><tr><th className="py-1">Material</th><th>In stock</th><th>Sheets</th><th /></tr></thead>
            <tbody>
              {stock.map((s) => (
                <tr key={s.materialId} className="border-t border-line">
                  <td className="py-1.5">{s.name}</td>
                  <td className="font-semibold">{s.quantity}</td>
                  <td><input aria-label={`Quantity for ${s.name}`} className="w-20 rounded border border-line px-2 py-1" type="number" min="1" value={qty[s.materialId] ?? ''} onChange={(e) => setQty({ ...qty, [s.materialId]: e.target.value })} /></td>
                  <td className="space-x-2 text-right"><Button disabled={!canStock} onClick={() => move(s.materialId, 1)}>Receive</Button><Button disabled={!canStock} onClick={() => move(s.materialId, -1)}>Use</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Reusable offcuts">
        {canOffcuts && <form className="mb-4 grid grid-cols-4 items-end gap-3" onSubmit={async (e) => {
          e.preventDefault();
          try { await api('/v1/offcuts', { method: 'POST', body: { materialId: oc.materialId, lengthMm: Number(oc.lengthMm), widthMm: Number(oc.widthMm) } }); setOc({ materialId: '', lengthMm: '', widthMm: '' }); await load(); } catch (err) { setError(errorMessage(err)); }
        }}>
          <label className="text-sm"><span className="mb-1 block font-medium">Material</span>
            <select className="w-full rounded-md border border-line px-2 py-2" value={oc.materialId} onChange={(e) => setOc({ ...oc, materialId: e.target.value })} required>
              <option value="">Choose…</option>
              {stock?.map((s) => <option key={s.materialId} value={s.materialId}>{s.name}</option>)}
            </select>
          </label>
          <Field label="Length (mm)" type="number" value={oc.lengthMm} onChange={(e) => setOc({ ...oc, lengthMm: e.target.value })} required />
          <Field label="Width (mm)" type="number" value={oc.widthMm} onChange={(e) => setOc({ ...oc, widthMm: e.target.value })} required />
          <Button type="submit" variant="primary">Add offcut</Button>
        </form>}
        {offcuts.length === 0 ? <p className="text-sm text-muted">No available offcuts.</p> : (
          <ul className="divide-y divide-line text-sm">
            {offcuts.map((o) => (
              <li key={o.id} className="flex items-center gap-3 py-1.5">
                <span className="flex-1">{o.material.name} — {Number(o.lengthMm)} × {Number(o.widthMm)} mm</span>
                <Button variant="ghost" disabled={!canOffcuts} onClick={async () => { try { await api(`/v1/offcuts/${o.id}/consume`, { method: 'POST' }); await load(); } catch (e) { setError(errorMessage(e)); } }}>Mark used</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
