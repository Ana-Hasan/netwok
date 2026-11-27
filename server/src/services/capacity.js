import ReferralRequest from '../models/ReferralRequest.js';
import MonthlyCapacity from '../models/MonthlyCapacity.js';
import { HttpError } from '../lib/errors.js';

export function monthKey(date = new Date()) { return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}`; }
export function monthStart(date = new Date()) { return new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1)); }

export async function getMonthlyCapacity(referrerId, cap = 5, date = new Date()) {
  const key = monthKey(date);
  let row = await MonthlyCapacity.findOne({ referrerId, monthKey: key });
  if (row) return row;
  const acceptedCount = await ReferralRequest.countDocuments({ referrerId, acceptedAt: { $gte: monthStart(date) } });
  try {
    row = await MonthlyCapacity.findOneAndUpdate({ referrerId, monthKey: key }, { $setOnInsert: { referrerId, monthKey: key, acceptedCount, cap } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
    row = await MonthlyCapacity.findOne({ referrerId, monthKey: key });
  }
  return row;
}

export async function setMonthlyCap(referrerId, cap) {
  const row = await getMonthlyCapacity(referrerId, cap);
  const updated = await MonthlyCapacity.findOneAndUpdate({ _id: row.id, $expr: { $lte: ['$acceptedCount', cap] } }, { $set: { cap } }, { new: true });
  if (!updated) throw new HttpError(400, `Monthly cap cannot be lower than ${row.acceptedCount} referrals already accepted this month.`);
  return updated;
}

export async function reserveMonthlySlot(referrerId, cap) {
  const row = await getMonthlyCapacity(referrerId, cap);
  return MonthlyCapacity.findOneAndUpdate({ _id: row.id, $expr: { $lt: ['$acceptedCount', '$cap'] } }, { $inc: { acceptedCount: 1 } }, { new: true });
}

export async function releaseMonthlySlot(referrerId, date = new Date()) {
  const key = monthKey(date);
  await MonthlyCapacity.updateOne({ referrerId, monthKey: key, acceptedCount: { $gt: 0 } }, { $inc: { acceptedCount: -1 } });
}
