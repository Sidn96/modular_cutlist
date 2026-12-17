import { Link } from 'react-router';
import { MarketingLayout } from './MarketingLayout';

const POINTS = [
  ['Parametric cabinets', 'Set width, height, depth, shelves, doors and back construction. Every panel is recalculated instantly from one set of construction rules.'],
  ['Exact cut lists', 'Finished and cut sizes for every panel, with edge banding handled per edge, the way your workshop does it.'],
  ['Guillotine nesting', 'Kerf, trim and grain aware sheet layouts. Every layout is independently checked to be cuttable with straight panel-saw cuts, with the cut order.'],
  ['Costed before you cut', 'Sheets, edge banding and waste priced from your own material catalog in rupees.'],
  ['Shop-floor files', 'PDF manufacturing packs with sheet diagrams, part labels and assembly steps. CSV for spreadsheets. DXF sheet layouts in millimetres for CAM.'],
  ['Built for teams', 'Workspaces, roles, revision history, read-only share links and server-checked plans.'],
];

export function LandingPage() {
  return (
    <MarketingLayout>
      <section className="grid-bg relative overflow-hidden border-b border-line">
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-6 py-24">
          <p className="eyebrow">Design. Optimize. Manufacture.</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">From cabinet design to cut sheets, with numbers you can build from.</h1>
          <p className="mt-5 max-w-2xl text-lg text-muted">Panelura is a design-to-manufacturing workspace for modular kitchen, wardrobe and furniture makers. Design a cabinet; get panels, sheet layouts, costs and manufacturing files in seconds.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/register" className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white shadow-[0_10px_40px_rgb(120_101_255/.35)] hover:bg-accent/85">Create a free workspace</Link>
            <Link to="/pricing" className="rounded-lg border border-line px-5 py-2.5 text-fg hover:bg-white/5">Compare plans</Link>
          </div>
          <dl className="mt-14 grid max-w-3xl grid-cols-3 gap-6 text-sm">
            {[['0.1 mm', 'internal precision'], ['30', 'nesting strategies'], ['100%', 'deterministic results']].map(([k, v]) => (
              <div key={v} className="border-l border-line pl-4"><dt className="tnum text-2xl font-semibold text-fg">{k}</dt><dd className="text-muted">{v}</dd></div>
            ))}
          </dl>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-4 px-6 py-20 sm:grid-cols-2 lg:grid-cols-3">
        {POINTS.map(([t, b]) => (
          <div key={t} className="rounded-[14px] border border-line bg-surface p-6 transition hover:border-accent/50">
            <h2 className="font-semibold">{t}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{b}</p>
          </div>
        ))}
      </section>
      <section className="mx-auto max-w-6xl px-6 pb-24">
        <div className="rounded-[14px] border border-line bg-elevated p-8">
          <h2 className="text-xl font-semibold">What Panelura does not claim</h2>
          <p className="mt-2 max-w-3xl text-sm text-muted">DXF files are millimetre-accurate sheet layouts for your CAM software; Panelura does not certify compatibility with any particular CNC machine. Always run a test cut when you adopt a new material or machine setup.</p>
        </div>
      </section>
    </MarketingLayout>
  );
}
