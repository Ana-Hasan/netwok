import { Router } from 'express';
import { z } from 'zod';
import Profile from '../models/Profile.js';
import SavedReferrer from '../models/SavedReferrer.js';
import User from '../models/User.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { emptyMetrics, getReferrerMetrics, responseLabel, slotsFor } from '../services/referrerMetrics.js';
import UserBlock from '../models/UserBlock.js';

const router = Router();
router.use(requireAuth, requireRole('student'));
const norm = (value) => String(value || '').trim().toLowerCase();
const list = (v) => Array.isArray(v) ? v : [];
const yearValues = (profile) => [...new Set(list(profile?.education).flatMap((row) => (row.dates || '').match(/(?:19|20)\d{2}/g)?.slice(-1) || []))];
const textMatches = (values, needle) => !needle || values.some((value) => norm(value).includes(norm(needle)));

async function directoryData(viewerId) {
  let users = await User.find({ role: 'referrer', emailVerifiedAt: { $ne: null }, referrerApprovedAt: { $ne: null } }).select('name referrerApprovedAt linkedinUrl').lean();
  if(viewerId){const blocks=await UserBlock.find({$or:[{blockerId:viewerId},{blockedId:viewerId}]}).select('blockerId blockedId').lean();const excluded=new Set(blocks.map(x=>String(x.blockerId)===String(viewerId)?String(x.blockedId):String(x.blockerId)));users=users.filter(x=>!excluded.has(String(x._id)));}
  if (!users.length) return [];
  const profiles = await Profile.find({ userId: { $in: users.map((u) => u._id) }, role: 'referrer' }).lean();
  const byUser = new Map(profiles.map((p) => [String(p.userId), p.data || {}]));
  const metrics = await getReferrerMetrics(users.map((u) => String(u._id)));
  return users.map((user) => {
    const profile = byUser.get(String(user._id)) || {};
    const trust = metrics.get(String(user._id)) || emptyMetrics();
    const capacity = slotsFor(profile, trust);
    return { id: String(user._id), name: user.name, approved: true, profile, trust, responseTime: trust.responseTimeDays, responseTimeLabel: responseLabel(trust.responseTimeDays), ...capacity };
  });
}

function matchScore(card, targetCompanies, targetRoles) {
  const p = card.profile;
  const companies = [p.company, ...list(p.targetCompanies)];
  const roles = [p.currentRole, ...list(p.referralRoles), ...list(p.domains)];
  const companyHits = targetCompanies.filter((target) => companies.some((company) => norm(company).includes(norm(target)) || norm(target).includes(norm(company))));
  const roleHits = targetRoles.filter((target) => roles.some((role) => norm(role).includes(norm(target)) || norm(target).includes(norm(role))));
  const score = companyHits.length * 5 + roleHits.length * 3 + Math.min(card.trust.referralsSubmitted, 10) * .05 + (card.trust.helpfulFeedback || 0) * .1;
  return { score, companyHits, roleHits };
}
function cardJson(card, match = null, saved = false) {
  return { id: card.id, name: card.name, photoUrl: card.profile.photoUrl || '', bannerUrl: card.profile.bannerUrl || '', headline: card.profile.headline || '', company: card.profile.company || '', role: card.profile.currentRole || '', location: card.profile.location || '', domains: list(card.profile.domains), referralRoles: list(card.profile.referralRoles), batch: yearValues(card.profile), verified: true, availability: card.availability, slotsLeft: card.slotsLeft, monthlyCap: card.cap, slotsLabel: card.slotsLabel, responseTimeDays: card.responseTime, responseTimeLabel: card.responseTimeLabel, requestsHandled: card.trust.requestsHandled, referralsSubmitted: card.trust.referralsSubmitted, acceptanceRate: card.trust.acceptanceRate, helpfulFeedback: card.trust.helpfulFeedback || 0, matchScore: match?.score || 0, matchReasons: match ? [...match.companyHits, ...match.roleHits].slice(0, 3) : [], saved };
}
async function savedIds(studentId) { const rows = await SavedReferrer.find({ studentId }).select('referrerId').lean(); return new Set(rows.map((row) => String(row.referrerId))); }

router.get('/filters', asyncRoute(async (req, res) => {
  const rows = await directoryData(req.user.id);
  const unique = (values) => [...new Set(values.filter(Boolean))].sort((a,b) => a.localeCompare(b));
  res.json({ filters: { companies: unique(rows.map((r) => r.profile.company)), roles: unique(rows.flatMap((r) => [r.profile.currentRole, ...list(r.profile.referralRoles)])), batches: unique(rows.flatMap((r) => yearValues(r.profile))), domains: unique(rows.flatMap((r) => list(r.profile.domains))) } });
}));

