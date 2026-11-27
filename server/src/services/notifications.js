import Notification from '../models/Notification.js';
import CapacityWaitlist from '../models/CapacityWaitlist.js';
import User from '../models/User.js';
import { config } from '../config.js';
import { mailer } from '../lib/mailer.js';

export async function notify(userId, type, title, message, requestId = null) {
  const user = await User.findById(userId).select('email role notificationPreferences');
  if (!user) return null;
  const preference = user.notificationPreferences?.get?.(type);
  if (preference === false) return null;
  const notification = await Notification.create({ userId, type, title, message, requestId });
  const destination = requestId ? `/requests/${requestId}` : type === 'slotsReopened' ? '/discover' : type === 'profileApproved' ? '/profile' : '/home';
  mailer.sendNotification({ to:user.email, title, message, url:`${config.clientUrl}${destination}` });
  return notification;
}

export async function reopenCapacity(referrerId, referrerName = 'A referrer') {
  const waiters = await CapacityWaitlist.find({ referrerId }).select('studentId');
  if (!waiters.length) return 0;
  for (const waiter of waiters) await notify(waiter.studentId, 'slotsReopened', 'Slots are open again', `${referrerName} has space for new referral requests.`);
  await CapacityWaitlist.deleteMany({ referrerId });
  return waiters.length;
}

export async function markProfileApproved(userId) {
  return notify(userId, 'profileApproved', 'Your profile is approved', 'Your referrer profile is now visible in the directory.');
}
