require('module-alias/register');
require('dotenv').config({path:require('path').join(__dirname,'../../.env')});
const mongoose=require('mongoose');
const seed=require('./seed');
(async()=>{try {if(!process.env.DATABASE)throw Error('DATABASE is required');await mongoose.connect(process.env.DATABASE);await seed();console.log('CRM setup complete');}catch(e){console.error('Setup failed: '+e.message);process.exitCode=1;}finally{await mongoose.disconnect();}})();
