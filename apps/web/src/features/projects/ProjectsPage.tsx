import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ProjectSummary } from '@cutlist/contracts';
import { api, errorMessage } from '../../lib/api';
import { Button, Card, ConfirmDialog, EmptyState, ErrorBanner, Field, PageLoader } from '../../components/common/ui';

export function ProjectsPage() {
  const navigate = useNavigate();
  const [archived, setArchived] = useState(false);
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<ProjectSummary | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems((await api<{ items: ProjectSummary[] }>(`/v1/projects?archived=${archived}`)).items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [archived]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!name.trim()) return;
    setCreating(true);
    try {
      const p = await api<ProjectSummary>('/v1/projects', { method: 'POST', body: { name: name.trim() } });
      navigate(`/app/projects/${p.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCreating(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load(); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-6">
      <Card title="New project">
        <form className="flex items-end gap-3" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <div className="flex-1"><Field label="Project name" placeholder="e.g. Mehta kitchen — base units" value={name} onChange={(e) => setName(e.target.value)} /></div>
          <Button type="submit" variant="primary" busy={creating} disabled={!name.trim()}>Create project</Button>
        </form>
      </Card>

      {error && <ErrorBanner message={error} onRetry={load} />}

      <Card
        title={archived ? 'Archived projects' : 'Projects'}
        actions={<Button variant="ghost" onClick={() => setArchived(!archived)}>{archived ? 'Show active' : 'Show archived'}</Button>}
      >
        {items === null ? <PageLoader /> : items.length === 0 ? (
          <EmptyState title={archived ? 'No archived projects' : 'No projects yet'} body={archived ? 'Archived projects appear here.' : 'Create your first project above to design a cabinet and get its cut list.'} />
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5">
                <Link to={`/app/projects/${p.id}`} className="flex-1 font-medium text-blue-700 hover:underline">{p.name}</Link>
                <span className="text-xs text-slate-500">rev {p.currentRevision} · {new Date(p.updatedAt).toLocaleString()}</span>
                <Button variant="ghost" onClick={() => act(async () => navigate(`/app/projects/${(await api<ProjectSummary>(`/v1/projects/${p.id}/duplicate`, { method: 'POST' })).id}`))}>Duplicate</Button>
                <Button variant="ghost" onClick={() => act(() => api(`/v1/projects/${p.id}`, { method: 'PATCH', body: { archived: !p.archived } }))}>{p.archived ? 'Restore' : 'Archive'}</Button>
                <Button variant="ghost" className="text-red-700" onClick={() => setToDelete(p)}>Delete</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete project?"
        body={`“${toDelete?.name}” will be removed from your workspace. This cannot be undone from the app.`}
        confirmLabel="Delete project"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={() => { const p = toDelete!; setToDelete(null); void act(() => api(`/v1/projects/${p.id}`, { method: 'DELETE' })); }}
      />
    </div>
  );
}
