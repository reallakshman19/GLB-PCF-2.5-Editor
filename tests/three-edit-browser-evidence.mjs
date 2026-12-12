import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
export async function attachThreeEditEvidence(page,name){
 const dir=join(process.cwd(),'artifacts','three-edit');await mkdir(dir,{recursive:true});const events=[];
 page.on('pageerror',e=>events.push({type:'pageerror',message:e.message}));page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')events.push({type:m.type(),message:m.text()});});page.on('requestfailed',r=>events.push({type:'requestfailed',url:r.url(),message:r.failure()?.errorText}));
 async function capture(label){await page.evaluate(async()=>{await new Promise(requestAnimationFrame);(document.querySelector('#hifi-panel-three-edit.active')?window.__threeEdit?.renderer:window.__viewerShell?.renderer)?.renderNow();});await page.screenshot({path:join(dir,label+'.png'),timeout:10000});}
 async function failure(error){let state;try{state=await page.evaluate(()=>{const s=window.__viewerShell?.getCadSession?.();return {url:location.href,source:s?.sourceName,hasDocument:s?.hasDocument?.(),status:document.body.innerText.slice(-2000)};});}catch{}await writeFile(join(dir,name+'-failure.json'),JSON.stringify({error:String(error),state,events},null,2));try{await page.screenshot({path:join(dir,name+'-failure.png'),timeout:10000});}catch{}}
 return {capture,failure};
}
