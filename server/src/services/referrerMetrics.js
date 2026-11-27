import mongoose from 'mongoose';
import ReferralRequest from '../models/ReferralRequest.js';
import HelpfulFeedback from '../models/HelpfulFeedback.js';

const handledStatuses = ['accepted', 'declined', 'more-info', 'referred', 'interview', 'offer', 'rejected'];
const acceptedStatuses = ['accepted', 'referred', 'interview', 'offer', 'rejected'];
const referredStatuses = ['referred', 'interview', 'offer', 'rejected'];

export async function getReferrerMetrics(ids) {
  if (!ids.length) return new Map();
  const [requests, feedback] = await Promise.all([
    ReferralRequest.aggregate([
      { $match: { referrerId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) } } },
      { $group: { _id: '$referrerId', total: { $sum: 1 }, handled: { $sum: { $cond: [{ $in: ['$status', handledStatuses] }, 1, 0] } }, accepted: { $sum: { $cond: [{ $in: ['$status', acceptedStatuses] }, 1, 0] } }, referred: { $sum: { $cond: [{ $in: ['$status', referredStatuses] }, 1, 0] } }, interviews: { $sum: { $cond: [{ $in: ['$status', ['interview', 'offer']] }, 1, 0] } }, offers: { $sum: { $cond: [{ $eq: ['$status', 'offer'] }, 1, 0] } }, rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } }, avgResponseMs: { $avg: { $cond: [{ $and: [{ $ne: ['$respondedAt', null] }, { $ne: ['$createdAt', null] }] }, { $subtract: ['$respondedAt', '$createdAt'] }, null] } }, acceptedThisMonth: { $sum: { $cond: [{ $and: [{ $in: ['$status', acceptedStatuses] }, { $gte: ['$acceptedAt', new Date(new Date().getFullYear(), new Date().getMonth(), 1)] }] }, 1, 0] } } } }
    ]),
    HelpfulFeedback.aggregate([{ $match: { referrerId: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) }, isHelpful: true } }, { $group: { _id: '$referrerId', count: { $sum: 1 } } }])
  ]);
  const result = new Map();
  for (const row of requests) {
    const days = Number.isFinite(row.avgResponseMs) ? Math.max(0, row.avgResponseMs / 86_400_000) : null;
    result.set(String(row._id), { requestsHandled: row.handled, referralsSubmitted: row.referred, acceptanceRate: row.handled ? Math.round((row.accepted / row.handled) * 100) : null, responseTimeDays: days === null ? null : Math.round(days * 10) / 10, interviews: row.interviews, offers: row.offers, rejections: row.rejected, acceptedThisMonth: row.acceptedThisMonth });
  }
  for (const row of feedback) result.set(String(row._id), { ...(result.get(String(row._id)) || emptyMetrics()), helpfulFeedback: row.count });
  for (const id of ids) if (!result.has(String(id))) result.set(String(id), emptyMetrics());
  return result;
}

export function emptyMetrics() { return { requestsHandled: 0, referralsSubmitted: 0, acceptanceRate: null, responseTimeDays: null, interviews: 0, offers: 0, rejections: 0, acceptedThisMonth: 0, helpfulFeedback: 0 }; }
export function responseLabel(days) { if (days === null || days === undefined) return 'New to Netwok'; if (days < 1) return 'Usually replies within a day'; const rounded = Math.max(1, Math.round(days)); return `Usually replies within ${rounded} days`; }
export function slotsFor(profile, metrics) {
  const cap = Math.min(20, Math.max(1, Number(profile?.monthlyCap) || 5));
  const accepted = metrics?.acceptedThisMonth || 0;
  const slotsLeft = Math.max(0, cap - accepted);
  const availability = profile?.availability || 'accepting';
  const state = slotsLeft === 0 ? 'cap-reached' : availability;
  const label = state === 'cap-reached' ? 'Cap reached' : state === 'paused' ? 'Temporarily paused' : state === 'offline' ? 'Currently offline' : `${slotsLeft} of ${cap} slots left`;
  return { cap, acceptedThisMonth: accepted, slotsLeft, availability: state, slotsLabel: label };
}
