import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { ProjectSummary, Wall } from '@panelura/contracts';
import { api, ApiError, errorMessage } from '../../lib/api';
import { loadSites, newOpening, newRoom, newSite, reshapeRoom, roomProblems, roomToInputs, saveSites, type MeasuredRoom, type RoomShape, type Site } from '../../lib/sites';
import { useSession } from '../../stores/session';
import { Button, ErrorBanner, Logo } from '../../components/common/ui';

const SHAPES: [RoomShape, string][] = [['straight', 'One wall'], ['l', 'L-shaped'], ['u', 'U-shaped']];
const KINDS = ['Window', 'Door', 'Pipe', 'Socket', 'Column', 'Other'];

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * Site measurement, phone first. Works offline once the app has been opened:
 * everything is kept on this device until a room is turned into a project.
 */
export function MeasurePage() {
  const online = useOnline();
  const [sites, setSites] = useState<Site[]>(() => loadSites());
  const [siteId, setSiteId] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const site = sites.find((s) => s.id === siteId) ?? null;
  const room = site?.rooms.find((r) => r.id === roomId) ?? null;

  const commit = (next: Site[]) => { setSites(next); saveSites(next); };
  const updateSite = (s: Site) => commit(sites.map((x) => (x.id === s.id ? s : x)));
  const updateRoom = (r: MeasuredRoom) => site && updateSite({ ...site, rooms: site.rooms.map((x) => (x.id === r.id ? r : x)) });

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-bg/95 px-4 py-3 backdrop-blur">
        <Link to="/app" aria-label="Panelura home"><Logo compact /></Link>
        <span className="text-sm text-muted">Site measure</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-xs ${online ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'}`}>{online ? 'Online' : 'Offline · saved on this phone'}</span>
      </header>

      <main className="mx-auto max-w-xl space-y-4 p-4">
        {!site && <SiteList sites={sites} onOpen={setSiteId} onCreate={(name) => { const s = newSite(name); commit([s, ...sites]); setSiteId(s.id); }}
          onDelete={(id) => confirm('Delete this site and all its measurements from this phone?') && commit(sites.filter((s) => s.id !== id))} />}
        {site && !room && (
          <SiteView site={site} onBack={() => setSiteId(null)} onOpen={setRoomId} onChange={updateSite} />
        )}
        {site && room && (
          <RoomView room={room} siteName={site.name} online={online} onBack={() => setRoomId(null)} onChange={updateRoom}
            onDelete={() => { if (confirm(`Delete ${room.name}?`)) { updateSite({ ...site, rooms: site.rooms.filter((r) => r.id !== room.id) }); setRoomId(null); } }} />
        )}
        <p className="pt-4 text-center text-xs text-muted">Measurements stay on this device until you create a project. Clearing the browser’s data deletes them.</p>
      </main>
    </div>
  );
}

function SiteList({ sites, onOpen, onCreate, onDelete }: { sites: Site[]; onOpen: (id: string) => void; onCreate: (name: string) => void; onDelete: (id: string) => void }) {
  const [name, setName] = useState('');
  return (
    <>
      <h1 className="text-xl font-semibold">Sites</h1>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onCreate(name.trim()); setName(''); } }}>
        <input className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-2.5" placeholder="Client or address, e.g. Mehta, Baner" value={name} onChange={(e) => setName(e.target.value)} aria-label="New site name" />
        <Button type="submit" disabled={!name.trim()}>Add site</Button>
      </form>
      {sites.length === 0 ? <p className="text-sm text-muted">No sites yet. Add one when you reach the client’s home.</p> : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {sites.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-3">
              <button type="button" className="flex-1 text-left" onClick={() => onOpen(s.id)}>
                <span className="block font-medium">{s.name}</span>
                <span className="text-xs text-muted">{s.rooms.length} room{s.rooms.length === 1 ? '' : 's'} · {new Date(s.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}</span>
              </button>
              <button type="button" className="text-xs text-danger" onClick={() => onDelete(s.id)}>Delete</button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function SiteView({ site, onBack, onOpen, onChange }: { site: Site; onBack: () => void; onOpen: (id: string) => void; onChange: (s: Site) => void }) {
  const add = (name: string, shape: RoomShape) => { const r = newRoom(name, shape); onChange({ ...site, rooms: [...site.rooms, r] }); onOpen(r.id); };
  return (
    <>
      <button type="button" className="text-sm text-accent2" onClick={onBack}>← Sites</button>
      <h1 className="text-xl font-semibold">{site.name}</h1>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
        {site.rooms.map((r) => (
          <li key={r.id}>
            <button type="button" className="w-full px-4 py-3 text-left" onClick={() => onOpen(r.id)}>
              <span className="block font-medium">{r.name}</span>
              <span className="text-xs text-muted">{r.walls.map((w) => `${w.name} ${Number.isFinite(w.lengthMm) ? w.lengthMm : '?'} mm`).join(' · ')}{r.projectId ? ' · project created' : ''}</span>
            </button>
          </li>
        ))}
        {site.rooms.length === 0 && <li className="px-4 py-3 text-sm text-muted">Add the first room.</li>}
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => add('Kitchen', 'l')}>+ Kitchen</Button>
        <Button variant="secondary" onClick={() => add(`Bedroom ${site.rooms.filter((r) => r.name.startsWith('Bedroom')).length + 1}`, 'straight')}>+ Bedroom wall</Button>
        <Button variant="secondary" onClick={() => add('Living room', 'straight')}>+ Living room</Button>
        <Button variant="secondary" onClick={() => add(`Room ${site.rooms.length + 1}`, 'straight')}>+ Other room</Button>
      </div>
    </>
  );
}

function NumberInput({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      <input type="number" inputMode="numeric" className="rounded-lg border border-line bg-bg px-3 py-2.5 text-base text-fg" value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))} />
    </label>
  );
}

