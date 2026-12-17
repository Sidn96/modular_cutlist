import { Link } from 'react-router';

const POINTS = [
  ['Exact cut lists', 'Finished and cut sizes for every panel, with edge banding taken into account the way your workshop does it.'],
  ['Fewer sheets', 'Guillotine nesting with kerf, trim and grain. Every layout is checked to be cuttable with straight saw cuts.'],
  ['Costed before you cut', 'Sheets, edge banding and waste priced from your own material catalog.'],
  ['Ready for the shop floor', 'PDF packs with sheet diagrams, cut order, part labels and assembly steps. CSV for your other tools.'],
];

export function LandingPage() {
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5">
        <span className="font-semibold">Cut-List Planner</span>
        <nav className="flex gap-3 text-sm">
          <Link to="/login" className="px-3 py-1.5 text-slate-700">Sign in</Link>
          <Link to="/register" className="rounded-md bg-blue-600 px-3 py-1.5 text-white">Start free</Link>
        </nav>
      </header>
      <section className="mx-auto max-w-5xl px-6 py-16">
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-slate-900">Turn cabinet designs into accurate, optimised cut lists.</h1>
        <p className="mt-4 max-w-2xl text-lg text-slate-600">For modular kitchen, wardrobe and furniture workshops. Design a cabinet, and get panels, sheet layouts, costs and a printable manufacturing pack in seconds.</p>
        <div className="mt-8 flex gap-3">
          <Link to="/register" className="rounded-md bg-blue-600 px-5 py-2.5 text-white">Create a free workspace</Link>
        </div>
      </section>
      <section className="mx-auto grid max-w-5xl gap-6 px-6 pb-20 sm:grid-cols-2">
        {POINTS.map(([t, b]) => (
          <div key={t} className="rounded-lg border border-slate-200 p-5">
            <h2 className="font-semibold">{t}</h2>
            <p className="mt-1 text-sm text-slate-600">{b}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
