import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import ReferralRequest from '../models/ReferralRequest.js';
import RequestAudit from '../models/RequestAudit.js';
import RequestCounter from '../models/RequestCounter.js';
import CapacityWaitlist from '../models/CapacityWaitlist.js';
import Profile from '../models/Profile.js';
import User from '../models/User.js';
import { config } from '../config.js';
import { asyncRoute, HttpError } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { copyPrivatePdf, privateFilePath, removePrivateFile, storePdf } from '../lib/privateStorage.js';
import { getMonthlyCapacity, reserveMonthlySlot, releaseMonthlySlot } from '../services/capacity.js';
import { notify } from '../services/notifications.js';
import UserBlock from '../models/UserBlock.js';

const router = Router();
router.use(requireAuth);
const activeStatuses = ['pending','viewed','more-info','accepted','referred','interview'];
const openStatuses = ['pending','viewed','more-info'];
const declineReasons = ['Role mismatch','Cap reached','Resume needs improvement','Not enough relevant experience','Not referring for this company or team right now'];
const schemaText = (max) => z.string().trim().max(max);
const safeUrl = z.string().trim().url().max(500).refine((v)=>/^https?:\/\//i.test(v),'Links must use HTTP or HTTPS.');
const optionalUploadSchema = z.object({ filename:z.string().trim().min(5).max(180), contentType:z.literal('application/pdf'), data:z.string() }).optional();
const requestSchema = z.object({ referrerId:z.string().regex(/^[a-f\d]{24}$/i), jobTitle:schemaText(120).min(3), company:schemaText(100).min(2), jobUrl:safeUrl.optional().or(z.literal('')), jobId:schemaText(100).optional().or(z.literal('')), pitch:schemaText(300).min(30,'Pitch should be at least 30 characters.'), links:z.array(z.object({label:schemaText(50),url:safeUrl})).max(5).optional().default([]), resumeMode:z.enum(['default','upload']).default('default'), resumeUpload:optionalUploadSchema }).refine((v)=>Boolean(v.jobUrl||v.jobId),'Add a job link or job ID.').refine((v)=>v.resumeMode!=='upload'||Boolean(v.resumeUpload),'Choose a PDF resume to upload.');
const editSchema = z.object({ pitch:schemaText(300).min(30), links:z.array(z.object({label:schemaText(50),url:safeUrl})).max(5).optional().default([]), resumeMode:z.enum(['current','default','upload']).optional(), resumeUpload:optionalUploadSchema }).refine((v)=>v.resumeMode!=='upload'||Boolean(v.resumeUpload),'Choose a PDF resume to upload.');
const requestBody = (request) => ({ id:String(request._id), studentId:String(request.studentId), referrerId:String(request.referrerId), jobTitle:request.jobTitle, company:request.company, jobReference:request.jobReference, jobId:request.jobId||'', jobUrl:request.jobUrl||'', pitch:request.pitch, links:request.links||[], status:request.status, declineReason:request.declineReason||'', moreInfoNote:request.moreInfoNote||'', resumeOriginalName:request.resumeOriginalName||'', resumeAvailable:Boolean(request.resumeFilename), createdAt:request.createdAt, updatedAt:request.updatedAt, acceptedAt:request.acceptedAt, referredAt:request.referredAt, statusTimeline:(request.statusTimeline||[]).map((event)=>({from:event.from,to:event.to,by:event.by?String(event.by):null,note:event.note,at:event.at})) });
const normalizeJob = (jobId, jobUrl) => jobId ? `id:${jobId.trim().toLowerCase()}` : (()=>{const url=new URL(jobUrl); return `url:${url.hostname.toLowerCase()}${url.pathname.replace(/\/+$/,'').toLowerCase()}`;})();
function activeKey(status, jobKey) { return activeStatuses.includes(status) ? jobKey : undefined; }
function profileScore(data={}) { const checks=[data.headline,data.about,data.college,(data.education||[]).length,(data.projects||[]).length,Object.values(data.skills||{}).some((x)=>Array.isArray(x)&&x.length),(data.experience||[]).length]; return Math.round(checks.filter(Boolean).length/checks.length*100); }
async function counterFor(userId) {
  let row=await RequestCounter.findOne({userId}); if(row) return row;
  const [studentActiveCount,referrerOpenCount]=await Promise.all([
    ReferralRequest.countDocuments({studentId:userId,status:{$in:activeStatuses}}),
    ReferralRequest.countDocuments({referrerId:userId,status:{$in:openStatuses}})
  ]);
  try{return await RequestCounter.findOneAndUpdate({userId},{$setOnInsert:{userId,studentActiveCount,referrerOpenCount}},{upsert:true,new:true,setDefaultsOnInsert:true});}
  catch(error){if(error.code!==11000)throw error;return RequestCounter.findOne({userId});}
}
async function reserveCounter(userId,field,limit){
  await counterFor(userId);
  return RequestCounter.findOneAndUpdate({userId,[field]:{$lt:limit}},{$inc:{[field]:1}},{new:true});
}
async function releaseCounter(userId,field){await RequestCounter.updateOne({userId,[field]:{$gt:0}},{$inc:{[field]:-1}});}
async function auditAndNotify(request,from,to,actor,actorRole,note,title,message,type='statusChange'){
  const target=actorRole==='student'?request.referrerId:request.studentId;
  await notify(target,type,title,message,request.id).catch((error)=>console.error('[notifications]',error));
}
async function transition(request,allowed,next,actor,actorRole,{note='',set={},unsetActive=false}={}){
  if(!allowed.includes(request.status))throw new HttpError(409,`This request can’t move from ${request.status}.`);
  const at=new Date(); const update={$set:{status:next,updatedAt:at,...set},$push:{statusTimeline:{from:request.status,to:next,by:actor?.id||null,note,at}}};
  if(unsetActive)update.$unset={activeJobKey:''};
  const changed=await ReferralRequest.findOneAndUpdate({_id:request.id,status:request.status},update,{new:true});
  if(!changed)throw new HttpError(409,'This request changed while you were reviewing it. Refresh and try again.');
  await RequestAudit.create({requestId:request.id,from:request.status,to:next,by:actor?.id||null,actorRole,note}).catch((error)=>console.error('[request-audit]',error));
  return changed;
}
async function assertParticipant(request,user){if(!request||(!request.studentId.equals(user.id)&&!request.referrerId.equals(user.id)))throw new HttpError(404,'Request not found.');}
function assertApprovedReferrer(user){if(user.role==='referrer'&&!user.referrerApprovedAt)throw new HttpError(403,'Referrer approval is required to review requests.');}
async function enrich(request,{full=false}={}){
  const [student,referrer,studentProfile,referrerProfile]=await Promise.all([
    User.findById(request.studentId).select('name email role'),User.findById(request.referrerId).select('name role referrerApprovedAt'),
    Profile.findOne({userId:request.studentId}),Profile.findOne({userId:request.referrerId})
  ]);
  const base=requestBody(request);
  return {...base,student:student?{id:student.id,name:student.name,photoUrl:studentProfile?.data?.photoUrl||'',profile:full?(studentProfile?.data||{}):{headline:studentProfile?.data?.headline,college:studentProfile?.data?.college,branch:studentProfile?.data?.branch,graduationYear:studentProfile?.data?.graduationYear,photoUrl:studentProfile?.data?.photoUrl||'',projects:(studentProfile?.data?.projects||[]).slice(0,2),skills:studentProfile?.data?.skills||{}}}:null,referrer:referrer?{id:referrer.id,name:referrer.name}:null,studentProfileStrength:profileScore(studentProfile?.data||{}),resumeAvailable:Boolean(request.resumeFilename||studentProfile?.resume?.filename)};
}

router.get('/eligibility/:referrerId',requireRole('student'),asyncRoute(async(req,res)=>{
  if(!req.user.emailVerifiedAt)throw new HttpError(403,'Verify your college email before requesting a referral.');
  const referrer=await User.findOne({_id:req.params.referrerId,role:'referrer',emailVerifiedAt:{$ne:null},referrerApprovedAt:{$ne:null}});
  if(!referrer)throw new HttpError(404,'Approved referrer not found.');
  const profile=await Profile.findOne({userId:referrer.id});const cap=Number(profile?.data?.monthlyCap)||5;const capacity=await getMonthlyCapacity(referrer.id,cap);
  const waitlisted=await CapacityWaitlist.exists({studentId:req.user.id,referrerId:referrer.id});
  res.json({referrer:{id:referrer.id,name:referrer.name,company:profile?.data?.company||'',role:profile?.data?.currentRole||'',photoUrl:profile?.data?.photoUrl||''},availability:profile?.data?.availability||'accepting',cap:capacity.cap,acceptedThisMonth:capacity.acceptedCount,slotsLeft:Math.max(0,capacity.cap-capacity.acceptedCount),canRequest:(profile?.data?.availability||'accepting')==='accepting'&&capacity.acceptedCount<capacity.cap,waitlisted:Boolean(waitlisted),hasDefaultResume:Boolean((await Profile.findOne({userId:req.user.id}))?.resume?.filename)});
}));
router.post('/waitlist/:referrerId',requireRole('student'),asyncRoute(async(req,res)=>{
  if(!req.user.emailVerifiedAt)throw new HttpError(403,'Verify your college email before joining a waitlist.');
  const referrer=await User.findOne({_id:req.params.referrerId,role:'referrer',referrerApprovedAt:{$ne:null}});if(!referrer)throw new HttpError(404,'Approved referrer not found.');
  const profile=await Profile.findOne({userId:referrer.id});const capacity=await getMonthlyCapacity(referrer.id,Number(profile?.data?.monthlyCap)||5);
  if((profile?.data?.availability||'accepting')==='accepting'&&capacity.acceptedCount<capacity.cap)throw new HttpError(409,'This referrer has open slots right now.');
  await CapacityWaitlist.updateOne({studentId:req.user.id,referrerId:referrer.id},{$setOnInsert:{studentId:req.user.id,referrerId:referrer.id}},{upsert:true});res.status(201).json({waitlisted:true});
}));
router.delete('/waitlist/:referrerId',requireRole('student'),asyncRoute(async(req,res)=>{if(!req.user.emailVerifiedAt)throw new HttpError(403,'Verify your college email first.');await CapacityWaitlist.deleteOne({studentId:req.user.id,referrerId:req.params.referrerId});res.json({waitlisted:false});}));

router.post('/',requireRole('student'),asyncRoute(async(req,res)=>{
  if(!req.user.emailVerifiedAt)throw new HttpError(403,'Verify your college email before requesting a referral.');
  const parsed=requestSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,parsed.error.issues[0].message);const input=parsed.data;
  const referrer=await User.findOne({_id:input.referrerId,role:'referrer',emailVerifiedAt:{$ne:null},referrerApprovedAt:{$ne:null}});if(!referrer)throw new HttpError(404,'Approved referrer not found.');
  if(await UserBlock.exists({$or:[{blockerId:req.user.id,blockedId:referrer.id},{blockerId:referrer.id,blockedId:req.user.id}]}))throw new HttpError(403,'A block between these accounts prevents new requests.');
  const referrerProfile=await Profile.findOne({userId:referrer.id});const cap=Number(referrerProfile?.data?.monthlyCap)||5;const capacity=await getMonthlyCapacity(referrer.id,cap);
  if((referrerProfile?.data?.availability||'accepting')!=='accepting'||capacity.acceptedCount>=capacity.cap)throw new HttpError(409,'This referrer has reached their current capacity. You can ask to be notified when slots reopen.');
  const jobKey=normalizeJob(input.jobId,input.jobUrl);const previous=await ReferralRequest.findOne({studentId:req.user.id,referrerId:referrer.id,jobKey}).sort({createdAt:-1});
  if(previous&&activeStatuses.includes(previous.status))throw new HttpError(409,'You already have an active request for this job and referrer.');
  if(previous&&previous.status==='declined'&&Date.now()-previous.updatedAt.getTime()<14*86_400_000){const availableAt=new Date(previous.updatedAt.getTime()+14*86_400_000);throw new HttpError(429,`You can re-request this referrer for the same job after ${availableAt.toLocaleDateString()}.`);}
  if(previous&&previous.status!=='declined')throw new HttpError(409,'You have already requested this job from this referrer.');
  const studentProfile=await Profile.findOne({userId:req.user.id});let resume={filename:'',originalName:''};
  if(input.resumeMode==='upload'){const stored=await storePdf({...input.resumeUpload,ownerId:req.user.id});resume=stored;}
  else if(studentProfile?.resume?.filename){resume={filename:await copyPrivatePdf(studentProfile.resume.filename,req.user.id),originalName:studentProfile.resume.originalName};}
  else throw new HttpError(400,'Upload a PDF resume or add a default resume to your profile.');
  const studentCounter=await reserveCounter(req.user.id,'studentActiveCount',5);if(!studentCounter){await removePrivateFile(resume.filename);throw new HttpError(429,'You already have five active requests. Wait for one to close before sending another.');}
  const refCounter=await reserveCounter(referrer.id,'referrerOpenCount',15);if(!refCounter){await releaseCounter(req.user.id,'studentActiveCount');await removePrivateFile(resume.filename);throw new HttpError(429,'This referrer’s inbox is full right now.');}
  const jobReference=input.jobId||input.jobUrl;const now=new Date();
  let request;
  try{
    request=await ReferralRequest.create({studentId:req.user.id,referrerId:referrer.id,company:input.company,jobTitle:input.jobTitle,jobReference,jobUrl:input.jobUrl||'',jobId:input.jobId||'',jobKey,activeJobKey:jobKey,pitch:input.pitch,links:input.links,resumeFilename:resume.filename,resumeOriginalName:resume.originalName,status:'pending',statusTimeline:[{from:'',to:'pending',by:req.user.id,note:'Request submitted',at:now}]});
  }catch(error){await releaseCounter(req.user.id,'studentActiveCount');await releaseCounter(referrer.id,'referrerOpenCount');await removePrivateFile(resume.filename);if(error.code===11000)throw new HttpError(409,'You already have an active request for this job and referrer.');throw error;}
  await RequestAudit.create({requestId:request.id,from:'',to:'pending',by:req.user.id,actorRole:'student',note:'Request submitted'}).catch((error)=>console.error('[request-audit]',error));
  await notify(referrer.id,'newRequest','A student requested a referral',`${req.user.name} asked for a referral at ${input.company}.`,request.id).catch((error)=>console.error('[notifications]',error));
  res.status(201).json({request:await enrich(request)});
}));

