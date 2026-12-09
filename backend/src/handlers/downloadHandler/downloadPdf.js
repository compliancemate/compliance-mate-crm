const custom=require('@/controllers/pdfController');
const mongoose=require('mongoose');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
module.exports=async(req,res,{directory,id})=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cm-crm-download-'));
 const cleanup=()=>fs.rmSync(dir,{recursive:true,force:true});
 try {
  const modelName=directory==='invoice'?'Invoice':'Payment';
  const result=await mongoose.model(modelName).findOne({_id:id,removed:false}).exec();
  if(!result){cleanup();return res.status(404).json({success:false,message:'Document not found'});}
  const file=directory+'-'+id+'.pdf';
  const targetLocation=path.join(dir,file);
  await custom.generatePdf(modelName,{format:'A4',targetLocation},result);
  res.download(targetLocation,file,error=>{cleanup();if(error&&!res.headersSent)res.status(500).json({success:false,message:'PDF download failed'});});
 }catch(error){cleanup();console.error('PDF generation failed:',error.name);return res.status(503).json({success:false,message:'PDF generation unavailable; verify Chromium installation.'});}
};
