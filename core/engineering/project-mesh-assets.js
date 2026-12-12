import {derivedMeshRecord} from './derived-solid.js';
// Transform only component geometry and historical component versions.
// Large unrelated route arrays are never traversed or copied.
export function mapMeshRecord(kind,value,map){
 if(!value)return value;
 const component=c=>{const m=c?.geometry?.solidMesh;if(!m)return c;const next=map(m);return next===m?c:{...c,geometry:{...c.geometry,solidMesh:next}};};
 if(kind==='components')return component(value);
 if(kind!=='history')return value;
 const changes=value.patch?.model?.components,command=value.command;
 let next=value;
 if(changes?.length)next={...next,patch:{...value.patch,model:{...value.patch.model,components:changes.map(c=>{const out={...c};for(const side of ['before','after'])if(c[side]?.v)out[side]={...c[side],v:component(c[side].v)};return out;})}}};
 // Commands retain their original audit payload. The geometry in an
 // ADD_AUTHORED_COMPONENTS payload is also an asset owner of this record.
 if(command?.type==='ADD_AUTHORED_COMPONENTS'&&Array.isArray(command.payload?.components))next={...next,command:{...command,payload:{...command.payload,components:command.payload.components.map(component)}}};
 return next;
}
export function meshBinary(m){
 const p=m.positionsMm,i=m.indices,positionBytes=p.length*8,bytes=new Uint8Array(8+positionBytes+i.length*4),v=new DataView(bytes.buffer);
 v.setUint32(0,p.length,true);v.setUint32(4,i.length,true);
 for(let k=0;k<p.length;k++)v.setFloat64(8+k*8,p[k],true);
 for(let k=0;k<i.length;k++)v.setUint32(8+positionBytes+k*4,i[k],true);
 return bytes;
}
export async function meshDigest(bytes){const digest=await crypto.subtle.digest('SHA-256',bytes);return 'mesh-sha256-'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');}
export function unpackMeshBinary(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<8)throw Error('Missing mesh asset');
 const v=new DataView(bytes),p=v.getUint32(0,true),i=v.getUint32(4,true);
 if(8+p*8+i*4!==bytes.byteLength||p%3||i%3)throw Error('Invalid mesh asset length');
 const positionsMm=Array.from({length:p},(_,k)=>v.getFloat64(8+k*8,true)),indices=Array.from({length:i},(_,k)=>v.getUint32(8+p*8+k*4,true));
 if(!positionsMm.every(Number.isFinite)||indices.some(n=>n>=p/3))throw Error('Invalid mesh asset geometry');
 return {positionsMm,indices};
}
export async function packMeshChanges(changes){
 const assets=new Map(),cache=new WeakMap(),arrayCache=new WeakMap(),result=[];
 for(const c of changes){
  const meshes=new Set(),ids=new Set();mapMeshRecord(c.kind,c.value,m=>{if(derivedMeshRecord(m))meshes.add(m);return m;});
  for(const m of meshes)if(!cache.has(m)){
   let byIndices=arrayCache.get(m.positionsMm);if(!byIndices){byIndices=new WeakMap();arrayCache.set(m.positionsMm,byIndices);}
   let id=byIndices.get(m.indices);if(!id){const bytes=meshBinary(m);id=await meshDigest(bytes);if(!assets.has(id))assets.set(id,bytes.buffer);byIndices.set(m.indices,id);}cache.set(m,id);
  }
  const value=mapMeshRecord(c.kind,c.value,m=>{const id=cache.get(m);if(!id)return m;ids.add(id);const {positionsMm,indices,...rest}=m;return {...rest,meshAssetId:id};});
  result.push({...c,...(c.value!==undefined?{value}:{}),...(ids.size?{assetIds:[...ids]}:{})});
 }
 return {changes:result,assets};
}
export async function hydrateMeshRecords(records,assets){
 const ids=new Set();for(const r of records)for(const id of r.assetIds||[])ids.add(id);
 if(!ids.size)return {records,warnings:[]};
 const warnings=[],decoded=new Map(),byId=new Map(assets.map(a=>[a.id,a]));
 for(const id of ids){
  try{const bytes=byId.get(id)?.bytes;if(!(bytes instanceof ArrayBuffer)||await meshDigest(bytes)!==id)throw Error('Missing or corrupt mesh asset');decoded.set(id,unpackMeshBinary(bytes));}
  catch(e){warnings.push(id+': '+e.message);}
 }
 const restored=records.map(r=>{
  if(!r.assetIds?.length)return r;
  let missing=false;const value=mapMeshRecord(r.kind,r.value,m=>{if(!m.meshAssetId)return m;const data=decoded.get(m.meshAssetId);if(!data){missing=true;return m;}const {meshAssetId,...rest}=m;return {...rest,...data};});
  // Preserve the damaged component and provenance, but do not admit
  // incomplete undo records that could overwrite intact model geometry.
  if(missing&&r.kind==='history')return null;
  return {...r,value};
 }).filter(Boolean);
 return {records:restored,warnings};
}
