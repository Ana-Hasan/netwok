import mongoose from 'mongoose';

const monthlyCapacitySchema = new mongoose.Schema({
  referrerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  monthKey: { type: String, required: true },
  acceptedCount: { type: Number, default: 0, min: 0 },
  cap: { type: Number, default: 5, min: 1, max: 20 }
}, { timestamps: true });
monthlyCapacitySchema.index({ referrerId: 1, monthKey: 1 }, { unique: true });
export default mongoose.model('MonthlyCapacity', monthlyCapacitySchema);
