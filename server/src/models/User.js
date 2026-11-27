import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['student', 'referrer', 'admin'], required: true },
  emailVerifiedAt: { type: Date, default: null },
  companyEmail: { type: String, lowercase: true, trim: true, default: '' },
  companyEmailVerifiedAt: { type: Date, default: null },
  linkedinUrl: { type: String, trim: true, default: '' },
  referrerApprovedAt: { type: Date, default: null },
  referrerRejectedAt: { type: Date, default: null },
  theme: { type: String, enum: ['light', 'dark'], default: 'light' },
  notificationPreferences: { type: Map, of: Boolean, default: () => ({ newRequest: true, statusChange: true, moreInfo: true, expiring: true, slotsReopened: true, profileApproved: true }) },
  privacy: { profileVisibility: { type: String, enum: ['requested', 'verified'], default: 'requested' } }
}, { timestamps: true });

export default mongoose.model('User', userSchema);
