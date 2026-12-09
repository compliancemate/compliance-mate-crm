const axios=require('axios');
const crypto=require('crypto');
const mongoose=require('mongoose');
const Lead=require('../../models/erpModels/Lead');
const enabled=()=>Boolean(process.env.META_PAGE_ACCESS_TOKEN&&process.env.META_WEBHOOK_VERIFY_TOKEN&&process.env.META_APP_SECRET);
exports.verifyWebhook=(req,res)=>{
 if(!enabled())return res.sendStatus(503);
 if(req.query['hub.mode']==='subscribe'&&req.query['hub.verify_token']===process.env.META_WEBHOOK_VERIFY_TOKEN)return res.status(200).send(String(req.query['hub.challenge']||''));
 return res.sendStatus(403);
};
let rotation=0;
exports.receiveWebhook=async(req,res)=>{
 if(!enabled())return res.sendStatus(503);
 const actual=String(req.get('x-hub-signature-256')||'');
 const expected='sha256='+crypto.createHmac('sha256',process.env.META_APP_SECRET).update(req.rawBody||Buffer.alloc(0)).digest('hex');
 if(actual.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return res.sendStatus(403);
 try{
  for(const entry of req.body.entry||[])for(const change of entry.changes||[]){
   if(change.field!=='leadgen')continue;
   const id=String(change.value?.leadgen_id||''); if(!/^\d+$/.test(id))continue;
   if(await Lead.exists({metaLeadId:id}))continue;
   const {data}=await axios.get(`https://graph.facebook.com/${process.env.META_GRAPH_VERSION||'v26.0'}/${id}`,{params:{access_token:process.env.META_PAGE_ACCESS_TOKEN},timeout:12000});
   const fields=Object.fromEntries((data.field_data||[]).map(f=>[f.name,f.values?.[0]]));
   const users=await mongoose.model('Admin').find({role:'employee',removed:false,enabled:true}).sort({name:1});
   const user=users.length?users[rotation++%users.length]:null;
   await Lead.updateOne({metaLeadId:id},{$setOnInsert:{metaLeadId:id,leadName:fields.full_name||fields.name||'Meta Lead',email:fields.email||'',phone:fields.phone_number||'',assignedUser:user?._id||null,assignedTo:user?[user.name,user.surname].filter(Boolean).join(' '):'',source:'Meta Lead Ads',status:'new'}},{upsert:true});
  }
  return res.sendStatus(200);
 }catch(e){console.error('Meta delivery failed:',e.name);return res.sendStatus(503);}
};
