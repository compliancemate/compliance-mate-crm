const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Admin = require('../models/coreModels/Admin');
const Password = require('../models/coreModels/AdminPassword');
const Setting = require('../models/coreModels/Setting');
async function seed() {
 if (await Setting.exists({settingKey:"cm_crm_initialized",settingValue:true})) return;
 const accounts = [ ['ADMIN','Admin','owner'], ['BHANU','Bhanu','employee'], ['TABISH','Tabish','employee'] ];
 const entries = accounts.map(([key,name,role])=>({name,role,email:(process.env[key+'_EMAIL'] || name.toLowerCase()+'@compliancemate.co.in').trim().toLowerCase(), password:process.env[key+'_PASSWORD']}));
 if (new Set(entries.map(x=>x.email)).size !== entries.length) throw Error('Seed emails must be distinct');
 for (const {email,name,role,password} of entries) {
   let user = await Admin.findOne({email});
   if (user && (user.role!==role || user.removed)) throw Error('Seed account conflict: '+email);
   if (user && await Password.exists({user:user._id,removed:false})) continue;
   if (!password || password.length<8 || Buffer.byteLength(password)>48) throw Error('Set '+name.toUpperCase()+'_PASSWORD (8–48 UTF-8 bytes) before first startup');
   if (!user) user=await Admin.create({email,name,role,enabled:false});
   const salt=crypto.randomBytes(12).toString('hex');
   await Password.create({user:user._id,salt,password:await bcrypt.hash(salt+password,12),emailVerified:true});
   await Admin.updateOne({_id:user._id},{$set:{enabled:true}});
   console.log('Created CRM account: '+email);
 }
 for(const file of fs.readdirSync(path.join(__dirname,'defaultSettings')).filter(f=>f.endsWith('.json'))) {
  const rows=JSON.parse(fs.readFileSync(path.join(__dirname,'defaultSettings',file),'utf8'));
  for(const row of rows) await Setting.updateOne({settingKey:row.settingKey},{$setOnInsert:row},{upsert:true});
 }
 await Setting.updateOne({settingKey:'cm_crm_initialized'},{$setOnInsert:{settingKey:'cm_crm_initialized',settingCategory:'internal',settingValue:true,isPrivate:true,valueType:'boolean'}},{upsert:true});
}
module.exports=seed;
