// One cancellable, reusable worker per active OCR controller. A superseded
// CPU-bound request is terminated, not merely ignored behind the next job.
const aborted=()=>Object.assign(new Error('OCR analysis superseded'),{name:'AbortError'});
export class OcrAnalysisClient{
 constructor(factory){this.factory=factory;this.worker=null;this.pending=null;this.sequence=0;}
 _retire(){const w=this.worker;this.worker=null;w?.terminate();}
 _finish(w,id,error,result){
  if(w!==this.worker||this.pending?.id!==id)return;
  const p=this.pending;this.pending=null;
  if(error){this._retire();p.reject(error);}else p.resolve(result);
 }
 _create(){
  const w=this.factory();this.worker=w;
  const message=m=>{const data=m?.data??m;this._finish(w,data.id,data.error?Error(data.error):null,data.result);};
  const error=e=>{if(w===this.worker&&this.pending)this._finish(w,this.pending.id,Error(e?.message||'OCR worker failed'));};
  if(typeof w.addEventListener==='function'){w.addEventListener('message',message);w.addEventListener('error',error);w.addEventListener('messageerror',error);}
  else{w.on('message',message);w.on('error',error);w.on('messageerror',error);w.on('exit',code=>{if(w===this.worker&&this.pending)error(Error('OCR worker exited '+code));});}
  return w;
 }
 run(request){
  if(this.pending)this.cancel();
  return new Promise((resolve,reject)=>{
   const id=++this.sequence;this.pending={id,resolve,reject};
   try{const w=this.worker||this._create();w.postMessage({id,request});}
   catch(e){const p=this.pending;this.pending=null;this._retire();p?.reject(e);}
  });
 }
 cancel(){
  const p=this.pending;this.pending=null;
  if(p){this._retire();p.reject(aborted());}
 }
 dispose(){this.cancel();this._retire();}
}
