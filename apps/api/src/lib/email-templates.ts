import { GST_REGISTERED } from '@panelura/contracts';

// Branded transactional email templates. Plain text is always included; HTML is
// inline-styled table markup so it renders in common mail clients.

export interface Rendered { subject: string; text: string; html: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function layout(title: string, paragraphs: string[], action?: { label: string; url: string }, footnote?: string): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#C9D2DE">${esc(p)}</p>`).join('');
  const button = action
    ? `<p style="margin:24px 0"><a href="${esc(action.url)}" style="display:inline-block;background:#7865FF;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">${esc(action.label)}</a></p>
       <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#9BA8BA">If the button does not work, copy this address into your browser:<br><span style="color:#59C8FF;word-break:break-all">${esc(action.url)}</span></p>`
    : '';
  const foot = footnote ? `<p style="margin:16px 0 0;font-size:12px;color:#9BA8BA">${esc(footnote)}</p>` : '';
  return `<!doctype html><html><body style="margin:0;background:#0B0F17;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0B0F17;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#111827;border:1px solid #263247;border-radius:14px">
<tr><td style="padding:28px 32px 8px"><div style="font-weight:700;letter-spacing:.24em;color:#F4F6FA;font-size:14px">PANELURA</div>
<div style="font-size:10px;letter-spacing:.2em;color:#9BA8BA;margin-top:4px">DESIGN. OPTIMIZE. MANUFACTURE.</div></td></tr>
<tr><td style="padding:16px 32px 28px"><h1 style="margin:0 0 16px;font-size:20px;color:#F4F6FA">${esc(title)}</h1>${body}${button}${foot}</td></tr>
</table></td></tr></table></body></html>`;
}

function render(subject: string, title: string, paragraphs: string[], action?: { label: string; url: string }, footnote?: string): Rendered {
  const text = [title, '', ...paragraphs.flatMap((p) => [p, '']), ...(action ? [`${action.label}: ${action.url}`, ''] : []), ...(footnote ? [footnote, ''] : []), '— Panelura'].join('\n');
  return { subject, text, html: layout(title, paragraphs, action, footnote) };
}

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const templates = {
  verify_email: (d: { name: string; url: string }) =>
    render('Confirm your email for Panelura', `Confirm your email, ${d.name}`, ['Confirm this address to secure your Panelura account and receive billing notices.'], { label: 'Confirm email', url: d.url }, 'The link works once and expires in 72 hours. If you did not create an Panelura account, ignore this email.'),
  reset_password: (d: { url: string }) =>
    render('Reset your Panelura password', 'Reset your password', ['Someone (hopefully you) asked to reset the password for this Panelura account.'], { label: 'Choose a new password', url: d.url }, 'The link works once and expires in 1 hour. Resetting signs you out everywhere. If you did not ask for this, ignore this email.'),
  invite: (d: { orgName: string; url: string; days: number }) =>
    render(`You're invited to ${d.orgName} on Panelura`, `Join ${d.orgName}`, [`You have been invited to join the ${d.orgName} workspace on Panelura.`], { label: 'Accept invite', url: d.url }, `The link works once and expires in ${d.days} days.`),
  welcome: (d: { name: string; url: string }) =>
    render('Welcome to Panelura', `Welcome, ${d.name}`, ['Your email is confirmed. Create a project, set your cabinet dimensions and Panelura calculates the panels, cut list and sheet layouts.'], { label: 'Open Panelura', url: d.url }),
  subscription_active: (d: { plan: string; amountPaise: number; url: string }) =>
    render(`Your Panelura ${d.plan} plan is active`, `${d.plan} plan active`, [`Your ${d.plan} subscription is active at ${rupees(d.amountPaise)} per month${GST_REGISTERED ? ' (GST included)' : ''}.`, 'Your new features are available now.'], { label: 'View billing', url: d.url }),
  payment_failed: (d: { plan: string; url: string }) =>
    render('Panelura payment failed', 'We could not charge your renewal', [`The renewal payment for your ${d.plan} plan did not go through. Razorpay will retry automatically and your features stay on while it retries.`, 'To avoid losing access, check your payment method.'], { label: 'Review billing', url: d.url }),
  renewal: (d: { plan: string; amountPaise: number; invoiceNumber: string; url: string }) =>
    render(`Panelura ${d.plan} renewed`, 'Subscription renewed', [`We received ${rupees(d.amountPaise)}${GST_REGISTERED ? ' (GST included)' : ''} for your ${d.plan} plan. Invoice ${d.invoiceNumber} is in your billing history.`], { label: 'View invoice', url: d.url }),
  cancellation: (d: { plan: string; endsAt: string | null; url: string }) =>
    render('Your Panelura subscription is cancelled', 'Subscription cancelled', [d.endsAt ? `Your ${d.plan} plan stays active until ${d.endsAt}, then the workspace moves to Free.` : `Your ${d.plan} plan has ended and the workspace is on Free.`, 'Your projects are kept. Some may become read-only if they exceed the Free plan limits.'], { label: 'Resubscribe', url: d.url }),
  invoice: (d: { plan: string; amountPaise: number; invoiceNumber: string; url: string }) =>
    render(`Panelura invoice ${d.invoiceNumber}`, `Invoice ${d.invoiceNumber}`, [`Amount: ${rupees(d.amountPaise)}${GST_REGISTERED ? ' including GST' : ''}, for the ${d.plan} plan.`], { label: 'View billing history', url: d.url }),
} as const;

export type TemplateName = keyof typeof templates;
