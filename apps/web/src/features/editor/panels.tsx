import { useCallback, useEffect, useState } from 'react';
import { fmtRupees, type Bom, type Me, type RevisionSummary } from '@cutlist/contracts';
import { api, errorMessage } from '../../lib/api';
import { Button, ErrorBanner, Spinner } from '../../components/common/ui';

export function BomTable({ bom, bandThicknessMm }: { bom: Bom; bandThicknessMm: number }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Item</th><th>Qty</th><th>Parts</th><th>Waste</th><th>Cost</th></tr></thead>
        <tbody>
          {bom.materials.map((m) => (
            <tr key={m.materialId}>
              <td>{m.name}</td>
              <td className="num">{m.sheets} sheet{m.sheets === 1 ? '' : 's'}</td>
              <td className="num">{m.partCount} ({(m.partArea / 1e8).toFixed(2)} m²)</td>
              <td className="num">{(m.wasteBp / 100).toFixed(1)}%</td>
              <td className="num">{fmtRupees(m.cost)}</td>
            </tr>
          ))}
          <tr>
            <td>Edge banding {bandThicknessMm} mm</td>
            <td className="num">{(bom.edgeBandLength / 10_000).toFixed(2)} m</td><td /><td />
            <td className="num">{fmtRupees(bom.edgeBandCost)}</td>
          </tr>
          <tr className="total"><td>Total materials</td><td /><td /><td /><td className="num">{fmtRupees(bom.totalCost)}</td></tr>
        </tbody>
      </table>
      <p className="note">Waste counts the whole sheets bought, including reusable offcuts. Hardware and labour are not included.</p>
    </div>
  );
}

interface ExportRow { id: string; format: string; revision: number; engineVersion: string; byteSize: number | null; createdAt: string; downloadUrl: string }

const FORMATS = [
  { format: 'cutlist.csv', label: 'Cut list (CSV)', needs: 'csvExport' },
  { format: 'bom.csv', label: 'Bill of materials (CSV)', needs: 'csvExport' },
  { format: 'pdf', label: 'Manufacturing pack (PDF)', needs: 'pdfExport' },
] as const;

export function ExportsPanel({ projectId, revision, me, dirty, valid }: { projectId: string; revision: number; me: Me; dirty: boolean; valid: boolean }) {
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await api<ExportRow[]>(`/v1/projects/${projectId}/exports`)); } catch (e) { setError(errorMessage(e)); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const make = async (format: string) => {
    setBusy(format);
    setError(null);
    try {
      const e = await api<ExportRow>(`/v1/projects/${projectId}/exports`, { method: 'POST', body: { format } });
      window.location.assign(e.downloadUrl);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4 p-4">
      <p className="text-sm text-slate-600">
        Files are built on the server from saved revision <strong>{revision}</strong>{dirty ? ' (your latest changes are still saving)' : ''}.
      </p>
      {error && <ErrorBanner message={error} />}
      <div className="flex flex-wrap gap-2">
        {FORMATS.map((f) => {
          const allowed = me.entitlements[f.needs];
          return (
            <Button key={f.format} variant="primary" busy={busy === f.format} disabled={!allowed || !valid || dirty}
              title={!allowed ? 'Not included in your plan' : !valid ? 'Fix design errors first' : undefined} onClick={() => make(f.format)}>
              {f.label}{!allowed ? ' — upgrade' : ''}
            </Button>
          );
        })}
      </div>
      <p className="text-xs text-slate-500">DXF export for CNC machines is planned; it will only be offered for machine profiles that have been tested on real hardware.</p>
      <h3 className="pt-2 text-sm font-semibold">Previous exports</h3>
      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-slate-500">No exports yet.</p> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-1.5">
              <a className="text-blue-700 hover:underline" href={r.downloadUrl}>{r.format}</a>
              <span className="text-slate-500">revision {r.revision} · engine {r.engineVersion} · {new Date(r.createdAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function HistoryPanel({ projectId, revision, canEdit, onRestored }: { projectId: string; revision: number; canEdit: boolean; onRestored: () => void }) {
  const [rows, setRows] = useState<RevisionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setRows(await api<RevisionSummary[]>(`/v1/projects/${projectId}/revisions`)); } catch (e) { setError(errorMessage(e)); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load, revision]);

  const restore = async (n: number) => {
    try {
      await api(`/v1/projects/${projectId}/revisions/${n}/restore`, { method: 'POST', body: {}, headers: { 'if-match': String(revision) } });
      onRestored();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="space-y-3 p-4">
      {error && <ErrorBanner message={error} />}
      <p className="text-sm text-slate-600">Autosaves are kept until you save a named version. Restoring creates a new version, so nothing is lost.</p>
      {rows === null ? <Spinner /> : (
        <ul className="divide-y divide-slate-100 text-sm">
          {rows.map((r) => (
            <li key={r.number} className="flex items-center gap-3 py-1.5">
              <span className="w-10 font-mono text-slate-500">#{r.number}</span>
              <span className="flex-1">{r.label ?? (r.kind === 'autosave' ? 'Autosave' : 'Saved')}</span>
              <span className="text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
              {canEdit && r.number !== revision && <Button variant="ghost" onClick={() => restore(r.number)}>Restore</Button>}
              {r.number === revision && <span className="text-xs text-green-700">current</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SharePanel({ projectId }: { projectId: string }) {
  const [links, setLinks] = useState<{ id: string; expiresAt: string | null }[]>([]);
  const [created, setCreated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setLinks(await api(`/v1/projects/${projectId}/share-links`)); } catch (e) { setError(errorMessage(e)); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-3 p-4 text-sm">
      {error && <ErrorBanner message={error} />}
      <p className="text-slate-600">Anyone with a share link can view this project read-only, without signing in. Links expire after 30 days and can be revoked.</p>
      <Button variant="primary" onClick={async () => {
        try { setCreated((await api<{ url: string }>(`/v1/projects/${projectId}/share-links`, { method: 'POST', body: { expiresInDays: 30 } })).url); await load(); } catch (e) { setError(errorMessage(e)); }
      }}>Create share link</Button>
      {created && <p className="break-all rounded bg-slate-100 p-2 font-mono text-xs">{created}<br /><span className="font-sans text-slate-500">Copy it now: it is shown only once.</span></p>}
      <ul className="divide-y divide-slate-100">
        {links.map((l) => (
          <li key={l.id} className="flex items-center gap-3 py-1.5">
            <span className="flex-1 font-mono text-xs text-slate-500">link …{l.id.slice(-8)}</span>
            <span className="text-slate-500">{l.expiresAt ? `expires ${new Date(l.expiresAt).toLocaleDateString()}` : 'no expiry'}</span>
            <Button variant="danger" onClick={async () => { await api(`/v1/share-links/${l.id}`, { method: 'DELETE' }); await load(); }}>Revoke</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
