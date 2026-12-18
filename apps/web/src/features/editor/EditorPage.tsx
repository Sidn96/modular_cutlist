import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { cabinetsOf, capNestLevel, normalizePlanInput, projectMaterials, type PlanInput, type ProjectDetail, type SheetMaterial, type ValidationError } from '@panelura/contracts';
import { api, ApiError, errorMessage } from '../../lib/api';
import { EngineClient, type PlanResult } from '../../lib/engine/client';
import { useEditor } from '../../stores/editor';
import { useSession } from '../../stores/session';
import { ConfigForm, nonFiniteErrors } from '../../components/ConfigForm';
import { CutListTable } from '../../components/CutListTable';
import { SheetView } from '../../components/SheetView';
import { Button, ErrorBanner, PageLoader, Spinner, UpgradeCard } from '../../components/common/ui';
import { BomTable, ExportsPanel, HistoryPanel, SharePanel } from './panels';
import { CabinetBar } from './CabinetBar';
import { OffcutStock } from './OffcutStock';
import { RoomPanel } from './RoomPanel';

const Viewport3D = lazy(() => import('../../components/Viewport3D').then((m) => ({ default: m.Viewport3D })));

type Tab = '3d' | 'room' | 'cutlist' | 'sheets' | 'bom' | 'exports' | 'history' | 'share';
const TABS: [Tab, string][] = [
  ['3d', '3D'], ['room', 'Room'], ['cutlist', 'Cut list'], ['sheets', 'Sheets'], ['bom', 'Materials & cost'],
  ['exports', 'Exports'], ['history', 'History'], ['share', 'Share'],
];
const AUTOSAVE_MS = 1500;

