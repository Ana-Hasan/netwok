import mongoose from 'mongoose';

const profileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  role: { type: String, enum: ['student', 'referrer'], required: true },
  data: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
  resume: { filename: String, originalName: String, size: Number, uploadedAt: Date }
}, { timestamps: true, minimize: false });
export default mongoose.model('Profile', profileSchema);
