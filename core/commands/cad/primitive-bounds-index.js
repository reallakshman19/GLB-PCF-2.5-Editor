// Exact derived WCS extrema for stable projection slots. No source mutation.
// Rebuild one affected leaf (bounded primitive count) and its ancestors even
// when a former global extreme moves inward. Mirrors RenderModel bounds rules.
const CHUNK=256,axis=['x','y','z'];
const empty=()=>[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
function include(box,p){
 if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
 const v=[p.x,p.y,Number.isFinite(p.z)?p.z:0];
 for(let k=0;k<3;k++){box[k]=Math.min(box[k],v[k]);box[k+3]=Math.max(box[k+3],v[k]);}
}
function leaf(rows,chunk){
 const box=empty(),end=Math.min(rows.length,(chunk+1)*CHUNK);
 for(let i=chunk*CHUNK;i<end;i++){
  const p=rows[i];if(p.unbounded){include(box,p.unbounded.origin);continue;}
  for(const q of p.points||[])include(box,q);
  for(const t of p.strokeTriangles||[])for(const q of t)include(box,q);
  include(box,p.start);include(box,p.end);include(box,p.position);
  for(const q of p.bounds?.corners||[])include(box,q);
 }
 return box;
}
const merge=(a,b)=>[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2]),Math.max(a[3],b[3]),Math.max(a[4],b[4]),Math.max(a[5],b[5])];
export class PrimitiveBoundsIndex{
 constructor(rows){
  this.length=rows.length;this.chunks=Math.ceil(rows.length/CHUNK);this.base=1;while(this.base<this.chunks)this.base*=2;
  this.nodes=Array.from({length:this.base*2},empty);this.lastTouchedChunks=0;
  for(let i=0;i<this.chunks;i++)this.nodes[this.base+i]=leaf(rows,i);
  for(let i=this.base-1;i>0;i--)this.nodes[i]=merge(this.nodes[i*2],this.nodes[i*2+1]);
 }
 update(rows,positions){
  if(rows.length!==this.length)throw Error('Projection cardinality changed');
  const chunks=new Set(positions.map(i=>Math.floor(i/CHUNK)));this.lastTouchedChunks=chunks.size;
  for(const c of chunks){let i=this.base+c;this.nodes[i]=leaf(rows,c);while((i=Math.floor(i/2))>0)this.nodes[i]=merge(this.nodes[i*2],this.nodes[i*2+1]);}
  return this.bounds();
 }
 bounds(){
  const b=this.nodes[1],valid=Number.isFinite(b[0])&&Number.isFinite(b[3]),min=Object.fromEntries(axis.map((k,i)=>[k,valid?b[i]:0])),max=Object.fromEntries(axis.map((k,i)=>[k,valid?b[i+3]:0]));
  return {min,max,size:Object.fromEntries(axis.map(k=>[k,max[k]-min[k]])),center:Object.fromEntries(axis.map(k=>[k,(max[k]+min[k])/2]))};
 }
}
