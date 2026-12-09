require('module-alias/register');
require('dotenv').config({path:require('path').join(__dirname,'../../.env')});
const mongoose=require('mongoose');
const bcrypt=require('bcryptjs');
const crypto=require('crypto');
const Admin=require('../models/coreModels/Admin');
const Password=require('../models/coreModels/AdminPassword');
(async()=>{
 try{
  const password=process.env.ADMIN_PASSWORD;
  if(!process.env.DATABASE||!password||Buffer.byteLength(password)>48||password.length<8)throw Error('Set DATABASE and ADMIN_PASSWORD (8–48 UTF-8 bytes)');
  await mongoose.connect(process.env.DATABASE);
  const email=(process.env.ADMIN_EMAIL||'admin@compliancemate.co.in').toLowerCase().trim();
  const user=await Admin.findOne({email,role:'owner',removed:false});
  if(!user)throw Error('Owner not found; verify ADMIN_EMAIL');
  const salt=crypto.randomBytes(12).toString('hex');
  const result=await Password.updateOne({user:user._id,removed:false},{$set:{salt,password:await bcrypt.hash(salt+password,12),loggedSessions:[],resetToken:''}});
  if(!result.matchedCount)throw Error('Owner password record not found');
  console.log('Owner password reset; previous sessions revoked.');
 }catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
})();
