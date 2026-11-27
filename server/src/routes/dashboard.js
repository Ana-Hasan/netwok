import {Router} from 'express';
import ReferralRequest from '../models/ReferralRequest.js';
import Profile from '../models/Profile.js';
import SavedReferrer from '../models/SavedReferrer.js';
import {requireAuth} from '../middleware/auth.js';
import {asyncRoute,HttpError} from '../lib/errors.js';
import {getReferrerMetrics,emptyMetrics,slotsFor} from '../services/referrerMetrics.js';
const router=Router();router.use(requireAuth);
router.get('/',asyncRoute(async(req,res)=>{
 const uid=req.user.id;
 if(req.user.role==='student'){
  const [requests,saved,profile,all]=await Promise.all([ReferralRequest.find({studentId:uid}).sort({updatedAt:-1}).limit(8).populate('referrerId','name').lean(),SavedReferrer.countDocuments({studentId:uid}),Profile.findOne({userId:uid}).lean(),ReferralRequest.find({studentId:uid}).select('status').lean()]);
  const answered=all.filter(x=>['declined','more-info','accepted','referred','interview','offer','rejected'].includes(x.status));const d=profile?.data||{};const fields=[d.headline,d.about,d.college,(d.education||[]).length,(d.projects||[]).length,Object.values(d.skills||{}).some(x=>x?.length),(d.experience||[]).length,d.targetRoles?.length,d.targetCompanies?.length];const strength=Math.round(fields.filter(Boolean).length/fields.length*100);
  const suggestions=[];if(!d.headline)suggestions.push('Add a headline to tell referrers what you’re targeting.');if(!(d.projects||[]).length)suggestions.push('Add a project to reach '+Math.min(100,Math.max(80,strength+10))+'%.');if(!(d.skills&&Object.values(d.skills).some(x=>x?.length)))suggestions.push('Add a few grouped skills.');if(!d.about)suggestions.push('Write a short About section.');
  res.json({role:'student',requests:requests.map(x=>({...x,id:String(x._id),referrer:x.referrerId?{id:String(x.referrerId._id),name:x.referrerId.name}:null})),savedCount:saved,stats:{sent:all.length,responseRate:all.length?Math.round(answered.length/all.length*100):0,interviews:all.filter(x=>['interview','offer'].includes(x.status)).length,offers:all.filter(x=>x.status==='offer').length},strength,suggestions});return;
 }
 if(req.user.role==='referrer'){
  const [requests,profile,all,studentsHelped]=await Promise.all([ReferralRequest.find({referrerId:uid}).sort({createdAt:-1}).limit(12).populate('studentId','name').lean(),Profile.findOne({userId:uid}).lean(),ReferralRequest.find({referrerId:uid}).select('status').lean(),ReferralRequest.distinct('studentId',{referrerId:uid,status:{$in:['accepted','referred','interview','offer','rejected']}})]);const metrics=(await getReferrerMetrics([uid])).get(uid)||emptyMetrics();const d=profile?.data||{};
  const capacity=slotsFor(d,metrics);res.json({role:'referrer',requests:requests.map(x=>({...x,id:String(x._id),student:x.studentId?{id:String(x.studentId._id),name:x.studentId.name}:null})),stats:{studentsHelped:studentsHelped.length,referralsSubmitted:metrics.referralsSubmitted||0,interviews:metrics.interviews||0,offers:metrics.offers||0,acceptanceRate:metrics.acceptanceRate||0},capacity:{slotsLeft:capacity.slotsLeft,cap:capacity.cap},availability:d.availability||'accepting'});return;
 }
 throw new HttpError(403,'Admin dashboard is available through platform reports.');
}));
export default router;
