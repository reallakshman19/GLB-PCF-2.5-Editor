import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export async function sampleChromiumProcesses(session){
 if(!session)return {unavailable:true,reason:'Browser CDP session unavailable'};
 try{
  const {processInfo}=await session.send('SystemInfo.getProcessInfo');
  const ids=processInfo.map(p=>Number(p.id)).filter(Number.isSafeInteger);
  if(!ids.length)return {unavailable:true,reason:'No Chromium process identifiers'};
  if(process.platform!=='win32')return {unavailable:true,reason:'Windows working-set sampler only'};
  const command='Get-Process -Id '+ids.join(',')+' -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress';
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{timeout:15000});
  const raw=JSON.parse(stdout),rows=Array.isArray(raw)?raw:[raw],types=new Map(processInfo.map(p=>[p.id,p.type]));
  return {processes:rows.map(p=>({pid:p.Id,type:types.get(p.Id)||'unknown',workingSetBytes:p.WorkingSet64,privateBytes:p.PrivateMemorySize64})),missing:ids.filter(id=>!rows.some(p=>p.Id===id)),note:'OS working set by Chromium process, not GPU VRAM or individual worker heap'};
 }catch(e){return {unavailable:true,reason:e.message};}
}
