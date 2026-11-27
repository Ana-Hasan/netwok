import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: ['newRequest','statusChange','moreInfo','expiring','slotsReopened','profileApproved'], required: true },
  title: { type: String, required: true, maxlength: 120 },
  message: { type: String, required: true, maxlength: 500 },
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralRequest', default: null },
  readAt: { type: Date, default: null }
}, { timestamps: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
export default mongoose.model('Notification', notificationSchema);
