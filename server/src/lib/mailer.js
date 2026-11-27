import nodemailer from 'nodemailer';
import { config } from '../config.js';

const { host, port, user, pass, from } = config.smtp;
const smtpConfigured = Boolean(host && port > 0 && user && pass && from);
const transporter = smtpConfigured ? nodemailer.createTransport({
  host,
  port,
  secure: port === 465,
  requireTLS: port !== 465,
  auth: { user, pass }
}) : null;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

function renderActionEmail({ heading, message, action, url }) {
  const safeHeading = escapeHtml(heading);
  const safeMessage = escapeHtml(message);
  const safeUrl = escapeHtml(url);
  const safeAction = escapeHtml(action);
  return {
    text: `${heading}\n\n${message}\n\n${action}: ${url}\n\nIf you did not request this, you can ignore this email.`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#172a49"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e9ef;border-radius:12px"><tr><td style="padding:32px"><div style="font-weight:700;font-size:18px;letter-spacing:-.3px;margin-bottom:24px">netwok<span style="color:#d66a2b">.</span></div><h1 style="font-size:22px;line-height:1.3;margin:0 0 12px;color:#172a49">${safeHeading}</h1><p style="font-size:15px;line-height:1.65;color:#4d596b;margin:0 0 24px">${safeMessage}</p><p style="margin:0 0 22px"><a href="${safeUrl}" style="display:inline-block;padding:13px 20px;border-radius:7px;background:#b95725;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700">${safeAction}</a></p><p style="font-size:12px;line-height:1.6;color:#687587;margin:0 0 6px">If the button does not work, copy and paste this link into your browser:</p><p style="font-size:12px;line-height:1.6;word-break:break-all;margin:0"><a href="${safeUrl}" style="color:#9c481f">${safeUrl}</a></p><p style="font-size:12px;line-height:1.6;color:#7a8492;margin:24px 0 0">If you did not request this, you can ignore this email.</p></td></tr></table><p style="font-size:11px;color:#8590a0;margin:16px 0 0">Netwok · referrals, with real people</p></td></tr></table></body></html>`
  };
}

function deliver({ to, subject, heading, message, action, url }) {
  const content = renderActionEmail({ heading, message, action, url });
  if (!smtpConfigured) {
    console.info(`\n✉️  ${subject} for ${to}: ${url}\n`);
    return;
  }
  void Promise.resolve().then(() => transporter.sendMail({ from, to, subject, ...content }))
    .catch((error) => console.error(`[mailer] Failed to send "${subject}" to ${to}:`, error));
}

export const mailer = {
  deliveryMode: smtpConfigured ? 'smtp' : 'console',
  sendVerification({ to, url }) {
    deliver({ to, url, subject:'Verify your Netwok email', heading:'Verify your email address', message:'Confirm your email to secure your account and continue using Netwok.', action:'Verify email' });
  },
  sendCompanyVerification({ to, url }) {
    deliver({ to, url, subject:'Verify your professional email', heading:'Verify your company email', message:'Confirm this address to help verify your professional identity on Netwok.', action:'Verify company email' });
  },
  sendPasswordReset({ to, url }) {
    deliver({ to, url, subject:'Reset your Netwok password', heading:'Choose a new password', message:'Use the secure link below to reset your Netwok password.', action:'Reset password' });
  },
  sendNotification({ to, title, message, url }) {
    deliver({ to, url, subject:`Netwok: ${title}`, heading:title, message, action:'Open Netwok' });
  }
};
