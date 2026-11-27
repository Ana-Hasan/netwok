import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from '../config.js';
import User from '../models/User.js';
import Profile from '../models/Profile.js';
import ReferralRequest from '../models/ReferralRequest.js';
import HelpfulFeedback from '../models/HelpfulFeedback.js';

const referrerSeeds = [
  ['Aarav Bhatia','Microsoft','Software Engineer','Bengaluru','SDE','2022'],['Meera Iyer','Google','Product Manager','Bengaluru','Product','2021'],['Kabir Malhotra','Adobe','Senior Software Engineer','Noida','Frontend','2020'],['Sana Qureshi','Atlassian','Engineering Manager','Remote','Backend','2019'],['Ishaan Kapoor','Amazon','Data Engineer','Hyderabad','Data','2022'],
  ['Tara Nair','Uber','Product Designer','Bengaluru','Design','2021'],['Arjun Sethi','Flipkart','Software Development Engineer','Bengaluru','SDE','2020'],['Nisha Menon','JPMorgan Chase','Technology Associate','Mumbai','Fintech','2022'],['Vivaan Shah','Goldman Sachs','Analyst, Engineering','Bengaluru','Fintech','2021'],['Riya Desai','McKinsey & Company','Associate','Mumbai','Consulting','2020'],
  ['Aditya Rao','NVIDIA','Systems Software Engineer','Pune','Systems','2019'],['Maya Chawla','Salesforce','UX Researcher','Hyderabad','Product','2021'],['Rehan Siddiqui','Cisco','Network Security Engineer','Bengaluru','Security','2020'],['Anika Bose','Oracle','Cloud Solutions Engineer','Hyderabad','Cloud','2022'],['Dhruv Jain','Razorpay','Backend Engineer','Bengaluru','Fintech','2021'],
  ['Simran Gill','PhonePe','Senior Product Analyst','Bengaluru','Analytics','2020'],['Kunal Verma','Deloitte','Technology Consultant','Gurugram','Consulting','2022'],['Ira Mukherjee','Accenture','Data Science Consultant','Pune','Data','2021'],['Neil Fernandes','Qualcomm','Embedded Engineer','Hyderabad','Hardware','2019'],['Pooja Reddy','Intuit','Software Engineer','Bengaluru','SDE','2020'],
  ['Manav Arora','Zoho','Product Engineer','Chennai','Full-stack','2022'],['Zoya Khan','Swiggy','Product Manager','Bengaluru','Product','2020'],['Raghav Suri','Meesho','Machine Learning Engineer','Bengaluru','ML','2021'],['Leena Thomas','Bloomberg','Software Engineer','Pune','SDE','2019'],['Parth Kulkarni','EY','Cybersecurity Consultant','Mumbai','Security','2022']
];
const studentSeeds = [
  ['Aditi Sharma','CSE','2027',['SDE Intern','Backend Engineer'],['Microsoft','Atlassian']],['Yash Agarwal','CSE','2026',['Product Analyst','Data Analyst'],['Google','JPMorgan Chase']],['Kavya Singh','ECE','2027',['Embedded Intern','Systems Engineer'],['Qualcomm','NVIDIA']],['Dev Patel','CSE','2026',['Full-stack Intern','SDE'],['Razorpay','Flipkart']],['Ishita Rao','EIE','2027',['Product Design Intern','UX Designer'],['Adobe','Salesforce']],
  ['Ritvik Gupta','CSE','2028',['Machine Learning Intern','Data Scientist'],['NVIDIA','Meesho']],['Sanya Kapoor','CSE','2026',['Consulting Analyst','Business Analyst'],['McKinsey & Company','Deloitte']],['Harsh Vohra','CSE','2027',['Cloud Intern','Platform Engineer'],['Oracle','Amazon']],['Mitali Bose','CSE','2026',['Security Analyst','Security Engineer'],['Cisco','EY']],['Amanpreet Kaur','CSE','2027',['Product Intern','Product Manager'],['Swiggy','Google']],
  ['Neha Menon','CSE','2028',['Data Intern','Data Analyst'],['Intuit','JPMorgan Chase']],['Siddharth Jain','ECE','2026',['SDE','Software Engineer'],['Bloomberg','Adobe']],['Farah Khan','CSE','2027',['Fintech Intern','Backend Engineer'],['PhonePe','Goldman Sachs']],['Krish Bhat','CSE','2026',['Software Intern','Full-stack Engineer'],['Zoho','Microsoft']],['Tanya Suri','CSE','2028',['Analytics Intern','Data Analyst'],['Accenture','Flipkart']]
];
const domainsByGroup = {SDE:['Backend Systems','Distributed Systems'],Product:['Product Strategy','Fintech'],Frontend:['Frontend','Design Systems'],Backend:['Backend','APIs'],Data:['Data Engineering','Analytics'],Design:['Product Design','UX'],Fintech:['Financial Technology','Payments'],Consulting:['Consulting','Strategy'],Systems:['Systems','Cloud'],Security:['Security','Application Security'],Cloud:['Cloud','DevOps'],Analytics:['Analytics','Product'],Hardware:['Embedded Systems','Hardware'], 'Full-stack':['Full-stack','Web Apps'],ML:['Machine Learning','Applied AI']};
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'');
const clean = (value) => value.trim();

