import mongoose from 'mongoose';

// The request engine writes these records; resume access relies on an actual application relationship.
const referralRequestSchema = new mongoose.Schema({
  studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  referrerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  jobTitle: { type: String, default: '' },
  company: { type: String, default: '' },
  jobReference: { type: String, required: true, maxlength: 300 },
  jobUrl: { type: String, default: '' },
  jobId: { type: String, default: '' },
  jobKey: { type: String, required: true, maxlength: 300, index: true },
  activeJobKey: { type: String, default: undefined },
  pitch: { type: String, required: true, maxlength: 300 },
  links: [{ label: { type: String, maxlength: 50 }, url: { type: String, maxlength: 500 } }],
  resumeFilename: { type: String, default: '' },
  resumeOriginalName: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'viewed', 'accepted', 'declined', 'more-info', 'referred', 'interview', 'offer', 'rejected', 'expired', 'withdrawn'], default: 'pending' },
  declineReason: { type: String, default: '' },
  moreInfoNote: { type: String, default: '' },
  respondedAt: { type: Date, default: null },
  acceptedAt: { type: Date, default: null },
  referredAt: { type: Date, default: null },
  viewedAt: { type: Date, default: null },
  reminderSentAt: { type: Date, default: null },
  statusTimeline: [{ from: { type: String, default: '' }, to: { type: String, required: true }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }, note: { type: String, default: '' }, at: { type: Date, default: Date.now } }],
  seedKey: { type: String, unique: true, sparse: true }
}, { timestamps: true });
referralRequestSchema.index({ studentId: 1, referrerId: 1 });
referralRequestSchema.index({ studentId: 1, referrerId: 1, jobKey: 1, createdAt: -1 });
referralRequestSchema.index({ studentId: 1, referrerId: 1, activeJobKey: 1 }, { unique: true, partialFilterExpression: { activeJobKey: { $type: 'string' } } });
export default mongoose.model('ReferralRequest', referralRequestSchema);
