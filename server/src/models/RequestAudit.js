import mongoose from 'mongoose';

const requestAuditSchema = new mongoose.Schema({
  requestId: { type: mongoose.Schema.Types.ObjectId, ref: 'ReferralRequest', required: true, index: true },
  from: { type: String, default: '' },
  to: { type: String, required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  actorRole: { type: String, enum: ['student','referrer','system'], required: true },
  note: { type: String, default: '' }
}, { timestamps: true });
export default mongoose.model('RequestAudit', requestAuditSchema);
