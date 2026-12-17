import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Env } from '../config/env.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendResult {
  /** The provider's id for the message, when it gives one. */
  messageId: string | null;
}

export interface Mailer {
  /** 'log' and 'memory' never deliver anything. */
  readonly provider: 'log' | 'memory' | 'smtp' | 'resend';
  readonly delivers: boolean;
  /** Resolves when the provider accepted the request; throws when it refused or failed. */
  send(email: Email): Promise<SendResult>;
  /** Memory driver only (tests): messages "sent". */
  sent?: Email[];
  /** Memory driver only (tests): make the next sends fail with this message. */
  failWith?: string | null;
}

export class EmailSendError extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
  }
}

export function createMailer(env: Env, log: (msg: string) => void, fetchImpl: typeof fetch = fetch): Mailer {
  if (env.EMAIL_DRIVER === 'memory') {
    const m: Mailer = {
      provider: 'memory', delivers: false, sent: [], failWith: null,
      send: async (e) => {
        if (m.failWith) throw new EmailSendError(m.failWith, true);
        m.sent!.push(e);
        return { messageId: `mem_${randomUUID()}` };
      },
    };
    return m;
  }
  if (env.EMAIL_DRIVER === 'log') {
    return {
      provider: 'log', delivers: false,
      send: async (e) => {
        // Development only (refused in production): the text includes single-use links.
        log(`[email to ${e.to}] ${e.subject}\n${e.text}`);
        return { messageId: null };
      },
    };
  }
  if (env.EMAIL_DRIVER === 'resend') return resendMailer(env.RESEND_API_KEY!, env.EMAIL_FROM, fetchImpl);
  const transport = nodemailer.createTransport(env.SMTP_URL!);
  return {
    provider: 'smtp', delivers: true,
    send: async (e) => {
      try {
        const info = await transport.sendMail({ from: env.EMAIL_FROM, to: e.to, subject: e.subject, text: e.text, html: e.html });
        return { messageId: info.messageId ?? null };
      } catch (err) {
        const code = (err as { responseCode?: number }).responseCode;
        throw new EmailSendError(`SMTP error${code ? ` ${code}` : ''}: ${(err as Error).message}`.slice(0, 300), code !== undefined && code >= 500);
      }
    },
  };
}

/** Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
export function resendMailer(apiKey: string, from: string, fetchImpl: typeof fetch = fetch): Mailer {
  return {
    provider: 'resend', delivers: true,
    send: async (e) => {
      let res: Response;
      try {
        res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [e.to], subject: e.subject, text: e.text, html: e.html }),
          signal: AbortSignal.timeout(10_000),
        });
      } catch (err) {
        throw new EmailSendError(`Email provider unreachable: ${(err as Error).name}`, false);
      }
      if (!res.ok) {
        const body = (await res.text()).slice(0, 300);
        // 4xx (bad recipient, unverified domain, bad key) will not succeed on retry; 429/5xx may.
        throw new EmailSendError(`Email provider refused the message (${res.status}): ${body}`, res.status < 500 && res.status !== 429);
      }
      const json = (await res.json()) as { id?: string };
      return { messageId: json.id ?? null };
    },
  };
}
