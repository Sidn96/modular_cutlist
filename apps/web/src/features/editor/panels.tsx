import { useCallback, useEffect, useState } from 'react';
import { fmtRupees, type Bom, type Me, type RevisionSummary } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { Button, ErrorBanner, Spinner } from '../../components/common/ui';

export function BomTable({ bom, bandThicknessMm }: { bom: Bom; bandThicknessMm?: number }) {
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
              <td className="num">{fmtRupees(m.cost)}{m.offcutsUsed > 0 && <span className="block text-xs text-success">+ {m.offcutsUsed} offcut{m.offcutsUsed === 1 ? '' : 's'} from stock</span>}</td>
            </tr>
          ))}
          <tr>
            <td>Edge banding{bandThicknessMm !== undefined ? ` ${bandThicknessMm} mm` : ''}</td>
            <td className="num">{(bom.edgeBandLength / 10_000).toFixed(2)} m</td><td /><td />
            <td className="num">{fmtRupees(bom.edgeBandCost)}</td>
          </tr>
          <tr className="total"><td>Sheet goods and banding</td><td /><td /><td /><td className="num">{fmtRupees(bom.totalCost)}</td></tr>
          {bom.hardware.map((h) => (
            <tr key={`${h.kind}-${h.spec}-${h.unitCost}`}>
              <td>{h.name}{h.spec ? <span className="text-muted"> · {h.spec}</span> : null}</td>
              <td className="num">{h.qty} {h.qty === 1 ? h.unit.replace(/s$/, '') : h.unit}</td><td /><td className="num text-muted">{fmtRupees(h.unitCost)} each</td>
              <td className="num">{fmtRupees(h.cost)}</td>
            </tr>
          ))}
          {bom.hardware.length > 0 && <tr className="total"><td>Hardware</td><td /><td /><td /><td className="num">{fmtRupees(bom.hardwareCost)}</td></tr>}
          {bom.countertopLength > 0 && (
            <tr className="total"><td>Countertop</td><td className="num">{(bom.countertopLength / 10_000).toFixed(2)} m</td><td /><td /><td className="num">{fmtRupees(bom.countertopCost)}</td></tr>
          )}
          <tr className="total"><td>Total</td><td /><td /><td /><td className="num">{fmtRupees(bom.grandTotal)}</td></tr>
        </tbody>
      </table>
      {bom.offcutValue > 0 && <p className="mt-3 text-sm text-success">Cutting from offcuts in stock saves {fmtRupees(bom.offcutValue)}: the price of the new sheets it avoids. The material cost above already counts only the new sheets.</p>}
      <p className="note">Waste counts the whole sheets bought, including reusable offcuts. Laminates are nested on their own sheets. Hardware uses the prices set on each cabinet. Labour is not included.</p>
    </div>
  );
}

interface ExportRow { id: string; format: string; revision: number; engineVersion: string; byteSize: number | null; createdAt: string; downloadUrl: string }

const FORMATS = [
  { format: 'cutlist.csv', label: 'Cut list (CSV)' },
  { format: 'bom.csv', label: 'Bill of materials (CSV)' },
  { format: 'pdf', label: 'Manufacturing pack (PDF)' },
  { format: 'layout.dxf', label: 'Sheet layouts (DXF)' },
] as const;

const LABEL_STOCK = [
  { id: 'a4-24', label: 'A4, 24 per sheet (70 × 37 mm)' },
  { id: 'a4-65', label: 'A4, 65 per sheet (38.1 × 21.2 mm)' },
  { id: 'thermal-100x50', label: 'Thermal printer, 100 × 50 mm' },
] as const;

/** Mirrors the server gate (exports/routes.ts allowedFormat); the server has the final say. */
function denial(e: Me['entitlements'], format: (typeof FORMATS)[number]['format']): string | null {
  if (format === 'layout.dxf') return e.dxfExport === 'none' ? 'DXF is on Starter and above' : null;
  if (format === 'pdf') return e.pdfExport ? null : 'PDF is on Basic and above';
  return e.csvExport ? null : 'CSV is on Basic and above';
}

