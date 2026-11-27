import mongoose from 'mongoose';

const requestCounterSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  studentActiveCount: { type: Number, default: 0, min: 0 },
  referrerOpenCount: { type: Number, default: 0, min: 0 }
}, { timestamps: true });
export default mongoose.model('RequestCounter', requestCounterSchema);
