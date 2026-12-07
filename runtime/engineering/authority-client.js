/** Client for the normalized authority. Existing synchronous commands must be
 * migrated explicitly; never replay unknown-outcome mutations into another store.
 */
export class EngineeringAuthorityClient {
  constructor({workerFactory=()=>new Worker(new URL('./authority-worker.js',import.meta.url),{type:'module'})}={}){
    this.session=crypto.randomUUID();this.sequence=0;this.revision=0;this.pending=new Map();this.closed=false;
    this.worker=workerFactory();
    this.worker.onmessage=({data:m})=>{
      if(m.session!==this.session)return;
      const p=this.pending.get(m.id);if(!p)return;
      this.pending.delete(m.id);this.revision=Math.max(this.revision,m.revision);
      if(m.error)p.reject(Error(m.error));else p.resolve(m.result);
    };
    this.worker.onerror=e=>this.dispose(e.message||'Engineering worker failed');
    this.worker.onmessageerror=()=>this.dispose('Engineering worker message failed');
  }
  request(type,payload={}){
    if(this.closed)return Promise.reject(Error('Engineering authority closed'));
    const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      this.pending.set(id,{resolve,reject});
      try{this.worker.postMessage({...payload,type,id,session:this.session});}
      catch(e){this.pending.delete(id);reject(e);}
    });
  }
  commit(changes,expected={}){return this.request('commit',{changes,expected});}
  undo(){return this.request('undo');}
  redo(){return this.request('redo');}
  dispose(reason='Engineering authority closed'){
    if(this.closed)return;this.closed=true;this.worker.terminate();
    for(const p of this.pending.values())p.reject(Error(reason));
    this.pending.clear();
  }
}
