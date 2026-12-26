const {promisify}=require('node:util');
const exec=promisify(require('node:child_process').execFile);
const path=require('node:path');
const local=path.join(require('node:os').homedir(),'.local/share/alwakeelo-web-ocr');
const docker=require('node:fs').existsSync('/opt/nano/bin/python');
module.exports=async function nano(images,language,timeout){
  if(!language.split('+').includes('eng') || process.env.NANO_OCR_ENABLED==='false')return [];
  try{
    const {stdout}=await exec(process.env.NANO_PYTHON || (docker ? '/opt/nano/bin/python' : path.join(local,'venv/bin/python')),
      [path.join(__dirname,'pages.py'),...images],{env:{...process.env,ALWAKEELO_OCR_MODELS:process.env.ALWAKEELO_OCR_MODELS || (docker ? '/opt/ocr-models' : path.join(local,'models'))},timeout,maxBuffer:32*1024*1024,killSignal:'SIGKILL'});
    const pages=JSON.parse(stdout);
    if(Array.isArray(pages)&&pages.length===images.length&&pages.every(p=>typeof p==='string'))return pages;
  }catch{}
  console.warn('[OCR] Nano unavailable. Using Tesseract.');
  return [];
};
