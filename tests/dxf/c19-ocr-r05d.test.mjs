import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {performance} from 'node:perf_hooks';
import {analyzeOcrConversion,DEFAULT_OCR_OPTIONS} from '../../core/geometry/ocr-reconstruct/index.js';
import {snapAndFilterLines,coalesceOverlappingSegments} from '../../core/geometry/ocr-reconstruct/dedup-and-snap.js';
import {OverlapSpatialIndex,segmentBounds} from '../../core/geometry/ocr-reconstruct/overlap-spatial-index.js';
import {captureOcrRecords} from '../../runtime/cad/ocr-analysis-protocol.js';
import {OcrAnalysisClient} from '../../runtime/cad/ocr-analysis-client.js';
import {createCadDocumentSession} from '../../js/ui/cad/cad-document-session.js';
import {DxfDocumentWriter} from '../../formats/dxf/writer/dxf-document-writer.js';
import {DxfDocumentParser} from '../../formats/dxf/parser/dxf-document-parser.js';
import {DxfEntity} from '../../formats/dxf/model/dxf-entity.js';
import {AddEntityCommand,ConvertOcrToNativeCommand} from '../../core/commands/cad/index.js';
const factory=()=>new Worker(new URL('../fixtures/ocr-analysis-node-worker.mjs',import.meta.url),{type:'module'});
const opts={...DEFAULT_OCR_OPTIONS,textMode:'skip'};
const pt=(x,y)=>({x,y,z:0});
const line=(id,a,b)=>({id,type:'LINE',layerId:'0',geometry:{start:pt(...a),end:pt(...b)}});
const vertices=e=>e.type==='LINE'?[e.geometry.start,e.geometry.end]:e.type==='LWPOLYLINE'?e.geometry.vertices:[];
const at=(p,x,y)=>p.x===x&&p.y===y;
const incident=(rows,x,y)=>rows.filter(e=>vertices(e).some(p=>at(p,x,y))).length;
const applied=(rows,p)=>[...rows.filter(e=>!p.sourceEntityIds.includes(e.id)),...p.createdSpecs];
const comb=(x,id)=>[line(id+'a',[x,0],[x+1,0]),line(id+'b',[x+1,0],[x+2,0]),line(id+'c',[x+2,0],[x+3,0]),line(id+'d',[x+1,0],[x+1,1])];
const snapshot=doc=>doc.entities.map(e=>JSON.stringify({id:e.id,handle:e.handle,layer:e.layerId,geometry:e.geometry,attributes:e.attributes,state:e.state}));
test('R05D CF01 dense parallel tracks are not snapped or merged even below configured gap',()=>{
 for(const origin of [0,-10,1e8])for(const vertical of [false,true]){
  const rows=Array.from({length:300},(_,i)=>{const x=origin+i*.0001,a=[origin,x],b=[origin+10,x];return line('l'+i,vertical?[a[1],a[0]]:a,vertical?[b[1],b[0]]:b);});
  const p=analyzeOcrConversion(rows,opts);assert.equal(p.sourceEntityIds.length,0);assert.equal(p.stats.outputEntityCount,rows.length);assert.equal(p.stats.endpointCandidateVisits,0);assert.equal(p.stats.overlapCandidates,0);
 }
});
test('R05D CF02 exactly authored multiway vertex is immutable beside jittered endpoint',()=>{
 const rows=[...comb(0,'j'),line('near',[1.01,.01],[1.01,4])];
 const r=snapAndFilterLines(rows,opts),byId=new Map(r.segments.map(s=>[s.id,s]));
 const j=byId.get('ja').ne;assert.equal(byId.get('jb').ns,j);assert.equal(byId.get('jd').ns,j);assert.deepEqual(byId.get('ja').e,pt(1,0));assert.notEqual(byId.get('near').ns,j);assert.deepEqual(byId.get('near').s,pt(1.01,.01));
});
test('R05D CF03 overlap union cannot remove endpoint attached to a third live source',()=>{
 const rows=[line('a',[0,0],[10,0]),line('b',[5,0],[15,0]),line('branch',[5,0],[5,3])];
 const r=coalesceOverlappingSegments(snapAndFilterLines(rows,opts).segments,opts);assert.equal(r.coalescedCount,0);assert.ok(r.retainedJunctionOverlaps>0);assert.equal(r.segments.length,3);
 const p=analyzeOcrConversion(rows,opts);assert.equal(incident(applied(rows,p),5,0),2);
});
test('R05D CF04 native T junction survives reconstruct, save/reopen, undo and redo',()=>{
 const s=createCadDocumentSession();s.createBlankDocument('junction.dxf');for(const e of comb(0,'j'))s.executeCommand(new AddEntityCommand(new DxfEntity(e)));
 const before=snapshot(s.document),p=analyzeOcrConversion(s.document,opts);assert.equal(p.stats.outputEntityCount,3);assert.equal(p.stats.junctionCount,1);assert.equal(p.sourceEntityIds.length,2);assert.equal(incident(applied(s.document.entities,p),1,0),3);
 s.executeCommand(new ConvertOcrToNativeCommand({sourceEntityIds:p.sourceEntityIds,createdSpecs:p.createdSpecs}));const after=snapshot(s.document);
 assert.equal(incident(s.document.entities,1,0),3);assert.equal(incident(DxfDocumentParser.parse(DxfDocumentWriter.writeBytes(s.document)).entities,1,0),3);
 s.undo();assert.deepEqual(snapshot(s.document),before);s.redo();assert.deepEqual(snapshot(s.document),after);
});
test('R05D CF05 loop attachment cannot disappear into analytic circle or simplified path',()=>{
 const n=64,ring=Array.from({length:n},(_,i)=>{const a=2*Math.PI*i/n,b=2*Math.PI*((i+1)%n)/n;return line('r'+i,[10*Math.cos(a),10*Math.sin(a)],[10*Math.cos(b),10*Math.sin(b)]);});
 const rows=[...ring,line('tail',[10,0],[15,0])],p=analyzeOcrConversion(rows,opts),out=applied(rows,p);
 assert.ok(out.some(e=>e.type==='LWPOLYLINE'||e.type==='LINE'));assert.equal(p.stats.circles,0);assert.ok(incident(out,10,0)>=2);assert.ok(p.createdSpecs.every(s=>s.continuousDeviation.ok));
});
test('R05D GF01 original offset pruning retains all brute-force eligible rotated and cardinal pairs',()=>{
 for(const origin of [0,1e8])for(const angle of [0,Math.PI/2,Math.PI/7,-1e-10,Math.PI-1e-10]){
  const c=Math.cos(angle),s=Math.sin(angle),rot=(x,y)=>[origin+c*x-s*y,origin+s*x+c*y];
  const rows=Array.from({length:200},(_,i)=>{const y=(i%100)*.00001,a=rot(i%2*5,y),b=rot(10+i%2*5,y);const entity=line('l'+i,a,b);return {alive:true,seg:{entity,s:entity.geometry.start,e:entity.geometry.end}};});
  const index=new OverlapSpatialIndex(rows),pad=.03;
  for(let i=0;i<rows.length;i++){
   const a=rows[i].seg.entity.geometry,box=segmentBounds(rows[i].seg),dx=a.end.x-a.start.x,dy=a.end.y-a.start.y,L=Math.hypot(dx,dy),found=new Set(index.query(i,pad));
   for(let j=0;j<rows.length;j++)if(i!==j){const b=rows[j].seg.entity.geometry,q=segmentBounds(rows[j].seg);
    if(box[0]>q[2]+pad||box[2]<q[0]-pad||box[1]>q[3]+pad||box[3]<q[1]-pad)continue;
    const eps=64*Number.EPSILON*Math.max(1,L,Math.abs(a.start.x),Math.abs(a.start.y),Math.abs(b.start.x),Math.abs(b.start.y),Math.abs(b.end.x),Math.abs(b.end.y));
    const off=p=>Math.abs(dx*(p.y-a.start.y)-dy*(p.x-a.start.x))/L;
    if(Math.max(off(b.start),off(b.end))<=Math.min(pad,eps))assert.ok(found.has(j),'necessary cardinal candidate omitted');
   }
  }
 }
});
test('R05D GF02 complete-link extrema certificate respects local gap and transitive chain',()=>{
 const rows=[line('a',[0,0],[10,0]),line('b',[.04,0],[10.04,0]),line('c',[.08,0],[10.08,0])];
 for(const mode of ['fixed','local']){const r=snapAndFilterLines(rows,{...opts,toleranceMode:mode});assert.notEqual(r.segments[0].ns,r.segments[2].ns);assert.notEqual(r.segments[0].ne,r.segments[2].ne);}
 const r=snapAndFilterLines([line('short',[0,0],[.2,0]),line('long',[.04,0],[10,0])],{...opts,toleranceMode:'local',localScaleFraction:.1});assert.notEqual(r.segments[0].ns,r.segments[1].ns);
});
function workload(kind,n){
 if(kind==='parallel'||kind==='rotated'){const a=kind==='rotated'?Math.PI/7:0,c=Math.cos(a),s=Math.sin(a);return Array.from({length:n},(_,i)=>{const d=.04*i/n,x=-s*d,y=c*d;return line('l'+i,[x,y],[x+10*c,y+10*s]);});}
 if(kind==='jitter')return Array.from({length:n/2},(_,i)=>[line('a'+i,[i*10,0],[i*10+1,0]),line('b'+i,[i*10+1.01,.005],[i*10+2,0])]).flat();
 return Array.from({length:n/4},(_,i)=>comb(i*10,'j'+i)).flat();
}
test('R05D GF03 twelve real worker workloads conserve parallel/jitter/branch topology and lineage',async()=>{
 const worker=new OcrAnalysisClient(factory);
 try{for(const kind of ['parallel','rotated','jitter','junction'])for(const n of [1000,16000,100000]){
  const rows=workload(kind,n),t=performance.now(),{plan:p}=await worker.run({records:captureOcrRecords(rows),options:opts}),ms=performance.now()-t;
  assert.equal(p.stats.outputEntityCount,(kind==='parallel'||kind==='rotated')?n:kind==='jitter'?n/2:n*3/4);
  assert.equal(p.sourceEntityIds.length,(kind==='parallel'||kind==='rotated')?0:kind==='jitter'?n:n/2);
  assert.equal(new Set(p.sourceEntityIds).size,p.sourceEntityIds.length);
  assert.ok(p.createdSpecs.every(s=>s.continuousDeviation.ok&&s.continuousDeviation.upperBound<=s.continuousDeviation.tolerance));
  if(kind==='parallel'||kind==='rotated'){assert.ok(p.stats.endpointCandidateVisits<=n);assert.ok(p.stats.overlapCandidates<=n);}
  if(kind==='junction'){assert.equal(p.stats.junctionCount,n/4);assert.ok(p.createdSpecs.every(s=>s.geometry.start.x%10===1||s.geometry.end.x%10===1));}
  console.log('OCR_R05D_SCALE',JSON.stringify({kind,n,ms,output:p.stats.outputEntityCount,consumed:p.sourceEntityIds.length,endpointVisits:p.stats.endpointCandidateVisits,pairChecks:p.stats.endpointPairChecks,overlapCandidates:p.stats.overlapCandidates,junctions:p.stats.junctionCount}));
 }}finally{worker.dispose();}
});

