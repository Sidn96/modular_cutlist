import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PLANS, PAID_PLAN_CODES, fmtRupees } from '@panelura/contracts';
import { MarketingLayout } from '../landing/MarketingLayout';
import { LEGAL, missingLegalDetails, orPending } from '../../lib/legal';


const entity = () => orPending(LEGAL.entityName, 'business name');
const Mail = ({ to }: { to: string }) => <a className="text-accent2 hover:underline" href={`mailto:${to}`}>{to}</a>;

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const missing = missingLegalDetails();
  return (
    <MarketingLayout>
      <article className="legal mx-auto max-w-3xl px-6 py-12">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated {LEGAL.lastUpdated}</p>
        {missing.length > 0 && (
          <p role="note" className="mt-4 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            Draft: {missing.join(', ')} not filled in yet.
          </p>
        )}
        <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-fg/90">{children}</div>
      </article>
    </MarketingLayout>
  );
}

const H = ({ children }: { children: ReactNode }) => <h2 className="pt-2 text-lg font-semibold text-fg">{children}</h2>;

export function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>These terms are an agreement between you and {entity()} ("Panelura", "we") for the use of Panelura at panelura.com. By creating an account you accept them. If you use Panelura for a business, you accept them on its behalf.</p>
      <H>1. The service</H>
      <p>Panelura is web software for designing cabinets and furniture and producing cut lists, sheet layouts, material and hardware estimates and export files. Features and limits depend on your plan, as listed on the <Link className="text-accent2 hover:underline" to="/pricing">pricing page</Link>.</p>
      <H>2. Your account</H>
      <p>You must be 18 or older. Give accurate details, keep your password private and tell us at <Mail to={LEGAL.supportEmail} /> if you think your account has been misused. The workspace owner is responsible for the people they invite and the roles they give them.</p>
      <H>3. Plans and payment</H>
      <p>Paid plans are monthly subscriptions in Indian rupees, charged in advance through our payment partner Razorpay, and renew every month until cancelled. "Unlimited" projects are subject to fair use: normal use by the workshop the plan is for. We may change prices for future billing periods; we will email you at least 30 days before a change applies to you.</p>
      <H>4. Cancellation</H>
      <p>You can cancel at any time from the Billing page. See the <Link className="text-accent2 hover:underline" to="/refunds">cancellation and refund policy</Link> for what happens next.</p>
      <H>5. Your designs</H>
      <p>Your designs, materials, inventory and files belong to you. You let us store and process them only to run the service for you. Anyone holding a share link you create can view that project until the link expires or you revoke it.</p>
      <H>6. Check before you cut</H>
      <p>Panelura calculates parts, layouts, hardware and costs from the values you enter. Check dimensions, materials and the cut list before cutting, and run a test cut when you use an export on a machine for the first time. DXF files are layouts for your CAM software, not machine programs, and are not guaranteed to suit every machine. Default material and hardware prices are examples, not quotes. We are not responsible for material, time or work lost because of wrong inputs or output that was not checked.</p>
      <H>7. Acceptable use</H>
      <p>Do not break the law with Panelura, try to access other workspaces or our systems without permission, overload or attack the service, copy or resell it, or reverse engineer it except where the law allows.</p>
      <H>8. Availability and changes</H>
      <p>We work to keep Panelura available and your data backed up, but we do not promise uninterrupted service. We may improve or change features; if we remove a paid feature you rely on, we will tell you in advance.</p>
      <H>9. Liability</H>
      <p>To the extent the law allows, our total liability for any claim is limited to the fees you paid us in the three months before the claim, and we are not liable for indirect or consequential losses such as lost profit or business. Nothing in these terms limits rights you have under consumer protection law.</p>
      <H>10. Suspension and ending</H>
      <p>You can stop using Panelura at any time. We may suspend or close an account that breaks these terms, after a warning where reasonable.</p>
      <H>11. Changes to these terms</H>
      <p>We will tell you by email or in the app before material changes take effect. Continuing to use Panelura after that means you accept the new terms.</p>
      <H>12. Law and disputes</H>
      <p>These terms are governed by the laws of India. Courts at {orPending(LEGAL.jurisdictionCity, 'city')} have jurisdiction.</p>
      <H>13. Contact</H>
      <p>{entity()}, {orPending(LEGAL.address, 'registered address')}. Email <Mail to={LEGAL.supportEmail} />.</p>
    </LegalPage>
  );
}

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>This policy explains what personal data {entity()} ("we") collects when you use Panelura, why, and your rights under the Digital Personal Data Protection Act, 2023 and other Indian law.</p>
      <H>What we collect</H>
      <ul className="list-disc space-y-1 pl-6">
        <li><strong>Account:</strong> your name, email address and workspace name. Your password is stored only as an argon2id hash.</li>
        <li><strong>Workspace content:</strong> designs, materials, prices, inventory, team members and export files.</li>
        <li><strong>Billing:</strong> your plan, subscription status, invoice records and the reference numbers Razorpay gives us. Card, UPI and bank details go directly to Razorpay; we never see or store them.</li>
        <li><strong>Email records:</strong> which account emails (verification, password reset, invites, billing) were sent to you and their delivery status.</li>
        <li><strong>Security records:</strong> sign-ins and important account actions, with the IP address and browser they came from.</li>
      </ul>
      <H>Why we use it</H>
      <p>To run the service, sign you in, bill subscriptions, send account emails, keep accounts and workspaces secure and separate, and meet legal and tax obligations. We do not sell personal data, show ads, or use third-party analytics or tracking.</p>
      <H>Cookies</H>
      <p>We use one essential cookie, <code>sid</code>, to keep you signed in. It is HTTP-only, sent only to Panelura and expires after 30 days or when you sign out. We use no advertising or analytics cookies.</p>
      <H>Who processes data for us</H>
      <ul className="list-disc space-y-1 pl-6">
        <li>Razorpay: payments and subscriptions.</li>
        <li>Resend: delivery of account emails.</li>
        <li>Our hosting, database, file storage and network providers (including Cloudflare), which store and carry the data on our behalf.</li>
      </ul>
      <p>They may use the data only to provide their service to us. We may disclose data when the law requires it.</p>
      <H>How long we keep it</H>
      <p>We keep your data while your account is open. When you ask us to delete your account, we delete its data within 30 days, except billing and invoice records we must keep under tax and accounting law. Backups are overwritten on a rolling schedule.</p>
      <H>Your rights</H>
      <p>You can ask to access, correct or delete your personal data, withdraw consent, nominate someone to act for you, or raise a grievance. Email <Mail to={LEGAL.privacyEmail} />; we reply within 30 days. You can correct your name and change your password yourself on the Profile page.</p>
      <H>Security</H>
      <p>Connections use HTTPS. Each workspace's data is isolated in the database, passwords are hashed, and access to accounts is logged. No system is perfectly secure; if a breach affects your data, we will tell you and the authorities as the law requires.</p>
      <H>Children</H>
      <p>Panelura is for people aged 18 and over and is not directed at children.</p>
      <H>Grievance officer</H>
      <p>{orPending(LEGAL.grievanceOfficer, 'name')}, {entity()}, {orPending(LEGAL.address, 'registered address')}. Email <Mail to={LEGAL.privacyEmail} />.</p>
      <H>Changes</H>
      <p>We will post changes here and tell you by email before material changes take effect.</p>
    </LegalPage>
  );
}