function RoomView({ room, siteName, online, onBack, onChange, onDelete }: {
  room: MeasuredRoom; siteName: string; online: boolean; onBack: () => void; onChange: (r: MeasuredRoom) => void; onDelete: () => void;
}) {
  const me = useSession((s) => s.me);
  const status = useSession((s) => s.status);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (online && status === 'loading') useSession.getState().load().catch(() => undefined); }, [online, status]);

  const setWall = (i: number, w: Wall) => onChange({ ...room, walls: room.walls.map((x, k) => (k === i ? w : x)) });
  const problems = roomProblems(room);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await api<ProjectSummary>('/v1/projects', { method: 'POST', body: { name: `${siteName} – ${room.name}`.slice(0, 120), inputs: roomToInputs(room) } });
      onChange({ ...room, projectId: p.id });
      navigate(`/app/projects/${p.id}`);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? 'Sign in to create the project.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="text-sm text-accent2" onClick={onBack}>← {siteName}</button>
      <input className="w-full bg-transparent text-xl font-semibold outline-none" value={room.name} aria-label="Room name" onChange={(e) => onChange({ ...room, name: e.target.value })} />
      <div className="flex gap-1 rounded-lg border border-line bg-surface p-1" role="radiogroup" aria-label="Room shape">
        {SHAPES.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={room.shape === v} className={`flex-1 rounded-md px-2 py-2 text-sm ${room.shape === v ? 'bg-accent/20 text-fg' : 'text-muted'}`}
            onClick={() => onChange(reshapeRoom(room, v))}>{label}</button>
        ))}
      </div>

      {room.walls.map((w, i) => (
        <section key={w.side} className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <h2 className="font-semibold">{w.name}</h2>
          <p className="-mt-2 text-xs text-muted">{w.side === 'back' ? 'Measure corner to corner.' : 'Measure from the back-wall corner to the end of the wall.'}</p>
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label="Length (mm)" value={w.lengthMm} onChange={(v) => setWall(i, { ...w, lengthMm: v })} />
            <NumberInput label="Height (mm)" value={w.heightMm} onChange={(v) => setWall(i, { ...w, heightMm: v })} />
          </div>
          {w.openings.map((o, j) => (
            <div key={j} className="space-y-2 rounded-lg border border-line p-3">
              <div className="flex items-center gap-2">
                <select className="rounded-md border border-line bg-bg px-2 py-2 text-sm" value={o.kind} aria-label="Type" onChange={(e) => setWall(i, { ...w, openings: w.openings.map((x, k) => (k === j ? { ...x, kind: e.target.value } : x)) })}>
                  {KINDS.map((k) => <option key={k}>{k}</option>)}
                </select>
                <button type="button" className="ml-auto text-xs text-danger" onClick={() => setWall(i, { ...w, openings: w.openings.filter((_, k) => k !== j) })}>Remove</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([['fromLeftMm', 'From left (mm)'], ['widthMm', 'Width (mm)'], ['fromFloorMm', 'From floor (mm)'], ['heightMm', 'Height (mm)']] as const).map(([k, label]) => (
                  <NumberInput key={k} label={label} value={o[k]} onChange={(v) => setWall(i, { ...w, openings: w.openings.map((x, m) => (m === j ? { ...x, [k]: v } : x)) })} />
                ))}
              </div>
            </div>
          ))}
          {w.openings.length < 20 && <button type="button" className="text-sm text-accent2" onClick={() => setWall(i, { ...w, openings: [...w.openings, newOpening()] })}>+ Window, door, pipe or socket</button>}
        </section>
      ))}

      <label className="flex flex-col gap-1 text-xs text-muted">
        Notes (floor level, plumbing, client wishes)
        <textarea className="min-h-20 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg" value={room.notes} onChange={(e) => onChange({ ...room, notes: e.target.value.slice(0, 2000) })} />
      </label>

      {problems.length > 0 && <ul className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {error && <ErrorBanner message={error} />}
      <div className="space-y-2 rounded-xl border border-line bg-surface p-4">
        {room.projectId ? (
          <Link className="block text-center text-sm text-accent2" to={`/app/projects/${room.projectId}`}>Open the project made from this room →</Link>
        ) : !online ? (
          <p className="text-sm text-muted">You are offline. Measurements are saved on this phone; create the project when you are back online.</p>
        ) : status === 'ready' && !me ? (
          <Link className="block text-center text-sm text-accent2" to="/login?next=/measure">Sign in to create a project from this room</Link>
        ) : (
          <Button className="w-full" busy={busy} disabled={problems.length > 0} onClick={create}>Create project from this room</Button>
        )}
        <p className="text-xs text-muted">The project starts with these walls and one base cabinet; add and place cabinets in the editor’s Room tab.{room.notes ? ' Notes stay on this phone.' : ''}</p>
      </div>
      <button type="button" className="w-full text-center text-xs text-danger" onClick={onDelete}>Delete this room</button>
    </>
  );
}
