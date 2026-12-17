import nodemailer from 'nodemailer';
import type { Env } from '../config/env.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
  /** Only the in-memory driver records mail (used by tests). */
  sent?: Email[];
}

export function createMailer(env: Env, log: (msg: string) => void): Mailer {
  if (env.EMAIL_DRIVER === 'memory') {
    const sent: Email[] = [];
    return { sent, send: async (e) => void sent.push(e) };
  }
  if (env.EMAIL_DRIVER === 'log') {
    return { send: async (e) => log(`[email to ${e.to}] ${e.subject}\n${e.text}`) };
  }
  const transport = nodemailer.createTransport(env.SMTP_URL!);
  return {
    send: async (e) => {
      await transport.sendMail({ from: env.EMAIL_FROM, to: e.to, subject: e.subject, text: e.text });
    },
  };
}
