import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  reporterId:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
  targetType:{type:String,enum:['user','request'],required:true},
  targetId:{type:mongoose.Schema.Types.ObjectId,required:true,index:true},
  reason:{type:String,enum:['fake profile','harassment','spam','misleading information','other'],required:true},
  details:{type:String,default:'',maxlength:1000},
  status:{type:String,enum:['open','reviewing','resolved','dismissed'],default:'open',index:true},
  reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  resolution:{type:String,default:''}
},{timestamps:true});
schema.index({reporterId:1,targetType:1,targetId:1,status:1});
export default mongoose.model('ModerationReport',schema);
