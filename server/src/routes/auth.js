import { Router } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import User from '../models/User.js';
import OneTimeToken from '../models/OneTimeToken.js';
import Profile from '../models/Profile.js';
import ReferralRequest from '../models/ReferralRequest.js';
import RequestAudit from '../models/RequestAudit.js';
import Notification from '../models/Notification.js';
import RequestCounter from '../models/RequestCounter.js';
import MonthlyCapacity from '../models/MonthlyCapacity.js';
import CapacityWaitlist from '../models/CapacityWaitlist.js';
import SavedReferrer from '../models/SavedReferrer.js';
import HelpfulFeedback from '../models/HelpfulFeedback.js';
import { config } from '../config.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { mailer } from '../lib/mailer.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const privateStorage = process.env.PRIVATE_STORAGE_DIR ? (path.isAbsolute(process.env.PRIVATE_STORAGE_DIR) ? process.env.PRIVATE_STORAGE_DIR : path.resolve(appRoot, process.env.PRIVATE_STORAGE_DIR)) : path.join(appRoot, 'server', 'private-uploads');
const emailSchema = z.string().trim().email().max(254).transform((v) => v.toLowerCase());
const passwordSchema = z.string().min(10).max(128).regex(/[a-z]/, 'Password must include a lowercase letter.').regex(/[A-Z]/, 'Password must include an uppercase letter.').regex(/[0-9]/, 'Password must include a number.');
const signupSchema = z.object({ name: z.string().trim().min(2).max(80), email: emailSchema, password: passwordSchema, role: z.enum(['student', 'referrer']), companyEmail: emailSchema.optional().or(z.literal('')), linkedinUrl: z.string().trim().url().max(300).optional().or(z.literal('')) });
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, emailVerified: Boolean(user.emailVerifiedAt), companyEmailVerified: Boolean(user.companyEmailVerifiedAt), referrerStatus: user.role !== 'referrer' ? null : user.referrerApprovedAt ? 'approved' : user.referrerRejectedAt ? 'rejected' : 'pending', theme: user.theme, notificationPreferences: Object.fromEntries(user.notificationPreferences || []), privacy: user.privacy });
const cookieOptions = () => ({ httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/', maxAge: 7 * 24 * 60 * 60 * 1000 });
function setSession(res, user) { res.cookie(config.cookieName, jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: config.jwtExpiresIn }), cookieOptions()); }
function rawToken() { return crypto.randomBytes(32).toString('hex'); }
async function issueOneTimeToken(user, purpose) {
  const raw = rawToken();
  await OneTimeToken.deleteMany({ userId: user.id, purpose });
  await OneTimeToken.create({ userId: user.id, purpose, tokenHash: crypto.createHash('sha256').update(raw).digest('hex'), expiresAt: new Date(Date.now() + config.tokenTtlMinutes * 60_000) });
  return raw;
}
router.post('/signup', asyncRoute(async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const input = parsed.data;
  if (await User.exists({ email: input.email })) throw new HttpError(409, 'An account with this email already exists.');
  if (input.role === 'student') {
    const domain = input.email.split('@')[1];
    if (!config.collegeDomains.includes(domain)) throw new HttpError(400, `Use your college email (${config.collegeDomains.map((d) => `@${d}`).join(', ')}).`);
  } else {
    if (!input.companyEmail && !input.linkedinUrl) throw new HttpError(400, 'Add a company email or LinkedIn profile to verify your referrer account.');
    if (input.linkedinUrl && !/^https?:\/\/(www\.)?linkedin\.com\//i.test(input.linkedinUrl)) throw new HttpError(400, 'Enter a valid LinkedIn profile URL.');
    if (input.companyEmail && input.companyEmail.split('@')[1] === 'gmail.com') throw new HttpError(400, 'Use a company email address, or verify with LinkedIn.');
  }
  const user = await User.create({ name: input.name, email: input.email, passwordHash: await bcrypt.hash(input.password, 12), role: input.role, companyEmail: input.companyEmail || '', linkedinUrl: input.linkedinUrl || '' });
  if (user.role === 'referrer') await Profile.updateOne({ userId: user.id }, { $setOnInsert: { userId: user.id, role: 'referrer', data: { availability: 'accepting', monthlyCap: 5 } } }, { upsert: true });
  const token = await issueOneTimeToken(user, 'verify-email');
  await mailer.sendVerification({ to: user.email, url: `${config.clientUrl}/verify-email?token=${token}` });
  if (user.companyEmail) {
    const companyToken = await issueOneTimeToken(user, 'verify-company-email');
    await mailer.sendCompanyVerification({ to: user.companyEmail, url: `${config.clientUrl}/verify-email?token=${companyToken}` });
  }
  setSession(res, user);
  res.status(201).json({ user: publicUser(user), message: mailer.deliveryMode === 'console' ? 'Account created. Verification link logged in the backend terminal.' : 'Account created. Check your email for a verification link.' });
}));

