import { useCallback, useEffect, useState } from 'react';
import type { SheetMaterial } from '@cutlist/contracts';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button, Card, ConfirmDialog, EmptyState, ErrorBanner, Field, PageLoader } from '../../components/common/ui';

type Row = SheetMaterial & { dbId: string; supplier: string | null };
const EMPTY = { code: '', name: '', thicknessMm: '18', sheetLengthMm: '2440', sheetWidthMm: '1220', hasGrain: false, pricePerSheet: '', supplier: '' };

export function MaterialsPage() {
  const me = useSession((s) => s.me)!;
  const canEdit = me.role === 'owner' || me.role === 'admin';
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [archive, setArchive] = useState<Row | null>(null);

  const load = useCallback(async () => {
    try { setRows(await api<Row[]>('/v1/materials')); } catch (e) { setError(errorMessage(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setSaving(true);
    setError(null);
    try {
      await api('/v1/materials', {
        method: 'POST',
        body: {
          code: form.code, name: form.name, hasGrain: form.hasGrain, supplier: form.supplier || null,
          thicknessMm: Number(form.thicknessMm), sheetLengthMm: Number(form.sheetLengthMm), sheetWidthMm: Number(form.sheetWidthMm), pricePerSheet: Number(form.pricePerSheet),
        },
      });
      setForm(EMPTY);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      {error && <ErrorBanner message={error} />}
      <Card title="Sheet materials">
        {rows === null ? <PageLoader /> : rows.length === 0 ? <EmptyState title="No materials" body="Add the boards you buy so designs and costs use your real sizes and prices." /> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500"><tr><th className="py-1">Code</th><th>Name</th><th>Thickness</th><th>Sheet</th><th>Grain</th><th>Price / sheet</th><th>Supplier</th><th /></tr></thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.dbId} className="border-t border-slate-100">
                  <td className="py-1.5 font-mono text-xs">{m.id}</td><td>{m.name}</td><td>{m.thicknessMm} mm</td>
                  <td>{m.sheetLengthMm} × {m.sheetWidthMm}</td><td>{m.hasGrain ? 'yes' : '—'}</td><td>₹{m.pricePerSheet.toLocaleString('en-IN')}</td>
                  <td className="text-slate-500">{m.supplier ?? '—'}</td>
                  <td className="text-right">{canEdit && <Button variant="ghost" onClick={() => setArchive(m)}>Archive</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {canEdit && (
        <Card title="Add a material">
          <form className="grid grid-cols-2 gap-3 md:grid-cols-4" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <Field label="Code" hint="e.g. hdhmr-18" value={form.code} onChange={set('code')} required />
            <Field label="Name" value={form.name} onChange={set('name')} required />
            <Field label="Thickness (mm)" type="number" step="0.1" value={form.thicknessMm} onChange={set('thicknessMm')} required />
            <Field label="Price per sheet (₹)" type="number" step="0.01" value={form.pricePerSheet} onChange={set('pricePerSheet')} required />
            <Field label="Sheet length (mm)" type="number" value={form.sheetLengthMm} onChange={set('sheetLengthMm')} required />
            <Field label="Sheet width (mm)" type="number" value={form.sheetWidthMm} onChange={set('sheetWidthMm')} required />
            <Field label="Supplier" value={form.supplier} onChange={set('supplier')} />
            <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={form.hasGrain} onChange={set('hasGrain')} /> Has grain (along sheet length)</label>
            <div className="col-span-full"><Button type="submit" variant="primary" busy={saving}>Add material</Button></div>
          </form>
        </Card>
      )}
      <ConfirmDialog open={archive !== null} title="Archive material?" body={`“${archive?.name}” will no longer be offered for new designs. Existing projects keep their copy.`} confirmLabel="Archive"
        onCancel={() => setArchive(null)} onConfirm={async () => { const m = archive!; setArchive(null); await api(`/v1/materials/${m.dbId}`, { method: 'DELETE' }); await load(); }} />
    </div>
  );
}
