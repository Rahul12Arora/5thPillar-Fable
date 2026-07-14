import nodemailer from 'nodemailer';
import { env, isTest } from '../config/env.js';
import { logger } from './logger.js';

/**
 * Email provider abstraction (§7.7): Mailhog locally via SMTP; SES/Resend
 * adapters can replace the transport without touching call sites.
 */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

const transport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: false,
});

/** Test hook: captured messages instead of SMTP. */
export const sentMail: MailMessage[] = [];

export async function sendMail(msg: MailMessage): Promise<void> {
  if (isTest) {
    sentMail.push(msg);
    return;
  }
  try {
    await transport.sendMail({ from: env.EMAIL_FROM, ...msg });
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'mail send failed');
  }
}
