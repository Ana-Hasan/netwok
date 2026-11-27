import mongoose from 'mongoose';

const helpfulFeedbackSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  referrerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralRequest', required: true },
  isHelpful: { type: Boolean, enum: [true], default: true },
  seedKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });
helpfulFeedbackSchema.index({ studentId: 1, requestId: 1 }, { unique: true });
export default mongoose.model('HelpfulFeedback', helpfulFeedbackSchema);
