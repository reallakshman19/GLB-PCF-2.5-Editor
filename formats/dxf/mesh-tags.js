/** Counted native MESH payload (level zero), shared by ASCII and binary I/O. */
export function decodeMeshTags(tags){
 const start=tags.findIndex(t=>t.code===100&&String(t.value).trim()==='AcDbSubDMesh'),body=start>=0?tags.slice(start+1):tags;
 let i=body.findIndex(t=>t.code===92);
 const attributes={meshVersion:Number(body.find(t=>t.code===71)?.value??2),blendCrease:Number(body.find(t=>t.code===72)?.value??0),subdivisionLevel:Number(body.find(t=>t.code===91)?.value??0)};
 const geometry={vertices:[],faces:[],edges:[],creases:[]},g=geometry;
 const take=c=>{if(body[i]?.code!==c)throw Error('Expected MESH group '+c);const n=Number(body[i++].value);if(!Number.isFinite(n))throw Error('Invalid MESH number');return n;};
 const count=c=>{const n=take(c);if(!Number.isInteger(n)||n<0||n>body.length)throw Error('Invalid MESH count '+c);return n;};
 try{
 if(i<0)throw Error('Missing MESH vertices');
 const nv=count(92);for(let j=0;j<nv;j++)g.vertices.push({x:take(10),y:take(20),z:take(30)});
 const index=()=>{const n=take(90);if(!Number.isInteger(n)||n<0||n>=nv)throw Error('Invalid MESH index');return n;};
 const nf=count(93);let read=0;while(read<nf){const n=count(90);read++;if(n<3||read+n>nf)throw Error('Invalid MESH face size');g.faces.push(Array.from({length:n},index));read+=n;}
 const ne=count(94);for(let j=0;j<ne;j++)g.edges.push([index(),index()]);
 const nc=count(95);for(let j=0;j<nc;j++)g.creases.push(take(140));
 if(nc!==0&&nc!==ne)throw Error('MESH crease count differs from edge count');
 attributes.meshTail=body.slice(i).map(t=>({code:t.code,value:String(t.value)}));
 }catch(e){attributes.meshPayloadError=e.message;}
 return {geometry,attributes};
}
export function writeMeshTags(g,a,add){
 if(a.meshPayloadError)throw Error('Cannot generate incomplete mesh payload');
 add(71,a.meshVersion??2);add(72,a.blendCrease??0);add(91,a.subdivisionLevel??0);
 add(92,g.vertices.length);for(const p of g.vertices){add(10,p.x);add(20,p.y);add(30,p.z??0);}
 add(93,g.faces.reduce((n,f)=>n+f.length+1,0));for(const f of g.faces){add(90,f.length);for(const k of f)add(90,k);}
 add(94,g.edges.length);for(const e of g.edges)for(const k of e)add(90,k);
 add(95,g.creases.length);for(const c of g.creases)add(140,c);
 for(const t of a.meshTail??[{code:90,value:'0'}])add(t.code,t.value);
}
