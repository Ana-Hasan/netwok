import mongoose from 'mongoose';

const savedReferrerSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  referrerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }
}, { timestamps: true });
savedReferrerSchema.index({ studentId: 1, referrerId: 1 }, { unique: true });
export default mongoose.model('SavedReferrer', savedReferrerSchema);
