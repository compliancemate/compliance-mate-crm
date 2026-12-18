const express=require('express');
const path=require('path');
const fs=require('fs');
const compression=require('compression');
const mongoose=require('mongoose');
const rateLimit=require('express-rate-limit');
const app=express();
const router=express.Router();
const auth=require('./controllers/coreControllers/adminAuth');
const {requireAdmin}=require('./middlewares/roleAccess');
const errors=require('./handlers/errorHandlers');
app.disable('x-powered-by');
app.set('trust proxy',1);
app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'});next();});
app.use(express.json({limit:'1mb',verify:(req,res,buf)=>{if(req.originalUrl.includes('/webhooks/meta-leads'))req.rawBody=buf;}}));
app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use(compression());
router.get('/health',(req,res)=>res.status(mongoose.connection.readyState===1?200:503).json({status:mongoose.connection.readyState===1?'ok':'database unavailable'}));
router.use('/api/login',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false,message:{success:false,message:'Too many login attempts. Try again later.'}}));
router.use('/',require('./routes/metaWebhook/metaWebhookRoutes'));
// Public endpoint protected by a dedicated high-entropy token, not employee JWTs.
router.use('/integrations/google-sheets',require('./routes/integrations/googleSheetsSyncRoutes'));
router.use('/lead',auth.isValidAuthToken,require('./routes/leadImport/leadImportRoutes'));
router.use('/lead',auth.isValidAuthToken,require('./routes/erpRoutes/leadRoutes'));
router.use('/api',require('./routes/coreRoutes/coreAuth'));
router.use('/api/employees',auth.isValidAuthToken,require('./routes/coreRoutes/employeeRoutes'));
router.use('/api',auth.isValidAuthToken,require('./routes/coreRoutes/coreApi'));
router.use('/api',auth.isValidAuthToken,require('./routes/appRoutes/appApi'));
router.use('/download',auth.isValidAuthToken,requireAdmin,require('./routes/coreRoutes/coreDownloadRouter'));
router.use('/public',(req,res,next)=>{if(req.path.split('/')[1]==='download')return auth.isValidAuthToken(req,res,()=>requireAdmin(req,res,next));next();},require('./routes/coreRoutes/corePublicRouter'));
router.use(['/api','/lead','/download','/public','/webhooks'],errors.notFound);
app.get('/', (req, res) => res.redirect(302, '/crm/'));
app.use('/crm/backend',router);
app.use('/crm/backend',errors.notFound);
// Existing root API compatibility; frontend always uses /crm.
app.use(router);
const dist=path.resolve(__dirname,'../../frontend/dist');
if(fs.existsSync(path.join(dist,'index.html'))){
 app.use('/crm',express.static(dist,{index:false}));
 app.get(['/crm','/crm/*'],(req,res)=>{if(req.path.startsWith('/crm/assets/'))return res.sendStatus(404);res.sendFile(path.join(dist,'index.html'));});
}
app.use(errors.notFound);
app.use(errors.productionErrors);
module.exports=app;
