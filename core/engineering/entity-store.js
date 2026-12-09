/**
 * Normalized transaction store for migrated engineering commands.
 * No presentation or DXF ownership. Record values are structured-cloneable data.
 * Reverse references support localized dependency closure.
 */
export class EngineeringEntityStore {
  constructor(){this.records=new Map();this.reverse=new Map();this.versions=new Map();this.revision=0;this.undoStack=[];this.redoStack=[];}
  get(id){const r=this.records.get(id);return r?structuredClone(r):null;}
  version(id){return this.versions.get(id)||0;}
  dependents(ids){
    const out=new Set(ids),queue=[...out];
    for(let i=0;i<queue.length;i++)for(const id of this.reverse.get(queue[i])||[])if(!out.has(id)){out.add(id);queue.push(id);}
    return [...out];
  }
  unlink(r){
    for(const dep of r?.refs||[]){const s=this.reverse.get(dep);s?.delete(r.id);if(s&&!s.size)this.reverse.delete(dep);}
  }
  link(r){
    for(const dep of r.refs||[]){if(!this.reverse.has(dep))this.reverse.set(dep,new Set());this.reverse.get(dep).add(r.id);}
  }
  prepare(changes){
    if(!Array.isArray(changes)||!changes.length)throw Error('Empty engineering transaction');
    const ids=new Set(),forward=[],inverse=[];
    for(const c of changes){
      if(typeof c.id!=='string'||!c.id||ids.has(c.id))throw Error('Invalid or duplicate entity ID');
      ids.add(c.id);
      const value=c.value==null?null:structuredClone(c.value);
      if(value&&(value.id!==c.id||typeof value.type!=='string'||!Array.isArray(value.refs)||!value.refs.every(v=>typeof v==='string')))throw Error('Invalid engineering record');
      forward.push({id:c.id,value});inverse.push({id:c.id,value:this.get(c.id)});
    }
    return {forward,inverse};
  }
  apply(changes){
    const ids=changes.map(c=>c.id),affected=new Set(this.dependents(ids));
    for(const {id,value} of changes){
      this.unlink(this.records.get(id));
      if(value){this.records.set(id,value);this.link(value);}else this.records.delete(id);
      this.versions.set(id,this.version(id)+1);
    }
    for(const id of this.dependents(ids))affected.add(id);
    return {revision:++this.revision,changes:structuredClone(changes),affected:[...affected]};
  }
  commit(changes,expected={}){
    for(const [id,version] of Object.entries(expected))if(this.version(id)!==version)throw Error('Entity version changed: '+id);
    const entry=this.prepare(changes);
    const result=this.apply(entry.forward);
    this.undoStack.push(entry);this.redoStack.length=0;
    return result;
  }
  undo(){const e=this.undoStack.pop();if(!e)return null;const r=this.apply(e.inverse);this.redoStack.push(e);return r;}
  redo(){const e=this.redoStack.pop();if(!e)return null;const r=this.apply(e.forward);this.undoStack.push(e);return r;}
}