router.get('/mine',requireRole('student'),asyncRoute(async(req,res)=>{
  const requests=await ReferralRequest.find({studentId:req.user.id}).sort({createdAt:-1}).limit(100);
  const output=await Promise.all(requests.map((request)=>enrich(request)));
  res.json({requests:output});
}));

router.get('/inbox',requireRole('referrer'),asyncRoute(async(req,res)=>{
  if(!req.user.referrerApprovedAt)throw new HttpError(403,'Referrer approval is required to open the request inbox.');
  const query=z.object({status:z.enum(['open','pending','viewed','more-info','accepted','declined','referred','all']).optional(),q:z.string().trim().max(100).optional(),sort:z.enum(['newest','role-match','profile-strength']).optional()}).safeParse(req.query);if(!query.success)throw new HttpError(400,'Inbox filters are invalid.');
  const {status='open',q='',sort='newest'}=query.data;const statuses=status==='open'?openStatuses:status==='all'?null:[status];const filter={referrerId:req.user.id,...(statuses?{status:{$in:statuses}}:{})};
  const requests=await ReferralRequest.find(filter).sort({createdAt:-1}).limit(100);const ids=[...new Set(requests.map((r)=>String(r.studentId)))];
  const [students,profiles]=await Promise.all([User.find({_id:{$in:ids}}).select('name').lean(),Profile.find({userId:{$in:ids},role:'student'}).lean()]);const studentMap=new Map(students.map((u)=>[String(u._id),u]));const profileMap=new Map(profiles.map((p)=>[String(p.userId),p.data||{}]));
  let rows=requests.map((request)=>{const d=profileMap.get(String(request.studentId))||{};const targetRoles=d.targetRoles||[];const referrerProfile=Profile.findOne;const roleMatch=(req.user.role==='referrer'?0:0)+targetRoles.some((role)=>request.jobTitle.toLowerCase().includes(String(role).toLowerCase())||String(role).toLowerCase().includes(request.jobTitle.toLowerCase()))?1:0;return {request,student:studentMap.get(String(request.studentId)),profile:d,strength:profileScore(d),roleMatch};});
  if(q)rows=rows.filter(({request,student})=>`${student?.name||''} ${request.company} ${request.jobTitle}`.toLowerCase().includes(q.toLowerCase()));
  if(sort==='profile-strength')rows.sort((a,b)=>b.strength-a.strength);else if(sort==='role-match')rows.sort((a,b)=>b.roleMatch-a.roleMatch||b.request.createdAt-a.request.createdAt);else rows.sort((a,b)=>b.request.createdAt-a.request.createdAt);
  res.json({requests:rows.map(({request,student,profile,strength})=>({...requestBody(request),student:{id:String(request.studentId),name:student?.name||'Student',profile:{headline:profile.headline||'',college:profile.college||'',branch:profile.branch||'',graduationYear:profile.graduationYear,projects:(profile.projects||[]).slice(0,2),skills:profile.skills||{}}},studentProfileStrength:strength,resumeAvailable:Boolean(request.resumeFilename||profile.resume)}))});
}));

