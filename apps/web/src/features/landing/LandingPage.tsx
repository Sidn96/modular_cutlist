import { Link } from 'react-router';
import { MarketingLayout } from './MarketingLayout';

const POINTS = [
  ['Kitchens, wardrobes and more', 'Base, wall, tall, drawer and wardrobe units with partitions, hanging rails, drawers and up to six doors. Start from a type and change any size.'],
  ['Whole projects, one cut plan', 'Put every cabinet of a kitchen or bedroom in one project. All parts are nested together on shared sheets, so you buy fewer boards.'],
  ['Exact cut lists', 'Finished and cut sizes for every panel, edge banding per edge, and hinge-cup and runner positions written on the parts that need them.'],
  ['Sheets your saw can cut', 'Kerf, trim and grain aware layouts, each checked to be cuttable with straight panel-saw cuts, with the cut order numbered.'],
  ['Costed before you cut', 'Boards, edge banding, hinges, runners, handles and shelf pins priced in rupees from your own rates. Quote with confidence.'],
  ['Files for the shop floor', 'PDF pack with sheet diagrams, part labels and assembly steps, CSV for spreadsheets and DXF layouts for CAM. Share any project on WhatsApp.'],
];

export function LandingPage() {
  return (
    <MarketingLayout>
      <section className="grid-bg relative overflow-hidden border-b border-line">
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full bg-accent/20 blur-[120px]" aria-hidden="true" />
        <div className="relative mx-auto max-w-6xl px-6 py-24">
          <p className="eyebrow">Design. Optimize. Manufacture.</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">From cabinet design to cut sheets, with numbers you can build from.</h1>
          <p className="mt-5 max-w-2xl text-lg text-muted">Panelura is a design-to-manufacturing workspace for modular kitchen, wardrobe and furniture makers. Design a kitchen or wardrobe; get the cut list, sheet layouts, hardware, costs and shop-floor files in seconds.</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/register" className="rounded-lg bg-accent px-5 py-2.5 font-medium text-white shadow-[0_10px_40px_rgb(120_101_255/.35)] hover:bg-accent/85">Create a free workspace</Link>
            <Link to="/pricing" className="rounded-lg border border-line px-5 py-2.5 text-fg hover:bg-white/5">Compare plans</Link>
          </div>
          <dl className="mt-14 grid max-w-3xl grid-cols-3 gap-6 text-sm">
            {[['6', 'cabinet types to start from'], ['50', 'cabinets in one project'], ['₹0', 'to start, no card needed']].map(([k, v]) => (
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
        <div className="flex flex-col gap-6 rounded-[14px] border border-line bg-elevated p-8 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-xl font-semibold">Design your next job free</h2>
            <p className="mt-2 max-w-2xl text-sm text-muted">One project with the full cut list, sheet layouts and costs on the Free plan. Upgrade when you need 3D, exports or a team.</p>
            <p className="mt-3 max-w-2xl text-xs text-muted">Check before you cut: DXF files are millimetre-accurate layouts for your CAM software, not machine programs. Run a test cut when you start with a new material or machine.</p>
          </div>
          <Link to="/register" className="shrink-0 rounded-lg bg-accent px-5 py-2.5 text-center font-medium text-white hover:bg-accent/85">Create a free workspace</Link>
        </div>
      </section>
    </MarketingLayout>
  );
}