export function RefundsPage() {
  return (
    <LegalPage title="Cancellation & Refund Policy">
      <H>Free plan</H>
      <p>The Free plan costs nothing and needs no payment details.</p>
      <H>Paid plans</H>
      <p>
        {PAID_PLAN_CODES.map((c) => `${PLANS[c].name} ${fmtRupees(PLANS[c].pricePaise)}`).join(' · ')} per month, charged in advance through Razorpay and renewed monthly until you cancel.
      </p>
      <H>Cancelling</H>
      <p>Cancel at any time from Billing in the app. You will not be charged again, and your plan's features stay available until the end of the month you have paid for. After that the workspace moves to the Free plan. Your designs are kept; features and limits follow the Free plan.</p>
      <H>Changing plans</H>
      <p>The Billing page shows when a change takes effect and what you will be charged before you confirm it.</p>
      <H>Failed payments</H>
      <p>If a renewal fails, Razorpay retries it and your plan stays active meanwhile. We email you so you can update your payment method. If the payment still fails, the workspace moves to the Free plan; nothing is deleted.</p>
      <H>Refunds</H>
      <p>Subscription fees are not refunded for the unused part of a month. We do refund in full if you were charged twice for the same period, charged after you cancelled, or could not use a paid feature for a significant time because of a fault on our side. Write to <Mail to={LEGAL.supportEmail} /> within 7 days of the charge with your account email and the payment reference. Approved refunds go back to the original payment method through Razorpay, usually within 5–7 working days of approval; your bank may take longer to show it.</p>
    </LegalPage>
  );
}

export function ShippingPage() {
  return (
    <LegalPage title="Delivery Policy">
      <p>Panelura is online software. Nothing is shipped.</p>
      <H>How the service is delivered</H>
      <p>Your account works as soon as you register. When a payment is confirmed, the paid plan is turned on in your workspace automatically, usually within a few minutes. Export files are created in the app for you to download. Account and billing emails go to your registered email address.</p>
      <H>If access is not turned on</H>
      <p>If you paid and your plan is not active within 24 hours, write to <Mail to={LEGAL.supportEmail} /> with your account email and payment reference, and we will fix it or refund the payment.</p>
    </LegalPage>
  );
}

export function ContactPage() {
  return (
    <LegalPage title="Contact us">
      <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-3">
        <dt className="text-muted">Support</dt><dd><Mail to={LEGAL.supportEmail} /></dd>
        {LEGAL.phone && <><dt className="text-muted">Phone</dt><dd>{LEGAL.phone}</dd></>}
        <dt className="text-muted">Business</dt><dd>{entity()}</dd>
        <dt className="text-muted">Address</dt><dd>{orPending(LEGAL.address, 'registered address')}</dd>
        <dt className="text-muted">Grievance officer</dt><dd>{orPending(LEGAL.grievanceOfficer, 'name')}, <Mail to={LEGAL.privacyEmail} /></dd>
      </dl>
      <p className="text-sm text-muted">We aim to reply within two working days.</p>
    </LegalPage>
  );
}