// Exhaustive reference with no spatial or directional index, no authored
// junction locking (tested separately), and no exact duplicate records.
function exhaustiveClusters(rows,gap,angle){
 const points=rows.flatMap((e,i)=>['start','end'].map(end=>{const p=e.geometry[end],q=e.geometry[end==='start'?'end':'start'];return {i,id:e.id,end,p,v:{x:q.x-p.x,y:q.y-p.y}};}));
 points.sort((a,b)=>a.p.x-b.p.x||a.p.y-b.p.y||a.id.localeCompare(b.id)||a.end.localeCompare(b.end));
 const clusters=[];
 function compatible(a,b){const dx=a.p.x-b.p.x,dy=a.p.y-b.p.y,d=Math.hypot(dx,dy);if(d>gap||a.i===b.i&&d!==0)return false;if(a.i===b.i)return true;const u=a.v,v=b.v,l=Math.hypot(u.x,u.y),m=Math.hypot(v.x,v.y),cross=Math.abs(u.x*v.y-u.y*v.x)/(l*m),dot=(u.x*v.x+u.y*v.y)/(l*m),eps=64*Number.EPSILON*Math.max(1,Math.abs(a.p.x),Math.abs(a.p.y),Math.abs(b.p.x),Math.abs(b.p.y),l,m);return !(dot>0&&cross<=Math.sin(angle)&&(Math.abs(u.x*dy-u.y*dx)/l>eps||(d>eps&&cross>64*Number.EPSILON)));}
 for(const p of points){let best=null,d=Infinity;for(const c of clusters){const dist=Math.hypot(c.x-p.p.x,c.y-p.p.y);if(dist<=gap&&dist<d&&c.members.every(q=>compatible(p,q))){best=c;d=dist;}}if(!best){best={x:p.p.x,y:p.p.y,members:[]};clusters.push(best);}const n=best.members.length+1;best.x+=(p.p.x-best.x)/n;best.y+=(p.p.y-best.y)/n;best.members.push(p);}
 return clusters.map(c=>c.members.map(p=>p.id+':'+p.end).sort().join('|')).sort();
}
test('R05D GF04 endpoint index matches independent exhaustive complete-link grouping across angle seams',()=>{
 for(const origin of [0,1e8])for(const angle of [0,Math.PI/7,Math.PI-1e-10,-Math.PI+1e-10]){
  const c=Math.cos(angle),s=Math.sin(angle),rot=(x,y)=>[origin+c*x-s*y,origin+s*x+c*y],rows=[];
  for(let i=0;i<100;i++){const off=(i%20)*.001,shift=Math.floor(i/20)*.006;rows.push(line('p'+i,rot(shift,off),rot(10+shift,off)));}
  for(let i=0;i<20;i++)rows.push(line('q'+i,rot(10.01,i*.001),rot(20,i*.001+.003)));
  const result=snapAndFilterLines(rows,opts,false),groups=new Map();
  for(const seg of result.segments)for(const [node,end] of [[seg.ns,'start'],[seg.ne,'end']]){if(!groups.has(node))groups.set(node,[]);groups.get(node).push(seg.id+':'+end);}
  assert.deepEqual([...groups.values()].map(ids=>ids.sort().join('|')).sort(),exhaustiveClusters(rows,opts.endpointGapTol,opts.collinearAngleTolDeg*Math.PI/180));
 }
});
