exports.catchErrors=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(next);
exports.notFound=(req,res)=>res.status(404).json({success:false,message:'Route not found'});
exports.productionErrors=(error,req,res,next)=>{
 if(res.headersSent)return next(error);
 const status=error.name==='ValidationError'||error.name==='CastError'||error.code==='LIMIT_FILE_SIZE'?400:((error.status>=400&&error.status<500)?error.status:500);
 if(status===500)console.error('CRM request failed:',error.name);
 res.status(status).json({success:false,message:status===500?'Internal server error':'Invalid request'});
};
exports.developmentErrors=exports.productionErrors;
