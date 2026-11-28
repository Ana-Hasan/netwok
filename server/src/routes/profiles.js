import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import Profile from '../models/Profile.js';
import HelpfulFeedback from '../models/HelpfulFeedback.js';
import CapacityWaitlist from '../models/CapacityWaitlist.js';
import ReferralRequest from '../models/ReferralRequest.js';
import User from '../models/User.js';
import { config } from '../config.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { emptyMetrics, getReferrerMetrics, responseLabel, slotsFor } from '../services/referrerMetrics.js';
import { getMonthlyCapacity, setMonthlyCap } from '../services/capacity.js';
import { reopenCapacity } from '../services/notifications.js';
import UserBlock from '../models/UserBlock.js';

const router = Router();
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const root = process.env.PRIVATE_STORAGE_DIR ? (path.isAbsolute(process.env.PRIVATE_STORAGE_DIR) ? process.env.PRIVATE_STORAGE_DIR : path.resolve(appRoot, process.env.PRIVATE_STORAGE_DIR)) : path.join(appRoot, 'server', 'private-uploads');
const mediaRoot = process.env.PROFILE_MEDIA_DIR ? (path.isAbsolute(process.env.PROFILE_MEDIA_DIR) ? process.env.PROFILE_MEDIA_DIR : path.resolve(appRoot, process.env.PROFILE_MEDIA_DIR)) : path.join(appRoot, 'server', 'profile-media');
const text = (max = 500) => z.string().trim().max(max);
const textList = (maxItems = 30, maxLength = 180) => z.array(text(maxLength)).max(maxItems);
const safeUrl = z.string().url().max(500).refine((value) => /^https?:\/\//i.test(value), 'Links must use HTTP or HTTPS.');
const linkList = z.array(z.object({ label: text(50), url: safeUrl })).max(20);
const imageUrl = z.string().max(500).refine((value) => value === '' || (value.startsWith('/api/media/profiles/') && /^[a-f\d-]+\.(?:jpg|png|webp)$/i.test(value.slice('/api/media/profiles/'.length))) || safeUrl.safeParse(value).success, 'Choose a valid image.');
const experienceList = z.array(z.object({ company: text(100), role: text(100), dates: text(80), description: text(700) })).max(20);
const educationList = z.array(z.object({ school: text(120), degree: text(100), branch: text(100), dates: text(80), details: text(500) })).max(12);
const projectList = z.array(z.object({ title: text(120), description: text(700), tech: textList(20, 50), url: safeUrl.or(z.literal('')) })).max(20);
const certificationList = z.array(z.object({ name: text(120), issuer: text(120), date: text(50), url: safeUrl.or(z.literal('')) })).max(20);
const achievementList = z.array(z.object({ title: text(120), detail: text(500), date: text(50) })).max(30);
const studentSchema = z.object({ photoUrl: imageUrl.optional(), bannerUrl: imageUrl.optional(), headline: text(180).optional(), college: text(120).optional(), branch: text(100).optional(), graduationYear: z.union([z.number().int().min(2000).max(2100), z.literal('')]).optional(), location: text(100).optional(), openTo: textList(5, 40).optional(), targetRoles: textList(20, 80).optional(), targetCompanies: textList(20, 100).optional(), about: text(1500).optional(), education: educationList.optional(), experience: experienceList.optional(), projects: projectList.optional(), skills: z.object({ languages: textList(), frameworks: textList(), tools: textList(), pinned: textList(8, 50) }).optional(), certifications: certificationList.optional(), achievements: achievementList.optional(), links: linkList.optional() }).strict();
const referrerSchema = z.object({ photoUrl: imageUrl.optional(), bannerUrl: imageUrl.optional(), headline: text(180).optional(), company: text(120).optional(), currentRole: text(120).optional(), location: text(100).optional(), availability: z.enum(['accepting','paused','offline']).optional(), monthlyCap: z.number().int().min(1).max(20).optional(), about: text(1500).optional(), workHistory: experienceList.optional(), education: educationList.optional(), skills: textList(50, 60).optional(), domains: textList(30, 60).optional(), certifications: certificationList.optional(), achievements: achievementList.optional(), referralRoles: textList(30, 100).optional(), whatILookFor: text(1000).optional(), whatIWontDo: text(1000).optional() }).strict();
const publicUser = (u) => ({ id: u.id, name: u.name, role: u.role, referrerStatus: u.referrerApprovedAt ? 'approved' : 'pending' });
const serialize = (profile, user, own = false) => ({ id: user.id, name: user.name, role: user.role, verified: !!user.referrerApprovedAt, referrerStatus: publicUser(user).referrerStatus, profile: profile?.data || {}, resume: own && profile?.resume ? { originalName: profile.resume.originalName, size: profile.resume.size, uploadedAt: profile.resume.uploadedAt } : undefined, updatedAt: profile?.updatedAt || null });
async function ensureProfile(user) { return Profile.findOneAndUpdate({ userId: user.id }, { $setOnInsert: { userId: user.id, role: user.role, data: {} } }, { upsert: true, new: true }); }
function profileStrength(role, d) {
  const fields = role === 'student'
    ? [['photoUrl', 'Add a profile photo'], ['headline', 'Write a clear headline'], ['college', 'Add your college'], ['about', 'Add a short introduction'], ['education', 'Add your education'], ['experience', 'Add relevant experience'], ['projects', 'Add a project'], ['skills', 'Add your skills'], ['links', 'Add a LinkedIn or portfolio link'], ['certifications', 'Add a certification or achievement']]
    : [['photoUrl', 'Add a profile photo'], ['headline', 'Write a clear headline'], ['company', 'Add your current company'], ['currentRole', 'Add your current role'], ['about', 'Tell students how you can help'], ['workHistory', 'Add work history'], ['education', 'Add your education'], ['domains', 'Add your support areas'], ['referralRoles', 'List roles you can refer for'], ['whatILookFor', 'Explain what makes a strong request']];
  const done = fields.filter(([key]) => { const value = d?.[key]; return Array.isArray(value) ? value.length > 0 : typeof value === 'object' && value ? Object.values(value).some((v) => Array.isArray(v) && v.length) : Boolean(value); }).length;
  const score = Math.round((done / fields.length) * 100);
  const next = fields.find(([key]) => { const value = d?.[key]; return Array.isArray(value) ? value.length === 0 : typeof value === 'object' && value ? !Object.values(value).some((v) => Array.isArray(v) && v.length) : !value; });
  const target = Math.min(100, Math.ceil((score + 1) / 10) * 10);
  return { score, nudge: next ? `${next[1]} to reach ${target}%` : 'Your profile is looking great.' };
}
const resumePath = (filename) => path.join(root, filename);
const parseProfileData = (body, schema) => schema.safeParse(body);

router.use(requireAuth);
router.get('/mine', asyncRoute(async (req, res) => {
  if (!['student', 'referrer'].includes(req.user.role)) throw new HttpError(403, 'Profiles are for students and referrers.');
  const doc = await ensureProfile(req.user);
  res.json({ ...serialize(doc, req.user, true), resumeAvailable: !!doc.resume, strength: profileStrength(req.user.role, doc.data) });
}));
router.post('/mine/media/:kind', asyncRoute(async (req, res) => {
  if (!['student', 'referrer'].includes(req.user.role)) throw new HttpError(403, 'Only students and referrers can upload profile images.');
  const kind = req.params.kind;
  if (!['photo', 'banner'].includes(kind)) throw new HttpError(400, 'Choose a profile photo or banner.');
  const maxBytes = kind === 'photo' ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
  const parsed = z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().min(8).max(7_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Choose a JPG, PNG, or WebP image.');
  const bytes = Buffer.from(parsed.data.data, 'base64');
  const valid = parsed.data.contentType === 'image/jpeg' ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff : parsed.data.contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (bytes.length > maxBytes || !valid) throw new HttpError(400, `Choose a valid JPG, PNG, or WebP image under ${kind === 'photo' ? '2' : '5'} MB.`);
  const extension = parsed.data.contentType === 'image/jpeg' ? 'jpg' : parsed.data.contentType.split('/')[1];
  const filename = `${crypto.randomUUID()}.${extension}`;
  await fs.mkdir(mediaRoot, { recursive: true });
  await fs.writeFile(path.join(mediaRoot, filename), bytes, { flag: 'wx', mode: 0o644 });
  const url = `/api/media/profiles/${filename}`;
  const doc = await ensureProfile(req.user);
  const field = kind === 'photo' ? 'photoUrl' : 'bannerUrl';
  const previous = doc.data?.[field];
  doc.data = { ...(doc.data || {}), [field]: url };
  try { await doc.save(); } catch (error) { await fs.unlink(path.join(mediaRoot, filename)).catch(() => {}); throw error; }
  if (typeof previous === 'string' && previous.startsWith('/api/media/profiles/')) await fs.unlink(path.join(mediaRoot, path.basename(previous))).catch(() => {});
  res.status(201).json({ url, kind });
}));
router.delete('/mine/media/:kind', asyncRoute(async (req, res) => {
  if (!['student', 'referrer'].includes(req.user.role)) throw new HttpError(403, 'Only students and referrers can manage profile images.');
  if (!['photo', 'banner'].includes(req.params.kind)) throw new HttpError(400, 'Choose a profile photo or banner.');
  const doc = await Profile.findOne({ userId: req.user.id });
  const field = req.params.kind === 'photo' ? 'photoUrl' : 'bannerUrl';
  const previous = doc?.data?.[field];
  if (doc) { doc.data = { ...(doc.data || {}), [field]: '' }; await doc.save(); }
  if (typeof previous === 'string' && previous.startsWith('/api/media/profiles/')) await fs.unlink(path.join(mediaRoot, path.basename(previous))).catch(() => {});
  res.json({ ok: true });
}));
router.put('/mine', asyncRoute(async (req, res) => {
  if (!['student', 'referrer'].includes(req.user.role)) throw new HttpError(403, 'Profiles are for students and referrers.');
  const parsed = parseProfileData(req.body, req.user.role === 'student' ? studentSchema : referrerSchema);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0].message);
  const doc = await ensureProfile(req.user);
  const previousAvailability = doc.data?.availability || 'accepting';
  const previousCap = Number(doc.data?.monthlyCap) || 5;
  let capacity = null;
  if (req.user.role === 'referrer' && parsed.data.monthlyCap !== undefined) capacity = await setMonthlyCap(req.user.id, parsed.data.monthlyCap);
  doc.data = { ...(doc.data || {}), ...parsed.data };
  await doc.save();
  if (req.user.role === 'referrer' && (parsed.data.availability === 'accepting' && previousAvailability !== 'accepting' || parsed.data.monthlyCap !== undefined && parsed.data.monthlyCap > previousCap)) {
    capacity ||= await getMonthlyCapacity(req.user.id, Number(doc.data.monthlyCap) || 5);
    if (doc.data.availability !== 'offline' && doc.data.availability !== 'paused' && capacity.acceptedCount < capacity.cap) await reopenCapacity(req.user.id, req.user.name);
  }
  res.json({ ...serialize(doc, req.user, true), strength: profileStrength(req.user.role, doc.data) });
}));
router.post('/mine/resume', asyncRoute(async (req, res) => {
  if (req.user.role !== 'student') throw new HttpError(403, 'Only students can upload a resume.');
  const parsed = z.object({ filename: z.string().trim().min(5).max(180), contentType: z.literal('application/pdf'), data: z.string().min(8).max(7_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/) }).safeParse(req.body);
  if (!parsed.success || path.extname(parsed.data?.filename || '').toLowerCase() !== '.pdf') throw new HttpError(400, 'Choose a valid PDF file under 5 MB.');
  const bytes = Buffer.from(parsed.data.data, 'base64');
  if (bytes.length > 5 * 1024 * 1024 || bytes.toString('ascii', 0, 5) !== '%PDF-') throw new HttpError(400, 'That file is not a valid PDF under 5 MB.');
  const filename = `${req.user.id}-${crypto.randomBytes(18).toString('hex')}.pdf`;
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, filename), bytes, { flag: 'wx', mode: 0o600 });
  const doc = await ensureProfile(req.user);
  if (doc.resume?.filename) await fs.unlink(resumePath(doc.resume.filename)).catch(() => {});
  doc.resume = { filename, originalName: path.basename(parsed.data.filename).slice(0, 180), size: bytes.length, uploadedAt: new Date() };
  await doc.save();
  res.status(201).json({ resume: { originalName: doc.resume.originalName, size: doc.resume.size, uploadedAt: doc.resume.uploadedAt } });
}));
router.delete('/mine/resume', asyncRoute(async (req, res) => {
  if (req.user.role !== 'student') throw new HttpError(403, 'Only students can manage a resume.');
  const doc = await Profile.findOne({ userId: req.user.id });
  if (doc?.resume?.filename) await fs.unlink(resumePath(doc.resume.filename)).catch(() => {});
  if (doc) { doc.resume = undefined; await doc.save(); }
  res.json({ ok: true });
}));
router.get('/:id/resume-link', asyncRoute(async (req, res) => {
  if (req.user.role !== 'referrer' || !req.user.referrerApprovedAt) throw new HttpError(403, 'An approved referrer account is required.');
  const student = await User.findOne({ _id: req.params.id, role: 'student' });
  if (!student || !(await ReferralRequest.exists({ studentId: student.id, referrerId: req.user.id }))) throw new HttpError(403, 'Resume access is available only to the referrer this student applied to.');
  const profile = await Profile.findOne({ userId: student.id });
  if (!profile?.resume?.filename) throw new HttpError(404, 'No resume has been shared.');
  const exp = Math.floor(Date.now() / 1000) + 5 * 60;
  const payload = `${student.id}.${req.user.id}.${exp}`;
  const sig = crypto.createHmac('sha256', config.jwtSecret).update(payload).digest('hex');
  res.json({ url: `/api/profiles/${student.id}/resume?referrer=${req.user.id}&exp=${exp}&sig=${sig}`, expiresInSeconds: 300 });
}));
router.get('/:id/resume', asyncRoute(async (req, res) => {
  const referrer = await User.findOne({ _id: req.query.referrer, role: 'referrer', referrerApprovedAt: { $ne: null } });
  const exp = Number(req.query.exp);
  if (!referrer || !Number.isInteger(exp) || exp < Date.now() / 1000) throw new HttpError(403, 'This resume link is invalid or expired.');
  const payload = `${req.params.id}.${referrer.id}.${exp}`;
  const expected = crypto.createHmac('sha256', config.jwtSecret).update(payload).digest();
  let supplied; try { supplied = Buffer.from(String(req.query.sig), 'hex'); } catch { supplied = Buffer.alloc(0); }
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) throw new HttpError(403, 'This resume link is invalid or expired.');
  if (!(await ReferralRequest.exists({ studentId: req.params.id, referrerId: referrer.id }))) throw new HttpError(403, 'Resume access is no longer available.');
  const profile = await Profile.findOne({ userId: req.params.id });
  if (!profile?.resume?.filename) throw new HttpError(404, 'Resume not found.');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${path.basename(profile.resume.originalName)}"`, 'Cache-Control': 'private, no-store, max-age=0' });
  res.sendFile(resumePath(profile.resume.filename));
}));
router.post('/:id/helpful', asyncRoute(async (req, res) => {
  if (req.user.role !== 'student') throw new HttpError(403, 'Only students can leave helpful feedback.');
  const referrer = await User.findOne({ _id: req.params.id, role: 'referrer', referrerApprovedAt: { $ne: null } });
  if (!referrer) throw new HttpError(404, 'Referrer profile not found.');
  const request = await ReferralRequest.findOne({ studentId: req.user.id, referrerId: referrer.id, status: { $in: ['accepted','referred','interview','offer','rejected'] } }).sort({ updatedAt: -1 });
  if (!request) throw new HttpError(403, 'Helpful feedback is available after a referrer has responded to your request.');
  if (await HelpfulFeedback.exists({ studentId: req.user.id, requestId: request.id })) throw new HttpError(409, 'You already marked this referrer helpful.');
  await HelpfulFeedback.create({ studentId: req.user.id, referrerId: referrer.id, requestId: request.id, isHelpful: true });
  res.status(201).json({ helpful: true });
}));
router.get('/:id', asyncRoute(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: { $in: ['student', 'referrer'] } });
  if (!user) throw new HttpError(404, 'Profile not found.');
  const own = user.id === req.user.id;
  if (!own && await UserBlock.exists({ $or: [{ blockerId: req.user.id, blockedId: user.id }, { blockerId: user.id, blockedId: req.user.id }] })) throw new HttpError(404, 'Profile not found.');
  if (user.role === 'referrer' && !own && !user.referrerApprovedAt) throw new HttpError(404, 'Profile not found.');
  if (user.role === 'student' && !own) {
    if (req.user.role !== 'referrer' || !req.user.referrerApprovedAt) throw new HttpError(403, 'Only approved referrers can view student profiles.');
    if (user.privacy?.profileVisibility !== 'verified' && !(await ReferralRequest.exists({ studentId: user.id, referrerId: req.user.id }))) throw new HttpError(403, 'This student shares their profile only with referrers they have approached.');
  }
  const profile = await Profile.findOne({ userId: user.id });
  const hasApplied = !own && user.role === 'student' && req.user.role === 'referrer' ? Boolean(await ReferralRequest.exists({ studentId: user.id, referrerId: req.user.id })) : own;
  const metrics = user.role === 'referrer' ? (await getReferrerMetrics([user.id])).get(user.id) || emptyMetrics() : undefined;
  let canLeaveHelpful = false; let hasMarkedHelpful = false;
  if (user.role === 'referrer' && !own && req.user.role === 'student') {
    const request = await ReferralRequest.findOne({ studentId: req.user.id, referrerId: user.id, status: { $in: ['accepted','referred','interview','offer','rejected'] } }).sort({ updatedAt: -1 });
    if (request) { hasMarkedHelpful = Boolean(await HelpfulFeedback.exists({ studentId: req.user.id, requestId: request.id })); canLeaveHelpful = !hasMarkedHelpful; }
  }
  const capacity = metrics ? slotsFor(profile?.data || {}, metrics) : null;
  const isStudentViewingReferrer = user.role === 'referrer' && !own && req.user.role === 'student';
  const canRequest = Boolean(isStudentViewingReferrer && req.user.emailVerifiedAt && user.referrerApprovedAt && (profile?.data?.availability || 'accepting') === 'accepting' && capacity?.slotsLeft > 0);
  const canWaitlist = Boolean(isStudentViewingReferrer && req.user.emailVerifiedAt && !canRequest);
  const isWaiting = canWaitlist ? Boolean(await CapacityWaitlist.exists({ studentId: req.user.id, referrerId: user.id })) : false;
  res.json({ ...serialize(profile, user, own), viewerRole: req.user.role, viewerEmailVerified:Boolean(req.user.emailVerifiedAt), canRequest, canWaitlist, isWaiting, resumeAvailable: Boolean(hasApplied && profile?.resume?.filename), strength: profileStrength(user.role, profile?.data || {}), canLeaveHelpful, hasMarkedHelpful, trustSignals: metrics ? { ...metrics, responseTimeLabel: responseLabel(metrics.responseTimeDays), ...capacity } : undefined });
}));

export default router;
