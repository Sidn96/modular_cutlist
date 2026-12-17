// Create (or check) the four monthly Panelura plans in a Razorpay account.
// Reads RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET from the environment; prints the env lines to set.
//   pnpm --filter @panelura/api razorpay:plans          # check existing RAZORPAY_PLAN_* ids
//   pnpm --filter @panelura/api razorpay:plans --create # create missing plans
// Refuses live keys unless --live is passed explicitly. Plans cannot be edited or deleted in
// Razorpay once created, so check the output before using --create with --live.
import { PAID_PLAN_CODES, PLANS } from '@panelura/contracts';

const args = new Set(process.argv.slice(2));
const keyId = process.env.RAZORPAY_KEY_ID;
const secret = process.env.RAZORPAY_KEY_SECRET;
if (!keyId || !secret) {
  console.error('Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET first (see docs/RAZORPAY_SETUP.md).');
  process.exit(1);
}
if (keyId.startsWith('rzp_live_') && !args.has('--live')) {
  console.error('Live key detected. Re-run with --live only if you really mean to touch the live account.');
  process.exit(1);
}
const auth = `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`;
async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`https://api.razorpay.com/v1${path}`, { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(json)}`);
  return json as { id: string; period: string; interval: number; item: { amount: number; currency: string; name: string } };
}

let ok = true;
for (const code of PAID_PLAN_CODES) {
  const plan = PLANS[code];
  const envName = `RAZORPAY_PLAN_${code.toUpperCase()}`;
  const existing = process.env[envName];
  if (existing) {
    const p = await call('GET', `/plans/${existing}`);
    const good = p.item.amount === plan.pricePaise && p.item.currency === 'INR' && p.period === 'monthly' && p.interval === 1;
    ok &&= good;
    console.log(`${envName}=${existing}  ${good ? 'OK' : `MISMATCH: ${p.item.amount} ${p.item.currency} every ${p.interval} ${p.period}`}`);
  } else if (args.has('--create')) {
    const p = await call('POST', '/plans', {
      period: 'monthly', interval: 1,
      item: { name: `Panelura ${plan.name}`, amount: plan.pricePaise, currency: 'INR', description: `${plan.name} plan, GST inclusive` },
      notes: { panelura_plan: code },
    });
    console.log(`${envName}=${p.id}  created`);
  } else {
    ok = false;
    console.log(`${envName} is not set (use --create to create it).`);
  }
}
process.exit(ok ? 0 : 1);