router.get('/:id',asyncRoute(async(req,res)=>{
  const request=await ReferralRequest.findById(req.params.id);await assertParticipant(request,req.user);
  assertApprovedReferrer(req.user);
  if(req.user.role==='referrer'&&request.referrerId.equals(req.user.id)&&request.status==='pending'){
    const changed=await transition(request,['pending'],'viewed',req.user,'referrer',{set:{viewedAt:new Date()}});await notify(request.studentId,'statusChange','Your request was viewed','The referrer has opened your request.',request.id).catch(()=>{});return res.json({request:await enrich(changed,{full:true})});
  }
  res.json({request:await enrich(request,{full:req.user.role==='referrer'})});
}));

router.post('/:id/accept',requireRole('referrer'),asyncRoute(async(req,res)=>{
  const request=await ReferralRequest.findOne({_id:req.params.id,referrerId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  if(!req.user.referrerApprovedAt)throw new HttpError(403,'Referrer approval is required.');
  if(!openStatuses.includes(request.status))throw new HttpError(409,`This request can’t be accepted from ${request.status}.`);
  const profile=await Profile.findOne({userId:req.user.id});if((profile?.data?.availability||'accepting')!=='accepting')throw new HttpError(409,'Your availability is paused.');
  const cap=Number(profile?.data?.monthlyCap)||5;const slot=await reserveMonthlySlot(req.user.id,cap);if(!slot)throw new HttpError(409,'Your monthly referral cap is full.');
  let changed;try{changed=await transition(request,openStatuses,'accepted',req.user,'referrer',{set:{acceptedAt:new Date(),respondedAt:request.respondedAt||new Date()},note:'Accepted'});}catch(error){await releaseMonthlySlot(req.user.id);throw error;}
  await releaseCounter(req.user.id,'referrerOpenCount');await auditAndNotify(changed,request.status,'accepted',req.user,'referrer','Accepted','Your referral request was accepted.');
  res.json({request:requestBody(changed),slotsLeft:Math.max(0,slot.cap-slot.acceptedCount)});
}));
router.post('/:id/decline',requireRole('referrer'),asyncRoute(async(req,res)=>{
  assertApprovedReferrer(req.user);
  const parsed=z.object({reason:z.enum(declineReasons)}).safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Choose a decline reason.');
  const request=await ReferralRequest.findOne({_id:req.params.id,referrerId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  const changed=await transition(request,openStatuses,'declined',req.user,'referrer',{note:parsed.data.reason,set:{declineReason:parsed.data.reason,respondedAt:request.respondedAt||new Date()},unsetActive:true});
  await Promise.all([releaseCounter(request.studentId,'studentActiveCount'),releaseCounter(req.user.id,'referrerOpenCount')]);await auditAndNotify(changed,request.status,'declined',req.user,'referrer',parsed.data.reason,`Your request was declined: ${parsed.data.reason}.`);
  res.json({request:requestBody(changed)});
}));
router.post('/:id/more-info',requireRole('referrer'),asyncRoute(async(req,res)=>{
  assertApprovedReferrer(req.user);
  const parsed=z.object({note:schemaText(250).min(3)}).safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Add a short note about what you need.');
  const request=await ReferralRequest.findOne({_id:req.params.id,referrerId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  const changed=await transition(request,['pending','viewed','more-info'],'more-info',req.user,'referrer',{note:parsed.data.note,set:{moreInfoNote:parsed.data.note,respondedAt:request.respondedAt||new Date()}});
  await auditAndNotify(changed,request.status,'more-info',req.user,'referrer',parsed.data.note,'The referrer needs a little more information.','moreInfo');res.json({request:requestBody(changed)});
}));
router.post('/:id/referred',requireRole('referrer'),asyncRoute(async(req,res)=>{
  assertApprovedReferrer(req.user);
  const request=await ReferralRequest.findOne({_id:req.params.id,referrerId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  const changed=await transition(request,['accepted'],'referred',req.user,'referrer',{note:'Referral submitted'});await auditAndNotify(changed,'accepted','referred',req.user,'referrer','Referral submitted','The referrer marked your application as referred.');res.json({request:requestBody(changed)});
}));

router.patch('/:id/resubmit',requireRole('student'),asyncRoute(async(req,res)=>{
  const parsed=editSchema.safeParse(req.body);if(!parsed.success)throw new HttpError(400,parsed.error.issues[0].message);
  const request=await ReferralRequest.findOne({_id:req.params.id,studentId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  if(request.status!=='more-info')throw new HttpError(409,'Only requests needing more information can be edited and resubmitted.');
  const previousResumeFilename=request.resumeFilename;let resumeFilename=request.resumeFilename;let resumeOriginalName=request.resumeOriginalName;
  if(parsed.data.resumeMode==='upload'&&parsed.data.resumeUpload){const stored=await storePdf({...parsed.data.resumeUpload,ownerId:req.user.id});resumeFilename=stored.filename;resumeOriginalName=stored.originalName;}
  if(parsed.data.resumeMode==='default'){const profile=await Profile.findOne({userId:req.user.id});if(!profile?.resume?.filename)throw new HttpError(400,'Upload a default resume or attach a new PDF.');const copied=await copyPrivatePdf(profile.resume.filename,req.user.id);resumeFilename=copied;resumeOriginalName=profile.resume.originalName;}
  const changed=await transition(request,['more-info'],'pending',req.user,'student',{note:'Student updated and resubmitted',set:{pitch:parsed.data.pitch,links:parsed.data.links,resumeFilename,resumeOriginalName,moreInfoNote:''}});
  if(previousResumeFilename&&previousResumeFilename!==resumeFilename)await removePrivateFile(previousResumeFilename);
  await auditAndNotify(changed,'more-info','pending',req.user,'student','Updated and resubmitted','The student updated their request.');res.json({request:requestBody(changed)});
}));
router.post('/:id/withdraw',requireRole('student'),asyncRoute(async(req,res)=>{
  const request=await ReferralRequest.findOne({_id:req.params.id,studentId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  const changed=await transition(request,openStatuses,'withdrawn',req.user,'student',{note:'Withdrawn by student',unsetActive:true});
  await Promise.all([releaseCounter(req.user.id,'studentActiveCount'),releaseCounter(request.referrerId,'referrerOpenCount')]);await auditAndNotify(changed,request.status,'withdrawn',req.user,'student','Withdrawn by student','The student withdrew their request.');res.json({request:requestBody(changed)});
}));
router.patch('/:id/outcome',requireRole('student'),asyncRoute(async(req,res)=>{
  const parsed=z.object({outcome:z.enum(['interview','offer','rejected'])}).safeParse(req.body);if(!parsed.success)throw new HttpError(400,'Choose interview, offer, or rejected.');
  const request=await ReferralRequest.findOne({_id:req.params.id,studentId:req.user.id});if(!request)throw new HttpError(404,'Request not found.');
  const allowed=request.status==='referred'?['interview']:request.status==='interview'?['offer','rejected']:[];if(!allowed.includes(parsed.data.outcome))throw new HttpError(409,'Outcome updates must follow the referral timeline.');
  const changed=await transition(request,[request.status],parsed.data.outcome,req.user,'student',{note:`Student updated outcome: ${parsed.data.outcome}`,unsetActive:['offer','rejected'].includes(parsed.data.outcome)});
  if(['offer','rejected'].includes(parsed.data.outcome))await releaseCounter(req.user.id,'studentActiveCount');
  await auditAndNotify(changed,request.status,parsed.data.outcome,req.user,'student',`Outcome: ${parsed.data.outcome}`,`The student updated the outcome to ${parsed.data.outcome}.`);res.json({request:requestBody(changed)});
}));

router.post('/:id/resume-link',requireRole('referrer'),asyncRoute(async(req,res)=>{
  const request=await ReferralRequest.findOne({_id:req.params.id,referrerId:req.user.id});if(!request||!request.resumeFilename)throw new HttpError(404,'Resume not available for this request.');
  if(!req.user.referrerApprovedAt)throw new HttpError(403,'Approved referrer access is required.');
  const exp=Math.floor(Date.now()/1000)+300;const payload=`${request.id}.${req.user.id}.${exp}`;const sig=crypto.createHmac('sha256',config.jwtSecret).update(payload).digest('hex');
  res.json({url:`/api/requests/${request.id}/resume?referrer=${req.user.id}&exp=${exp}&sig=${sig}`,expiresInSeconds:300});
}));
router.get('/:id/resume',asyncRoute(async(req,res)=>{
  const request=await ReferralRequest.findById(req.params.id);if(!request||!request.resumeFilename)throw new HttpError(404,'Resume not found.');
  const exp=Number(req.query.exp);const referrerId=String(req.query.referrer||'');const referrer=await User.findOne({_id:referrerId,role:'referrer',referrerApprovedAt:{$ne:null}});
  if(!referrer||!Number.isInteger(exp)||exp<Date.now()/1000||!request.referrerId.equals(referrer.id))throw new HttpError(403,'This resume link is invalid or expired.');
  const expected=crypto.createHmac('sha256',config.jwtSecret).update(`${request.id}.${referrer.id}.${exp}`).digest();let supplied;try{supplied=Buffer.from(String(req.query.sig),'hex');}catch{supplied=Buffer.alloc(0);}
  if(expected.length!==supplied.length||!crypto.timingSafeEqual(expected,supplied))throw new HttpError(403,'This resume link is invalid or expired.');
  res.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${request.resumeOriginalName.replace(/["\\]/g,'')}"`,'Cache-Control':'private, no-store, max-age=0'});res.sendFile(privateFilePath(request.resumeFilename));
}));

export default router;