router.post('/login', asyncRoute(async (req, res) => {
  const parsed = z.object({ email: emailSchema, password: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Enter a valid email and password.');
  const user = await User.findOne({ email: parsed.data.email }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) throw new HttpError(401, 'Email or password is incorrect.');
  setSession(res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', (req, res) => { res.clearCookie(config.cookieName, { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', path: '/' }); res.json({ ok: true }); });
router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

router.post('/verify-email', asyncRoute(async (req, res) => {
  const raw = z.string().min(32).safeParse(req.body?.token);
  if (!raw.success) throw new HttpError(400, 'This verification link is invalid or expired.');
  const tokenHash = crypto.createHash('sha256').update(raw.data).digest('hex');
  const token = await OneTimeToken.findOne({ tokenHash, purpose: { $in: ['verify-email', 'verify-company-email'] }, expiresAt: { $gt: new Date() } });
  if (!token) throw new HttpError(400, 'This verification link is invalid or expired.');
  const field = token.purpose === 'verify-company-email' ? 'companyEmailVerifiedAt' : 'emailVerifiedAt';
  const user = await User.findByIdAndUpdate(token.userId, { [field]: new Date() }, { new: true });
  await token.deleteOne();
  res.json({ user: publicUser(user), message: 'Email verified.' });
}));

router.post('/resend-verification', requireAuth, asyncRoute(async (req, res) => {
  if (req.user.emailVerifiedAt) return res.json({ message: 'Your email is already verified.' });
  const token = await issueOneTimeToken(req.user, 'verify-email');
  await mailer.sendVerification({ to: req.user.email, url: `${config.clientUrl}/verify-email?token=${token}` });
  res.json({ message: mailer.deliveryMode === 'console' ? 'Verification link logged in the backend terminal.' : 'A new verification link has been sent.' });
}));

router.post('/forgot-password', asyncRoute(async (req, res) => {
  const parsed = z.object({ email: emailSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Enter a valid email address.');
  const user = await User.findOne({ email: parsed.data.email });
  if (user) { const token = await issueOneTimeToken(user, 'reset-password'); await mailer.sendPasswordReset({ to: user.email, url: `${config.clientUrl}/reset-password?token=${token}` }); }
  res.json({ message: mailer.deliveryMode === 'console' ? 'If that email has an account, its reset link is logged in the backend terminal.' : 'If that email has an account, a reset link is on its way.' });
}));

router.post('/reset-password', asyncRoute(async (req, res) => {
  const parsed = z.object({ token: z.string().min(32), password: passwordSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const tokenHash = crypto.createHash('sha256').update(parsed.data.token).digest('hex');
  const token = await OneTimeToken.findOne({ tokenHash, purpose: 'reset-password', expiresAt: { $gt: new Date() } });
  if (!token) throw new HttpError(400, 'This reset link is invalid or expired.');
  await User.findByIdAndUpdate(token.userId, { passwordHash: await bcrypt.hash(parsed.data.password, 12) });
  await OneTimeToken.deleteMany({ userId: token.userId });
  res.json({ message: 'Password updated. You can now sign in.' });
}));

router.post('/change-password', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ currentPassword: z.string().min(1), password: passwordSchema }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!(await bcrypt.compare(parsed.data.currentPassword, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect.');
  user.passwordHash = await bcrypt.hash(parsed.data.password, 12);
  await user.save(); setSession(res, user);
  res.json({ message: 'Password changed.' });
}));

router.patch('/settings', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ theme: z.enum(['light', 'dark']).optional(), privacy: z.object({ profileVisibility: z.enum(['requested', 'verified']) }).optional(), notificationPreferences: z.record(z.boolean()).optional() }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Settings are invalid.');
  if (parsed.data.theme) req.user.theme = parsed.data.theme;
  if (parsed.data.privacy) req.user.privacy = parsed.data.privacy;
  if (parsed.data.notificationPreferences) req.user.notificationPreferences = parsed.data.notificationPreferences;
  await req.user.save(); res.json({ user: publicUser(req.user) });
}));

router.delete('/account', requireAuth, asyncRoute(async (req, res) => {
  const parsed = z.object({ password: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Enter your password to delete your account.');
  const user = await User.findById(req.user.id).select('+passwordHash');
  if (!(await bcrypt.compare(parsed.data.password, user.passwordHash))) throw new HttpError(400, 'Password is incorrect.');
  const profile = await Profile.findOne({ userId: user.id });
  if (profile?.resume?.filename) await fs.unlink(path.join(privateStorage, profile.resume.filename)).catch(() => {});
  const relatedRequests = await ReferralRequest.find({ $or: [{ studentId: user.id }, { referrerId: user.id }] }).select('_id resumeFilename').lean();
  const requestIds = relatedRequests.map((request) => request._id);
  const resumeFiles = relatedRequests.map((request) => request.resumeFilename).filter(Boolean);
  await Promise.all(resumeFiles.map((filename) => fs.unlink(path.join(privateStorage, path.basename(filename))).catch(() => {})));
  await Promise.all([user.deleteOne(), OneTimeToken.deleteMany({ userId: user.id }), Profile.deleteOne({ userId: user.id }), ReferralRequest.deleteMany({ $or: [{ studentId: user.id }, { referrerId: user.id }] }), RequestAudit.deleteMany({ $or: [{ by: user.id }, { requestId: { $in: requestIds } }] }), Notification.deleteMany({ userId: user.id }), RequestCounter.deleteOne({ userId: user.id }), MonthlyCapacity.deleteMany({ referrerId: user.id }), CapacityWaitlist.deleteMany({ $or: [{ studentId: user.id }, { referrerId: user.id }] }), SavedReferrer.deleteMany({ $or: [{ studentId: user.id }, { referrerId: user.id }] }), HelpfulFeedback.deleteMany({ $or: [{ studentId: user.id }, { referrerId: user.id }] })]);
  res.clearCookie(config.cookieName, cookieOptions()); res.json({ message: 'Account deleted.' });
}));

export default router;
