// Eigentlicher Versand per SMTP. Ohne SMTP_HOST läuft der „Protokoll-Modus“:
// E-Mails werden nur ins Server-Log geschrieben und als `logged` markiert.
import nodemailer, { type Transporter } from 'nodemailer';

export interface OutgoingMail { to: string; subject: string; text: string; ics?: string | null }
export type SendFn = (m: OutgoingMail) => Promise<'sent' | 'logged'>;

export const smtpConfigured = () => !!process.env.SMTP_HOST;

let transporter: Transporter | null = null;
function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 587);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

export const sendMail: SendFn = async m => {
  if (!smtpConfigured()) {
    console.log(`[mail] (kein SMTP, nur protokolliert) an ${m.to}: ${m.subject}`);
    return 'logged';
  }
  await getTransporter().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    replyTo: process.env.MAIL_REPLY_TO || undefined,
    to: m.to,
    subject: m.subject,
    text: m.text,
    icalEvent: m.ics ? { filename: 'termin.ics', method: m.ics.includes('METHOD:CANCEL') ? 'CANCEL' : 'PUBLISH', content: m.ics } : undefined,
  });
  return 'sent';
};