await mongoose.connect(config.mongoUri);
const passwordHash = await bcrypt.hash(process.env.DEMO_PASSWORD || 'NetwokDemo2026!', 10);
const referrers=[]; const students=[];
for(let i=0;i<referrerSeeds.length;i++){
  const [name,company,currentRole,location,group,batch]=referrerSeeds[i]; const email=`${slug(name)}@demo.netwok.app`; const companyEmail=`${slug(name)}@${company.toLowerCase().replace(/[^a-z0-9]/g,'')}.demo`;
  const user=await User.findOneAndUpdate({email},{$set:{name,email,passwordHash,role:'referrer',emailVerifiedAt:new Date(),companyEmail,companyEmailVerifiedAt:new Date(),linkedinUrl:`https://www.linkedin.com/in/${slug(name)}`,referrerApprovedAt:new Date(),referrerRejectedAt:null}},{upsert:true,new:true,setDefaultsOnInsert:true});
  const groupDomains=domainsByGroup[group]||[group,'Mentorship']; const availability=i%13===0?'offline':i%9===0?'paused':'accepting'; const monthlyCap=[3,5,5,8,10][i%5];
  const data={headline:`${currentRole} @ ${company} | TIET ' ${batch}`,company,currentRole,location,availability,monthlyCap,about:`I enjoy helping early-career folks make thoughtful moves into ${group.toLowerCase()}. Happy to share what I’ve learned about the work, interview preparation, and finding a team that fits.`,workHistory:[{company,role:currentRole,dates:`${batch}–Present`,description:`Building products and helping teams solve practical problems in ${group.toLowerCase()}.`}],education:[{school:'Thapar Institute of Engineering & Technology',degree:'B.E.',branch:'Computer Engineering',dates:`${Number(batch)-4}–${batch}`,details:'Student mentor and active member of the alumni community.'}],skills:[group,'Communication','Interview preparation'],domains:groupDomains,certifications:i%3===0?[{name:'Professional Foundations',issuer:company,date:'2024',url:''}]:[],achievements:[{title:'Alumni mentor',detail:'Supports students with career direction and interview practice.',date:'2025'}],referralRoles:[`${group} Intern`,`Entry-level ${group} roles`,currentRole],whatILookFor:'A tailored note, a clear role or job ID, and a resume that shows relevant work.',whatIWontDo:'I cannot make a referral without a specific role or speak for a candidate I have not reviewed.'};
  await Profile.updateOne({userId:user.id},{$set:{userId:user.id,role:'referrer',data}},{upsert:true}); referrers.push({user,company,group,monthlyCap});
}
for(let i=0;i<studentSeeds.length;i++){
  const [name,branch,year,targetRoles,targetCompanies]=studentSeeds[i]; const email=`${slug(name)}@students.demo.netwok.app`;
  const user=await User.findOneAndUpdate({email},{$set:{name,email,passwordHash,role:'student',emailVerifiedAt:new Date(),privacy:{profileVisibility:i%3===0?'verified':'requested'}}},{upsert:true,new:true,setDefaultsOnInsert:true});
  const data={headline:`${branch} student | Building useful things | Class of ${year}`,college:'Thapar Institute of Engineering & Technology',branch,graduationYear:Number(year),location:'Patiala, India',openTo:['Internships','Full-time'],targetRoles,targetCompanies,about:`${name.split(' ')[0]} is a ${branch} student interested in turning classroom fundamentals into practical, well-crafted work. Currently learning through projects and looking to grow with a supportive team.`,education:[{school:'Thapar Institute of Engineering & Technology',degree:'B.E.',branch,dates:`${Number(year)-4}–${year}`,details:'Relevant coursework: data structures, databases, software engineering.'}],experience:[],projects:[{title:'Campus Connect',description:'A small project to help students find peers, resources, and opportunities across campus.',tech:['React','Node.js'],url:''}],skills:{languages:['JavaScript','Python'],frameworks:['React','Express'],tools:['Git','MongoDB'],pinned:['JavaScript','React','Problem solving']},certifications:[],achievements:[],links:[{label:'LinkedIn',url:`https://www.linkedin.com/in/${slug(name)}`},{label:'GitHub',url:`https://github.com/${slug(name)}`}]};
  await Profile.updateOne({userId:user.id},{$set:{userId:user.id,role:'student',data}},{upsert:true}); students.push({user,targetCompanies,targetRoles});
}