export function ExportsPanel({ projectId, revision, me, dirty, valid, cutRevision, onCut }: {
  projectId: string; revision: number; me: Me; dirty: boolean; valid: boolean; cutRevision: number | null; onCut: (revision: number) => void;
}) {
  const [rows, setRows] = useState<ExportRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [labelStock, setLabelStock] = useState<string>(LABEL_STOCK[0].id);
  const [consumeSheets, setConsumeSheets] = useState(false);
  const [cutNote, setCutNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await api<ExportRow[]>(`/v1/projects/${projectId}/exports`)); } catch (e) { setError(errorMessage(e)); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);

  const make = async (format: string) => {
    setBusy(format);
    setError(null);
    try {
      const body = format === 'labels.pdf' ? { format, labelFormat: labelStock } : { format };
      const e = await api<ExportRow>(`/v1/projects/${projectId}/exports`, { method: 'POST', body });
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
      <p className="text-sm text-muted">
        Files are built on the server from saved revision <strong>{revision}</strong>{dirty ? ' (your latest changes are still saving)' : ''}.
      </p>
      {error && <ErrorBanner message={error} />}
      <div className="flex flex-wrap gap-2">
        {FORMATS.map((f) => {
          const denied = denial(me.entitlements, f.format);
          return (
            <Button key={f.format} variant={denied ? 'secondary' : 'primary'} busy={busy === f.format} disabled={Boolean(denied) || !valid || dirty}
              title={denied ?? (!valid ? 'Fix design errors first' : undefined)} onClick={() => make(f.format)}>
              {f.label}{denied ? ' · upgrade' : ''}
            </Button>
          );
        })}
      </div>
      <div className="rounded-lg border border-line bg-bg p-3">
        <h3 className="text-sm font-semibold">Part labels</h3>
        <p className="mt-1 text-xs text-muted">One label per part with its size, material, banding and a QR code that opens the part here (team members only). Print at 100% scale.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select className="rounded-md border border-line bg-surface px-2 py-1.5 text-sm" value={labelStock} aria-label="Label stock" onChange={(e) => setLabelStock(e.target.value)}>
            {LABEL_STOCK.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          {(() => {
            const denied = me.entitlements.pdfExport ? null : 'Labels are on Basic and above';
            return (
              <Button variant={denied ? 'secondary' : 'primary'} busy={busy === 'labels.pdf'} disabled={Boolean(denied) || !valid || dirty}
                title={denied ?? (!valid ? 'Fix design errors first' : undefined)} onClick={() => make('labels.pdf')}>
                Print labels (PDF){denied ? ' · upgrade' : ''}
              </Button>
            );
          })()}
        </div>
      </div>
      <CutRecord projectId={projectId} revision={revision} me={me} disabled={!valid || dirty} cutRevision={cutRevision}
        consumeSheets={consumeSheets} setConsumeSheets={setConsumeSheets} note={cutNote} setNote={setCutNote} onCut={onCut} />
      {me.entitlements.dxfExport === 'limited' && <p className="text-xs text-muted">Your plan includes {me.entitlements.dxfMonthlyLimit} DXF exports a month.</p>}
      {me.plan === 'free' && <p className="text-xs text-muted">The Free plan shows the cut list, sheet layouts and costs on screen. File exports start on the <a className="text-accent2" href="/app/billing">Basic plan</a>.</p>}
      <p className="text-xs text-muted">DXF: millimetres, one closed outline per part on layer CUT, sheet outlines on SHEET, labels on LABEL. It is a layout for your CAM software, not a machine program; run a test cut on your machine before production. See the manufacturing notes in the PDF.</p>
      <h3 className="pt-2 text-sm font-semibold">Previous exports</h3>
      {rows === null ? <Spinner /> : rows.length === 0 ? <p className="text-sm text-muted">No exports yet.</p> : (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-1.5">
              <a className="text-accent2 hover:underline" href={r.downloadUrl}>{r.format}</a>
              <span className="text-muted">revision {r.revision} · engine {r.engineVersion} · {new Date(r.createdAt).toLocaleString()}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface CutResult { revision: number; offcutsUsed: number; offcutsAdded: number; offcutsSkipped: number; sheetsConsumed: { code: string; sheets: number }[]; offcutValue: number }

function CutRecord({ projectId, revision, me, disabled, cutRevision, consumeSheets, setConsumeSheets, note, setNote, onCut }: {
  projectId: string; revision: number; me: Me; disabled: boolean; cutRevision: number | null;
  consumeSheets: boolean; setConsumeSheets: (v: boolean) => void; note: string | null; setNote: (v: string | null) => void; onCut: (revision: number) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = me.entitlements.inventory === 'full';
  const done = cutRevision === revision;
  const record = async () => {
    if (!confirm(`Record revision ${revision} as cut? Offcuts it uses are taken out of stock and the reusable offcuts it leaves are added.${consumeSheets ? ' New sheets are taken off stock.' : ''}`)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<CutResult>(`/v1/projects/${projectId}/cut`, { method: 'POST', body: { revision, consumeSheets } });
      const sheets = r.sheetsConsumed.reduce((a, s) => a + s.sheets, 0);
      setNote(`Recorded. ${r.offcutsUsed} offcut${r.offcutsUsed === 1 ? '' : 's'} used, ${r.offcutsAdded} new offcut${r.offcutsAdded === 1 ? '' : 's'} added to stock${sheets ? `, ${sheets} sheet${sheets === 1 ? '' : 's'} taken off stock` : ''}.${r.offcutsSkipped ? ` ${r.offcutsSkipped} offcut(s) skipped: their material is no longer in the catalog.` : ''}`);
      onCut(r.revision);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-lg border border-line bg-bg p-3">
      <h3 className="text-sm font-semibold">After cutting</h3>
      {!full ? (
        <p className="mt-1 text-xs text-muted">Recording cuts so offcuts go back into stock is part of the Professional plan.</p>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">Record that this revision was cut: used offcuts leave stock and every reusable offcut goes in, so the next job is nested on them first.</p>
          {error && <ErrorBanner message={error} />}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={consumeSheets} onChange={(e) => setConsumeSheets(e.target.checked)} disabled={done} /> Also take the new sheets off stock</label>
            <Button variant="secondary" busy={busy} disabled={disabled || done} onClick={record} title={done ? 'Already recorded' : undefined}>
              {done ? `Revision ${revision} recorded as cut` : `Mark revision ${revision} as cut`}
            </Button>
          </div>
          {cutRevision !== null && !done && <p className="mt-1 text-xs text-muted">Revision {cutRevision} was recorded as cut earlier.</p>}
          {note && <p className="mt-2 text-xs text-success">{note}</p>}
        </>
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
      <p className="text-sm text-muted">Autosaves are kept until you save a named version. Restoring creates a new version, so nothing is lost.</p>
      {rows === null ? <Spinner /> : (
        <ul className="divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.number} className="flex items-center gap-3 py-1.5">
              <span className="w-10 font-mono text-muted">#{r.number}</span>
              <span className="flex-1">{r.label ?? (r.kind === 'autosave' ? 'Autosave' : 'Saved')}</span>
              <span className="text-muted">{new Date(r.createdAt).toLocaleString()}</span>
              {canEdit && r.number !== revision && <Button variant="ghost" onClick={() => restore(r.number)}>Restore</Button>}
              {r.number === revision && <span className="text-xs text-success">current</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** wa.me opens WhatsApp (app or web) with the message ready; the user picks the chat and sends. */
export function whatsAppShareUrl(projectName: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${projectName}: cut list, sheet layouts and costs (view only)\n${url}`)}`;
}

export function SharePanel({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [copied, setCopied] = useState(false);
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
      <p className="text-muted">Anyone with a share link can view this project read-only, without signing in. Links expire after 30 days and can be revoked.</p>
      <Button variant="primary" onClick={async () => {
        try { setCopied(false); setCreated((await api<{ url: string }>(`/v1/projects/${projectId}/share-links`, { method: 'POST', body: { expiresInDays: 30 } })).url); await load(); } catch (e) { setError(errorMessage(e)); }
      }}>Create share link</Button>
      {created && (
        <div className="space-y-2 rounded bg-bg p-2">
          <p className="break-all font-mono text-xs">{created}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={async () => {
              try { await navigator.clipboard.writeText(created); setCopied(true); } catch { setError('Copy failed: select the link and copy it by hand.'); }
            }}>{copied ? 'Copied' : 'Copy link'}</Button>
            <a className="inline-flex items-center rounded-md border border-line px-3 py-1.5 text-sm hover:border-success hover:text-success"
              href={whatsAppShareUrl(projectName, created)} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
          </div>
          <p className="text-xs text-muted">The link is shown only once: copy or share it now.</p>
        </div>
      )}
      <ul className="divide-y divide-line">
        {links.map((l) => (
          <li key={l.id} className="flex items-center gap-3 py-1.5">
            <span className="flex-1 font-mono text-xs text-muted">link …{l.id.slice(-8)}</span>
            <span className="text-muted">{l.expiresAt ? `expires ${new Date(l.expiresAt).toLocaleDateString()}` : 'no expiry'}</span>
            <Button variant="danger" onClick={async () => { await api(`/v1/share-links/${l.id}`, { method: 'DELETE' }); await load(); }}>Revoke</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
