import { useState } from 'react';
import type { Me, VerificationEmailState } from '@panelura/contracts';
import { api, errorMessage } from '../../lib/api';
import { useSession } from '../../stores/session';
import { Button } from '../common/ui';

/** What we can truthfully say about the confirmation email, based on the recorded delivery state. */
export function verificationMessage(email: string, v: VerificationEmailState | null): { tone: 'warning' | 'danger' | 'info'; text: string; canResend: boolean } {
  if (!v) return { tone: 'warning', text: `Your email address ${email} is not confirmed yet and no confirmation email has been sent.`, canResend: true };
  if (v.devOnly) return { tone: 'info', text: 'Email delivery is not configured on this server (development mode). The confirmation link was written to the server log, not emailed.', canResend: true };
  switch (v.status) {
    case 'failed': return { tone: 'danger', text: `We could not send the confirmation email to ${email}. Please try again; if it keeps failing, check the address in your profile.`, canResend: true };
    case 'bounced':
    case 'complained': return { tone: 'danger', text: `The confirmation email to ${email} was rejected by the receiving mail server. Check that the address is correct.`, canResend: true };
    case 'delivered': return { tone: 'warning', text: `A confirmation email was delivered to the mail server for ${email}. If you cannot find it, check spam or send a new link.`, canResend: true };
    default: return { tone: 'warning', text: `Our email provider accepted a confirmation email for ${email}. It can take a few minutes to arrive; check spam if you do not see it.`, canResend: true };
  }
}

export function VerifyBanner({ me }: { me: Me }) {
  const load = useSession((s) => s.load);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (me.user.emailVerified) return null;
  const m = verificationMessage(me.user.email, me.verificationEmail);
  const color = { warning: 'bg-warning/10 text-warning border-warning/30', danger: 'bg-danger/10 text-danger border-danger/30', info: 'bg-accent2/10 text-accent2 border-accent2/30' }[m.tone];
  return (
    <div role="status" className={`flex flex-wrap items-center gap-3 border-b px-5 py-2 text-xs ${color}`}>
      <span className="flex-1">{error ?? m.text}</span>
      {m.canResend && (
        <Button variant="ghost" className="!px-2 !py-0.5 text-xs" busy={busy} onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api('/v1/auth/resend-verification', { method: 'POST' });
            await load();
          } catch (e) {
            setError(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}>Send a new link</Button>
      )}
    </div>
  );
}