const statuses=['pending','viewed','accepted','declined','more-info','referred','interview','offer','rejected','expired'];
const requestDocs=[];
for(let i=0;i<90;i++){
  const student=students[i%students.length]; const referrer=referrers[(i*7+Math.floor(i/5))%referrers.length]; const status=statuses[(i*3+Math.floor(i/9))%statuses.length];
  const ageDays=4+((i*11)%100); const createdAt=new Date(Date.now()-ageDays*86_400_000); const respondedAt=['pending','expired','withdrawn'].includes(status)?null:new Date(createdAt.getTime()+(3+(i%65))*3_600_000);
  const acceptedAt=['accepted','referred','interview','offer','rejected'].includes(status)?new Date((respondedAt||createdAt).getTime()+((i%30)+5)*3_600_000):null;
  const referredAt=['referred','interview','offer','rejected'].includes(status)?new Date((acceptedAt||createdAt).getTime()+((i%50)+8)*3_600_000):null;
  const seedKey=`demo-request-${String(i+1).padStart(3,'0')}`; const jobKey=`demo-job-${String(i+1).padStart(3,'0')}`; const active=['pending','viewed','accepted','more-info','referred','interview'].includes(status);
  const req=await ReferralRequest.findOneAndUpdate({seedKey},{$set:{seedKey,studentId:student.user.id,referrerId:referrer.user.id,company:referrer.company,jobTitle:student.targetRoles[i%student.targetRoles.length],jobReference:jobKey,jobKey,activeJobKey:active?jobKey:undefined,pitch:`I’m interested in the ${student.targetRoles[i%student.targetRoles.length]} role at ${referrer.company}. My recent project work and coursework gave me relevant foundations, and I’d value your perspective on this opportunity.`,status,respondedAt,acceptedAt,referredAt,createdAt,updatedAt:referredAt||acceptedAt||respondedAt||createdAt}},{upsert:true,new:true,timestamps:false});
  requestDocs.push({req,student,referrer,status});
}
for(let i=0;i<28;i++){
  const item=requestDocs[(i*3+7)%requestDocs.length];
  if(!['accepted','referred','interview','offer','rejected'].includes(item.status)) continue;
  const seedKey=`demo-helpful-${String(i+1).padStart(3,'0')}`;
  await HelpfulFeedback.updateOne({seedKey},{$set:{seedKey,studentId:item.student.user.id,referrerId:item.referrer.user.id,requestId:item.req.id,isHelpful:true}},{upsert:true});
}
console.info(`Seed complete: ${referrers.length} referrers, ${students.length} students, ${requestDocs.length} referral activity records.`);
console.info(`Demo password for seeded accounts: ${process.env.DEMO_PASSWORD || 'NetwokDemo2026!'}`);
await mongoose.disconnect();