export function EditorPage() {
  const { id } = useParams<{ id: string }>();
  const me = useSession((s) => s.me)!;
  const canEdit = me.role !== 'workshop';
  const ed = useEditor();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [materials, setMaterials] = useState<SheetMaterial[]>([]);
  const [plan, setPlan] = useState<PlanResult | null>(null);
  // A part label's QR code opens /app/projects/<id>?part=<panel id>: show that part in the cut list.
  const [search] = useSearchParams();
  const part = search.get('part');
  const [tab, setTab] = useState<Tab>(part ? 'cutlist' : me.entitlements.view3d ? '3d' : 'cutlist');
  const [selected, setSelected] = useState(0);
  const [cutRevision, setCutRevision] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [p, mats] = await Promise.all([api<ProjectDetail>(`/v1/projects/${id}`), api<SheetMaterial[]>('/v1/materials')]);
      useEditor.getState().load({ ...p, inputs: normalizePlanInput(p.inputs) });
      setCutRevision(p.cutRevision ?? null);
      // Keep only engine fields; catalog-only ones (dbId, supplier) stay out of project inputs.
      setMaterials(mats.map(({ id: code, name, thicknessMm, sheetLengthMm, sheetWidthMm, hasGrain, pricePerSheet }) => ({ id: code, name, thicknessMm, sheetLengthMm, sheetWidthMm, hasGrain, pricePerSheet })));
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  // ---- Engine (Web Worker)
  const engine = useRef<EngineClient | null>(null);
  const gen = useRef(0);
  useEffect(() => {
    engine.current = new EngineClient(setPlan);
    return () => engine.current?.dispose();
  }, []);
  const clientErrors = useMemo(() => (ed.inputs ? nonFiniteErrors(ed.inputs) : []), [ed.inputs]);
  // The on-screen layout uses the same capped nesting level the server uses for exports.
  const allowedLevel = me.entitlements.nestingLevel;
  useEffect(() => {
    if (!ed.inputs || clientErrors.length > 0 || !engine.current) return;
    const nest = { ...ed.inputs.nest, level: capNestLevel(ed.inputs.nest.level, allowedLevel) };
    gen.current = engine.current.request({ ...ed.inputs, nest });
  }, [ed.inputs, clientErrors, allowedLevel]);

  // ---- Autosave (debounced, optimistic concurrency via If-Match)
  const save = useCallback(async (label?: string) => {
    const s = useEditor.getState();
    if (!s.inputs || !s.projectId || nonFiniteErrors(s.inputs).length) return;
    const sent = s.inputs;
    s.saving();
    try {
      const r = await api<{ currentRevision: number }>(`/v1/projects/${s.projectId}/draft`, {
        method: 'PUT', body: { inputs: sent, ...(label ? { label } : {}) }, headers: { 'if-match': String(s.revision) },
      });
      useEditor.getState().saved(r.currentRevision, sent);
    } catch (e) {
      useEditor.getState().failed(errorMessage(e), e instanceof ApiError && e.status === 409);
    }
  }, []);
  useEffect(() => {
    if (!canEdit || ed.saveState !== 'dirty' || clientErrors.length) return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [ed.inputs, ed.saveState, canEdit, clientErrors, save]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (['dirty', 'saving', 'error'].includes(useEditor.getState().saveState)) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  // Keyboard shortcuts: undo / redo / save version.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const inField = (e.target as HTMLElement)?.tagName === 'INPUT';
      if (e.key.toLowerCase() === 'z' && !inField) {
        e.preventDefault();
        if (e.shiftKey) useEditor.getState().redo();
        else useEditor.getState().undo();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save(`Saved ${new Date().toLocaleString()}`);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [save]);

  if (loadError) return <div className="p-6"><ErrorBanner message={loadError} onRetry={load} /></div>;
  if (!ed.inputs || ed.projectId !== id) return <PageLoader />;

  const result = plan?.gen === gen.current ? plan.result : null;
  const errors: ValidationError[] = clientErrors.length ? clientErrors : result && !result.ok ? result.errors : [];
  const out = result?.ok ? result.value : null;
  const inputs: PlanInput = ed.inputs;
  const cabinetCount = cabinetsOf(inputs).length;
  const sel = Math.min(selected, cabinetCount - 1);

  return (
    <div className="editor">
      <aside>
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <Link to="/app" className="text-xs text-accent2">← Projects</Link>
          <div className="flex gap-1">
            <Button variant="ghost" disabled={!canEdit || ed.past.length === 0} onClick={ed.undo} title="Undo (Ctrl/⌘+Z)">Undo</Button>
            <Button variant="ghost" disabled={!canEdit || ed.future.length === 0} onClick={ed.redo} title="Redo (Ctrl/⌘+Shift+Z)">Redo</Button>
          </div>
        </div>
        <CabinetBar inputs={inputs} selected={sel} errors={errors} readOnly={!canEdit} onSelect={setSelected} onChange={ed.edit} />
        <ConfigForm inputs={inputs} index={sel} materials={materials} errors={errors} readOnly={!canEdit} allowedLevel={allowedLevel} onChange={ed.edit}
          cuttingExtra={<OffcutStock inputs={inputs} me={me} projectId={ed.projectId!} readOnly={!canEdit} onChange={ed.edit} />} />
      </aside>

      <main>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-semibold">{ed.name}</h1>
          <SaveBadge />
          {ed.saveState === 'conflict' && <Button onClick={load}>Reload latest</Button>}
          {ed.saveState === 'error' && <Button onClick={() => save()}>Retry save</Button>}
          <span className="ml-auto text-xs text-muted">
            {out ? `engine ${out.engineVersion} · ${plan!.ms.toFixed(0)} ms` : result ? '' : <Spinner small />}
          </span>
          {canEdit && <Button onClick={() => save(prompt('Name this version', 'Approved by client') ?? undefined)}>Save version</Button>}
        </div>

        <nav className="tabs glass w-fit" role="tablist">
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}{t === '3d' && !me.entitlements.view3d ? ' 🔒' : ''}</button>
          ))}
        </nav>

        {errors.length > 0 && (
          <div className="errors" role="alert">
            <strong>{cabinetCount > 1 ? 'This project' : 'This cabinet'} can’t be built yet:</strong>
            <ul>{errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          </div>
        )}

        <section className="panel">
          {tab === '3d' && !me.entitlements.view3d && <UpgradeCard plan="Basic" title="3D visualization" body="See the assembled cabinet in 3D, orbit around it and check panel positions before cutting. The cut list, sheet layouts and costs stay available on Free." />}
          {tab === '3d' && me.entitlements.view3d && (out ? <Suspense fallback={<PageLoader />}><Viewport3D boxes={out.cabinet.boxes} /></Suspense> : <Waiting errors={errors} />)}
          {tab === 'room' && <RoomPanel inputs={inputs} result={out?.layout ?? null} errors={errors} readOnly={!canEdit} onChange={ed.edit} />}
          {tab === 'cutlist' && (out ? <CutListTable panels={out.cabinet.panels} materials={projectMaterials(inputs)} highlight={part} /> : <Waiting errors={errors} />)}
          {tab === 'sheets' && (out ? <SheetView sheets={out.nest.sheets} /> : <Waiting errors={errors} />)}
          {tab === 'bom' && (out ? <BomTable bom={out.bom} bandThicknessMm={cabinetCount > 1 ? undefined : inputs.cabinet.edgeBandThicknessMm} /> : <Waiting errors={errors} />)}
          {tab === 'exports' && <ExportsPanel projectId={ed.projectId!} revision={ed.revision} me={me} dirty={ed.saveState !== 'saved'} valid={Boolean(out)} cutRevision={cutRevision} onCut={setCutRevision} />}
          {tab === 'history' && <HistoryPanel projectId={ed.projectId!} revision={ed.revision} canEdit={canEdit} onRestored={load} />}
          {tab === 'share' && <SharePanel projectId={ed.projectId!} projectName={ed.name} />}
        </section>
      </main>
    </div>
  );
}

function Waiting({ errors }: { errors: ValidationError[] }) {
  return <p className="empty">{errors.length ? 'Fix the errors above to see results.' : 'Calculating…'}</p>;
}

function SaveBadge() {
  const { saveState, saveError, revision } = useEditor();
  const text = {
    saved: `Saved · revision ${revision}`,
    dirty: 'Unsaved changes',
    saving: 'Saving…',
    error: `Not saved: ${saveError}`,
    conflict: 'Changed somewhere else — reload to continue',
  }[saveState];
  const color = { saved: 'text-success', dirty: 'text-muted', saving: 'text-muted', error: 'text-danger', conflict: 'text-danger' }[saveState];
  return <span className={`text-xs ${color}`} aria-live="polite">{text}</span>;
}
