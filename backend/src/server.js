require('module-alias/register');
const path=require('path');
require('dotenv').config({path:path.join(__dirname,'../.env')});
const mongoose=require('mongoose');
const {globSync}=require('glob');
const fs=require('fs');
async function main(){
 if(!process.env.DATABASE)throw Error('DATABASE is required');
 if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length<32)throw Error('JWT_SECRET must contain at least 32 characters');
 await mongoose.connect(process.env.DATABASE,{serverSelectionTimeoutMS:15000});
 for(const file of globSync(path.join(__dirname,'models/**/*.js').replace(/\\/g,'/')))require(path.resolve(file));
 await mongoose.model('Admin').init();
 await mongoose.model('AdminPassword').init();
 await mongoose.model('Lead').init();
 await require('./setup/seed')();
 for(const dir of ['admin','setting'])fs.mkdirSync(path.join(__dirname,'public/uploads',dir),{recursive:true});
 const app=require('./app');
 const server=app.listen(Number(process.env.PORT)||8888,'0.0.0.0',()=>console.log('Compliance Mate CRM listening on port '+server.address().port));
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>server.close(async()=>{await mongoose.disconnect();process.exit(0);}));
}
main().catch(e=>{console.error('CRM startup failed: '+e.message);process.exit(1);});
