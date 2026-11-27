import mongoose from 'mongoose';

const capacityWaitlistSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  referrerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  notifiedAt: { type: Date, default: null }
}, { timestamps: true });
capacityWaitlistSchema.index({ studentId: 1, referrerId: 1 }, { unique: true });
export default mongoose.model('CapacityWaitlist', capacityWaitlistSchema);
