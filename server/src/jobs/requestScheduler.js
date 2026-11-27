import ReferralRequest from '../models/ReferralRequest.js';
import RequestAudit from '../models/RequestAudit.js';
import RequestCounter from '../models/RequestCounter.js';
import SystemState from '../models/SystemState.js';
import User from '../models/User.js';
import Profile from '../models/Profile.js';
import { getMonthlyCapacity, monthKey } from '../services/capacity.js';
import { notify, reopenCapacity } from '../services/notifications.js';

const ACTIVE=['pending','viewed','more-info','accepted','referred','interview'];
const OPEN=['pending','viewed','more-info'];
let running=false;

export async function runRequestMaintenance(){
  if(running)return;running=true;
  try{
    const now=new Date();const expiredBefore=new Date(now.getTime()-14*86_400_000);const remindAfter=new Date(now.getTime()-12*86_400_000);
    const due=await ReferralRequest.find({status:{$in:['pending','viewed']},createdAt:{$lte:expiredBefore}}).limit(200);
    for(const request of due){
      const changed=await ReferralRequest.findOneAndUpdate({_id:request.id,status:{$in:['pending','viewed']}},{$set:{status:'expired',updatedAt:now},$unset:{activeJobKey:''},$push:{statusTimeline:{from:request.status,to:'expired',by:null,note:'Auto-expired after 14 days without a response',at:now}}},{new:true});
      if(!changed)continue;
      await RequestAudit.create({requestId:request.id,from:request.status,to:'expired',actorRole:'system',note:'Auto-expired after 14 days without a response'});
      await Promise.all([RequestCounter.updateOne({userId:request.studentId,studentActiveCount:{$gt:0}},{$inc:{studentActiveCount:-1}}),RequestCounter.updateOne({userId:request.referrerId,referrerOpenCount:{$gt:0}},{$inc:{referrerOpenCount:-1}})]);
      await notify(request.studentId,'statusChange','Request expired','Your request expired after 14 days without a response.',request.id).catch(()=>{});
    }
    const reminders=await ReferralRequest.find({status:{$in:['pending','viewed']},createdAt:{$lte:remindAfter,$gt:expiredBefore},reminderSentAt:null}).limit(300);
    for(const request of reminders){
      const updated=await ReferralRequest.updateOne({_id:request.id,status:{$in:['pending','viewed']},reminderSentAt:null},{$set:{reminderSentAt:now}});
      if(updated.modifiedCount)await notify(request.referrerId,'expiring','A referral request is nearing expiry','A student is waiting for a response. This request expires in about two days.',request.id).catch(()=>{});
    }
    const key=monthKey(now);const state=await SystemState.findOne({key:'request-month-reset'});
    if(state?.value!==key){
      await SystemState.findOneAndUpdate({key:'request-month-reset'},{$set:{value:key},$setOnInsert:{key:'request-month-reset'}},{upsert:true,new:true});
      const referrers=await User.find({role:'referrer',referrerApprovedAt:{$ne:null},emailVerifiedAt:{$ne:null}}).select('_id name').lean();
      for(const referrer of referrers){
        const profile=await Profile.findOne({userId:referrer._id}).select('data');const availability=profile?.data?.availability||'accepting';
        if(availability==='accepting'){
          const capacity=await getMonthlyCapacity(referrer._id,Number(profile?.data?.monthlyCap)||5,now);
          if(capacity.acceptedCount<capacity.cap)await reopenCapacity(referrer._id,referrer.name);
        }
      }
    }
  }catch(error){console.error('[request-scheduler]',error);}finally{running=false;}
}

export async function reconcileRequestCounters(){
  const counters=await RequestCounter.find().select('userId');
  for(const counter of counters){
    const [studentActiveCount,referrerOpenCount]=await Promise.all([ReferralRequest.countDocuments({studentId:counter.userId,status:{$in:ACTIVE}}),ReferralRequest.countDocuments({referrerId:counter.userId,status:{$in:OPEN}})]);
    await RequestCounter.updateOne({_id:counter.id},{$set:{studentActiveCount,referrerOpenCount}});
  }
}
export function startRequestScheduler(){void runRequestMaintenance();const timer=setInterval(()=>void runRequestMaintenance(),60_000);timer.unref?.();}