router.get('/saved', asyncRoute(async (req, res) => {
  const rows = await SavedReferrer.find({ studentId: req.user.id }).select('referrerId').lean();
  res.json({ ids: rows.map((row) => String(row.referrerId)) });
}));
router.post('/saved/:id', asyncRoute(async (req, res) => {
  const referrer = await User.findOne({ _id: req.params.id, role: 'referrer', referrerApprovedAt: { $ne: null }, emailVerifiedAt: { $ne: null } });
  if (!referrer) throw new HttpError(404, 'Approved referrer not found.');
  await SavedReferrer.updateOne({ studentId: req.user.id, referrerId: referrer.id }, { $setOnInsert: { studentId: req.user.id, referrerId: referrer.id } }, { upsert: true });
  res.status(201).json({ saved: true });
}));
router.delete('/saved/:id', asyncRoute(async (req, res) => {
  await SavedReferrer.deleteOne({ studentId: req.user.id, referrerId: req.params.id });
  res.json({ saved: false });
}));

router.get('/recommended', asyncRoute(async (req, res) => {
  const student = await Profile.findOne({ userId: req.user.id }).lean();
  const targetCompanies = list(student?.data?.targetCompanies);
  const targetRoles = list(student?.data?.targetRoles);
  const saved = await savedIds(req.user.id);
  const rows = await directoryData(req.user.id);
  const scored = rows.map((card) => ({ card, match: matchScore(card, targetCompanies, targetRoles) })).filter(({ match }) => match.score > 0);
  scored.sort((a,b) => b.match.score - a.match.score || (a.card.responseTime ?? Infinity) - (b.card.responseTime ?? Infinity) || b.card.trust.referralsSubmitted - a.card.trust.referralsSubmitted);
  res.json({ hasTargets: targetCompanies.length + targetRoles.length > 0, referrers: scored.slice(0, 5).map(({ card, match }) => cardJson(card, match, saved.has(card.id))) });
}));

router.get('/', asyncRoute(async (req, res) => {
  const query = z.object({ q: z.string().trim().max(120).optional(), company: z.string().trim().max(120).optional(), role: z.string().trim().max(120).optional(), batch: z.string().trim().max(10).optional(), domain: z.string().trim().max(80).optional(), availability: z.enum(['any','accepting','paused','offline','cap-reached']).optional(), responseTime: z.enum(['any','2d','5d','new']).optional(), sort: z.enum(['best-match','fastest','most-referrals']).optional(), page: z.coerce.number().int().min(1).max(10000).optional(), limit: z.coerce.number().int().min(1).max(50).optional() }).safeParse(req.query);
  if (!query.success) throw new HttpError(400, 'One or more discovery filters are invalid.');
  const params = query.data; const q = norm(params.q); const rows = await directoryData(req.user.id);
  const studentProfile = await Profile.findOne({ userId: req.user.id }).lean();
  const targetCompanies = list(studentProfile?.data?.targetCompanies); const targetRoles = list(studentProfile?.data?.targetRoles);
  const saved = await savedIds(req.user.id);
  let results = rows.filter((card) => {
    const p = card.profile;
    if (params.company && norm(p.company) !== norm(params.company)) return false;
    if (params.role && ![p.currentRole, ...list(p.referralRoles)].some((v) => norm(v) === norm(params.role))) return false;
    if (params.batch && !yearValues(p).includes(params.batch)) return false;
    if (params.domain && !list(p.domains).some((v) => norm(v) === norm(params.domain))) return false;
    if (params.availability && params.availability !== 'any' && card.availability !== params.availability) return false;
    if (params.responseTime === '2d' && (card.responseTime === null || card.responseTime > 2)) return false;
    if (params.responseTime === '5d' && (card.responseTime === null || card.responseTime > 5)) return false;
    if (params.responseTime === 'new' && card.responseTime !== null) return false;
    if (q && ![card.name,p.company,p.currentRole,p.headline,p.location,...list(p.domains),...list(p.referralRoles)].some((v) => norm(v).includes(q))) return false;
    return true;
  });
  if (params.sort === 'fastest') results.sort((a,b) => (a.responseTime ?? Infinity) - (b.responseTime ?? Infinity) || b.trust.referralsSubmitted - a.trust.referralsSubmitted);
  else if (params.sort === 'most-referrals') results.sort((a,b) => b.trust.referralsSubmitted - a.trust.referralsSubmitted || (a.responseTime ?? Infinity) - (b.responseTime ?? Infinity));
  else results.sort((a,b) => { const am = matchScore(a,targetCompanies,targetRoles); const bm = matchScore(b,targetCompanies,targetRoles); return bm.score-am.score || (a.responseTime ?? Infinity)-(b.responseTime ?? Infinity) || b.trust.referralsSubmitted-a.trust.referralsSubmitted; });
  const total = results.length; const page = params.page || 1; const limit = params.limit || 12; const pages = Math.max(1, Math.ceil(total / limit));
  res.json({ total, page, pages, referrers: results.slice((page-1)*limit,page*limit).map((card) => cardJson(card, matchScore(card,targetCompanies,targetRoles), saved.has(card.id))) });
}));

export default router;
