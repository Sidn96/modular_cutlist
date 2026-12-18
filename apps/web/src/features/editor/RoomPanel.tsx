import { cabinetsOf, fmtMm, WALL_UNIT_ELEVATION_MM, type LayoutResult, type Opening, type PlanInput, type ValidationError } from '@panelura/contracts';
import { cornerWarnings, ROOM_SHAPES, setShape, shapeOf, updateLayout, updateWall, type RoomShape } from '../../lib/layout';

const OPENING_KINDS = ['Window', 'Door', 'Pipe', 'Socket', 'Column', 'Other'];

interface Props {
  inputs: PlanInput;
  result: LayoutResult | null;
  errors: ValidationError[];
  readOnly: boolean;
  onChange: (update: (i: PlanInput) => PlanInput) => void;
}

/** Room layout: walls, openings measured on site, and which cabinet goes on which wall. */
export function RoomPanel({ inputs, result, errors, readOnly, onChange }: Props) {
  const layout = inputs.layout ?? null;
  const cabinets = cabinetsOf(inputs);
  const err = (field: string) => errors.filter((e) => e.field === field || e.field.startsWith(`${field}.`)).map((e) => e.message).join(' ');
  const num = (v: number) => (Number.isFinite(v) ? v : '');
  const parse = (s: string) => (s === '' ? Number.NaN : Number(s));

  return (
    <div className="space-y-5 p-4 text-sm">
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted">Room shape</span>
          <select className="rounded-md border border-line bg-bg px-2 py-1.5" value={shapeOf(layout)} disabled={readOnly}
            onChange={(e) => onChange((i) => setShape(i, e.target.value as RoomShape))}>
            {ROOM_SHAPES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        {layout && (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">Largest filler strip (mm)</span>
              <input type="number" className="w-28 rounded-md border border-line bg-bg px-2 py-1.5" value={num(layout.maxFillerMm)} disabled={readOnly}
                onChange={(e) => onChange((i) => updateLayout(i, (l) => ({ ...l, maxFillerMm: parse(e.target.value) })))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">Countertop, ₹ per running metre</span>
              <input type="number" className="w-32 rounded-md border border-line bg-bg px-2 py-1.5" value={num(layout.countertopPricePerMeter)} disabled={readOnly}
                onChange={(e) => onChange((i) => updateLayout(i, (l) => ({ ...l, countertopPricePerMeter: parse(e.target.value) })))} />
            </label>
          </>
        )}
      </div>

      {!layout ? (
        <p className="text-muted">Pick a room shape to place cabinets along walls. Panelura then fits each run to the wall, adds filler strips for small gaps and works out the countertop length.</p>
      ) : (
        <>
          <section>
            <h3 className="mb-2 font-semibold">Walls</h3>
            <div className="grid gap-3 md:grid-cols-3">
              {layout.walls.map((w, wi) => (
                <div key={w.side} className="rounded-lg border border-line bg-bg p-3">
                  <input className="w-full bg-transparent font-medium outline-none" value={w.name} disabled={readOnly} aria-label="Wall name"
                    onChange={(e) => onChange((i) => updateWall(i, wi, (x) => ({ ...x, name: e.target.value })))} />
                  <p className="text-xs text-muted">{w.side === 'back' ? 'Back wall: its run starts in the left corner' : `${w.side === 'left' ? 'Left' : 'Right'} wall: its run starts in front of the back-wall cabinets`}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-xs text-muted">Length (mm)
                      <input type="number" className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg" value={num(w.lengthMm)} disabled={readOnly}
                        onChange={(e) => onChange((i) => updateWall(i, wi, (x) => ({ ...x, lengthMm: parse(e.target.value) })))} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted">Height (mm)
                      <input type="number" className="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg" value={num(w.heightMm)} disabled={readOnly}
                        onChange={(e) => onChange((i) => updateWall(i, wi, (x) => ({ ...x, heightMm: parse(e.target.value) })))} />
                    </label>
                  </div>
                  {err(`layout.walls.${wi}`) && <p className="mt-2 text-xs text-danger">{err(`layout.walls.${wi}`)}</p>}
                  <Openings openings={w.openings} readOnly={readOnly}
                    onChange={(openings) => onChange((i) => updateWall(i, wi, (x) => ({ ...x, openings })))} />
                </div>
              ))}
            </div>
          </section>

          <section>
            <h3 className="mb-2 font-semibold">Cabinets on walls</h3>
            <p className="mb-2 text-xs text-muted">Cabinets on the same wall run in project order, starting at the corner. Put the blind corner unit first.</p>
            <div className="table-wrap !p-0">
              <table>
                <thead><tr><th>Cabinet</th><th>Width</th><th>Wall</th><th>Bottom above floor (mm)</th></tr></thead>
                <tbody>
                  {cabinets.map((c, ci) => {
                    const p = layout.placements[ci] ?? { wall: 0, elevationMm: 0 };
                    return (
                      <tr key={ci}>
                        <td>C{ci + 1} · {c.name}</td>
                        <td className="tnum">{c.widthMm} mm</td>
                        <td>
                          <select className="rounded-md border border-line bg-bg px-2 py-1" value={p.wall} disabled={readOnly} aria-label={`Wall for C${ci + 1}`}
                            onChange={(e) => onChange((i) => updateLayout(i, (l) => ({ ...l, placements: l.placements.map((x, k) => (k === ci ? { ...x, wall: Number(e.target.value) } : x)) })))}>
                            {layout.walls.map((w, wi) => <option key={wi} value={wi}>{w.name}</option>)}
                          </select>
                        </td>
                        <td>
                          <div className="flex items-center gap-2">
                            <input type="number" className="w-24 rounded-md border border-line bg-bg px-2 py-1" value={num(p.elevationMm)} disabled={readOnly} aria-label={`Height from floor for C${ci + 1}`}
                              onChange={(e) => onChange((i) => updateLayout(i, (l) => ({ ...l, placements: l.placements.map((x, k) => (k === ci ? { ...x, elevationMm: parse(e.target.value) } : x)) })))} />
                            <span className="text-xs text-muted">{p.elevationMm > 0 ? 'wall unit' : 'on the floor'}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {err('layout.placements') && <p className="mt-2 text-xs text-danger">{err('layout.placements')}</p>}
            <p className="mt-2 text-xs text-muted">Wall units usually hang with their bottom at {WALL_UNIT_ELEVATION_MM} mm.</p>
          </section>

          {cornerWarnings(inputs).length > 0 && (
            <ul className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning" role="status">
              {cornerWarnings(inputs).map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}

          {result && (
            <section>
              <h3 className="mb-2 font-semibold">How each run fits</h3>
              <div className="table-wrap !p-0">
                <table>
                  <thead><tr><th>Wall</th><th>Run</th><th>Free</th><th>Cabinets</th><th>Filler</th><th>Left open</th></tr></thead>
                  <tbody>
                    {result.runs.map((r) => (
                      <tr key={`${r.wall}-${r.upper}`}>
                        <td>{r.wallName}</td>
                        <td>{r.upper ? 'Wall units' : 'Base units'}</td>
                        <td className="tnum">{fmtMm(r.available)} mm{r.start > 0 ? ` (after ${fmtMm(r.start)} corner)` : ''}</td>
                        <td className="tnum">{fmtMm(r.used)} mm · {r.cabinets.map((c) => `C${c + 1}`).join(', ')}</td>
                        <td className="tnum">{r.filler > 0 ? `${fmtMm(r.filler)} mm strip` : '—'}</td>
                        <td className={`tnum ${r.open > 0 ? 'text-warning' : ''}`}>{r.open > 0 ? `${fmtMm(r.open)} mm` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-xs text-muted">
                Countertop over base runs: <strong className="text-fg">{(result.countertopLength / 10_000).toFixed(2)} m</strong>. Gaps up to {layout.maxFillerMm} mm get a filler strip (scribe it to the wall on site); wider gaps are left open for an appliance or another cabinet. Openings are recorded for reference; check cabinets clear them.
              </p>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Openings({ openings, readOnly, onChange }: { openings: Opening[]; readOnly: boolean; onChange: (o: Opening[]) => void }) {
  const set = (j: number, key: keyof Opening, value: string) =>
    onChange(openings.map((o, k) => (k === j ? { ...o, [key]: key === 'kind' ? value : value === '' ? Number.NaN : Number(value) } : o)));
  return (
    <div className="mt-3 space-y-2">
      {openings.map((o, j) => (
        <div key={j} className="rounded-md border border-line p-2 text-xs">
          <div className="flex items-center gap-2">
            <select className="rounded border border-line bg-surface px-1 py-0.5" value={o.kind} disabled={readOnly} aria-label="Opening type" onChange={(e) => set(j, 'kind', e.target.value)}>
              {OPENING_KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
            {!readOnly && <button type="button" className="ml-auto text-danger" onClick={() => onChange(openings.filter((_, k) => k !== j))}>Remove</button>}
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1">
            {([['fromLeftMm', 'From left'], ['widthMm', 'Width'], ['fromFloorMm', 'From floor'], ['heightMm', 'Height']] as const).map(([k, label]) => (
              <label key={k} className="flex flex-col text-muted">{label}
                <input type="number" className="rounded border border-line bg-surface px-1 py-0.5 text-fg" value={Number.isFinite(o[k]) ? o[k] : ''} disabled={readOnly} onChange={(e) => set(j, k, e.target.value)} />
              </label>
            ))}
          </div>
        </div>
      ))}
      {!readOnly && openings.length < 20 && (
        <button type="button" className="text-xs text-accent2" onClick={() => onChange([...openings, { kind: 'Window', fromLeftMm: 0, widthMm: 900, fromFloorMm: 1000, heightMm: 1200 }])}>+ Add window, door or obstacle</button>
      )}
    </div>
  );
}
