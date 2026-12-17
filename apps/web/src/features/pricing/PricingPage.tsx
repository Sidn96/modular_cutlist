import { Link } from 'react-router';
import { MarketingLayout } from '../landing/MarketingLayout';
import { ComparisonTable, PlanCards } from './PricingTable';

export function PricingPage() {
  return (
    <MarketingLayout>
      <section className="mx-auto max-w-7xl px-6 py-16">
        <p className="eyebrow">Pricing</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Plans for every size of workshop</h1>
        <p className="mt-3 max-w-2xl text-muted">Start free and upgrade when you need 3D, exports, DXF or a team. Every limit is enforced by the server and shown here with its real number.</p>
        <div className="mt-10">
          <PlanCards action={(p) => (
            <Link to={p.code === 'free' ? '/register' : `/register?plan=${p.code}`} className={`block whitespace-nowrap rounded-lg px-3 py-2 text-center text-sm font-medium ${p.code === 'free' ? 'border border-line text-fg hover:bg-white/5' : 'bg-accent text-white hover:bg-accent/85'}`}>
              {p.code === 'free' ? 'Start free' : `Choose ${p.name}`}
            </Link>
          )} />
        </div>
        <h2 className="mb-4 mt-16 text-xl font-semibold">Compare plans</h2>
        <ComparisonTable />
      </section>
    </MarketingLayout>
  );
}
