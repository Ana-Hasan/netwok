import { Router } from 'express';
import User from '../models/User.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { markProfileApproved } from '../services/notifications.js';
import Profile from '../models/Profile.js';
import ReferralRequest from '../models/ReferralRequest.js';
import RequestAudit from '../models/RequestAudit.js';
import ModerationReport from '../models/ModerationReport.js';
import UserBlock from '../models/UserBlock.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));
router.get('/referrers', asyncRoute(async (req, res) => {
  const users = await User.find({ role: 'referrer' }).sort({ createdAt: -1 }).select('name email companyEmail companyEmailVerifiedAt linkedinUrl emailVerifiedAt referrerApprovedAt referrerRejectedAt createdAt');
  res.json({ referrers: users.map((u) => ({ id: u.id, name: u.name, email: u.email, companyEmail: u.companyEmail, companyEmailVerified: !!u.companyEmailVerifiedAt, linkedinUrl: u.linkedinUrl, emailVerified: !!u.emailVerifiedAt, status: u.referrerApprovedAt ? 'approved' : u.referrerRejectedAt ? 'rejected' : 'pending', createdAt: u.createdAt })) });
}));
router.patch('/referrers/:id', asyncRoute(async (req, res) => {
  const action = req.body?.action;
  if (!['approve', 'reject'].includes(action)) throw new HttpError(400, 'Choose approve or reject.');
  const user = await User.findOne({ _id: req.params.id, role: 'referrer' });
  if (!user) throw new HttpError(404, 'Referrer account not found.');
  if (action === 'approve' && !user.emailVerifiedAt) throw new HttpError(400, 'The referrer must verify their email first.');
  if (action === 'approve' && !user.companyEmailVerifiedAt && !user.linkedinUrl) throw new HttpError(400, 'The referrer must verify a company email or provide a LinkedIn profile.');
  const newlyApproved = action === 'approve' && !user.referrerApprovedAt;
  if (action === 'approve') await Profile.updateOne({ userId: user.id }, { $setOnInsert: { userId: user.id, role: 'referrer', data: { availability: 'accepting', monthlyCap: 5 } } }, { upsert: true });
  user.referrerApprovedAt = action === 'approve' ? new Date() : null;
  user.referrerRejectedAt = action === 'reject' ? new Date() : null;
  await user.save();
  if (newlyApproved) await markProfileApproved(user.id);
  res.json({ status: action === 'approve' ? 'approved' : 'rejected' });
}));
router.get('/overview',asyncRoute(async(req,res)=>{const [users,students,referrers,approved,requests,openReports,pending]=await Promise.all([User.countDocuments({role:{$in:['student','referrer']}}),User.countDocuments({role:'student'}),User.countDocuments({role:'referrer'}),User.countDocuments({role:'referrer',referrerApprovedAt:{$ne:null}}),ReferralRequest.countDocuments(),ModerationReport.countDocuments({status:'open'}),User.countDocuments({role:'referrer',referrerApprovedAt:null,referrerRejectedAt:null})]);const [interviews,offers]=await Promise.all([ReferralRequest.countDocuments({status:{$in:['interview','offer']}}),ReferralRequest.countDocuments({status:'offer'})]);res.json({stats:{users,students,referrers,approved,requests,openReports,pending,interviews,offers}});}));
router.get('/users',asyncRoute(async(req,res)=>{const rows=await User.find({role:{$in:['student','referrer']}}).select('name email role referrerApprovedAt referrerRejectedAt createdAt').sort({createdAt:-1}).limit(200).lean();res.json({users:rows.map(u=>({id:String(u._id),name:u.name,email:u.email,role:u.role,status:u.role==='referrer'?(u.referrerApprovedAt?'approved':u.referrerRejectedAt?'rejected':'pending'):'active',createdAt:u.createdAt}))});}));
router.delete('/users/:id',asyncRoute(async(req,res)=>{const user=await User.findOne({_id:req.params.id,role:{$in:['student','referrer']}});if(!user)throw new HttpError(404,'User not found.');await Promise.all([Profile.deleteOne({userId:user.id}),ReferralRequest.deleteMany({$or:[{studentId:user.id},{referrerId:user.id}]}),UserBlock.deleteMany({$or:[{blockerId:user.id},{blockedId:user.id}]})]);await user.deleteOne();res.json({removed:true});}));
router.get('/reports',asyncRoute(async(req,res)=>{const reports=await ModerationReport.find().sort({createdAt:-1}).limit(200).populate('reporterId','name email').lean();const users=await User.find({_id:{$in:reports.filter(x=>x.targetType==='user').map(x=>x.targetId)}}).select('name email role').lean();const requests=await ReferralRequest.find({_id:{$in:reports.filter(x=>x.targetType==='request').map(x=>x.targetId)}}).select('jobTitle company').lean();const byId=new Map([...users,...requests].map(x=>[String(x._id),x]));res.json({reports:reports.map(x=>({id:String(x._id),targetType:x.targetType,targetId:String(x.targetId),target:byId.get(String(x.targetId))||null,reason:x.reason,details:x.details,status:x.status,createdAt:x.createdAt,reporter:x.reporterId?{name:x.reporterId.name,email:x.reporterId.email}:null}))});}));
router.patch('/reports/:id',asyncRoute(async(req,res)=>{const action=req.body?.action;if(!['reviewing','resolved','dismissed'].includes(action))throw new HttpError(400,'Choose a valid report action.');const report=await ModerationReport.findByIdAndUpdate(req.params.id,{$set:{status:action,reviewedBy:req.user.id,resolution:String(req.body?.resolution||'').slice(0,500)}},{new:true});if(!report)throw new HttpError(404,'Report not found.');res.json({status:report.status});}));
router.get('/audit',asyncRoute(async(req,res)=>{const rows=await RequestAudit.find().sort({createdAt:-1}).limit(250).populate('by','name role').populate('requestId','jobTitle company').lean();res.json({events:rows.map(x=>({id:String(x._id),from:x.from,to:x.to,actorRole:x.actorRole,actor:x.by?.name||'System',request:x.requestId?{id:String(x.requestId._id),jobTitle:x.requestId.jobTitle,company:x.requestId.company}:null,note:x.note,createdAt:x.createdAt}))});}));
export default router;
