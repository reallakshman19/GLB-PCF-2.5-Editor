// Dynamic AABB interval hierarchy for collinear overlap candidates.
// Bounds are kept current after union and retired records do not participate.
// No angle bin seam, fixed grid resolution or long-segment cell explosion.
import {OriginalAxisIndex} from './original-axis-index.js';
export function segmentBounds(s){return [Math.min(s.s.x,s.e.x),Math.min(s.s.y,s.e.y),Math.max(s.s.x,s.e.x),Math.max(s.s.y,s.e.y)];}
const intersects=(a,b,p)=>a[0]<=b[2]+p&&a[2]>=b[0]-p&&a[1]<=b[3]+p&&a[3]>=b[1]-p;
const empty=()=>[Infinity,Infinity,-Infinity,-Infinity];
function include(a,b){a[0]=Math.min(a[0],b[0]);a[1]=Math.min(a[1],b[1]);a[2]=Math.max(a[2],b[2]);a[3]=Math.max(a[3],b[3]);}
export class OverlapSpatialIndex{
 constructor(rows){
  this.rows=rows;this.leaves=new Array(rows.length);this.boxes=rows.map(r=>segmentBounds(r.seg));
  this.visits=0;this.candidates=0;
  // Unit-level spatial index tests may supply only snapped geometry.
  this.axes=rows.every(r=>r.seg.entity?.geometry?.start&&r.seg.entity?.geometry?.end)?new OriginalAxisIndex(rows):null;
  this.root=null; // Build only when the exact original-axis index cannot answer.
 }
 ensureTree(){if(!this.root&&this.rows.length)this.root=this.build(this.rows.map((_,i)=>i),null);}
 build(ids,parent){
  const box=empty();for(const i of ids)include(box,this.boxes[i]);
  const node={box,parent,count:ids.length};
  if(ids.length<=8){node.ids=ids;for(const i of ids)this.leaves[i]=node;return node;}
  const k=box[2]-box[0]>=box[3]-box[1]?0:1;
  ids.sort((a,b)=>this.boxes[a][k]+this.boxes[a][k+2]-this.boxes[b][k]-this.boxes[b][k+2]||a-b);
  const m=ids.length>>1;node.left=this.build(ids.slice(0,m),node);node.right=this.build(ids.slice(m),node);return node;
 }
 refresh(i){
  // Preserve the original hierarchy before any mutation changes its boxes.
  this.ensureTree();
  this.boxes[i]=segmentBounds(this.rows[i].seg);
  for(let node=this.leaves[i];node;node=node.parent){
   node.box=empty();node.count=0;
   if(node.ids){for(const id of node.ids)if(this.rows[id].alive){node.count++;include(node.box,this.boxes[id]);}}
   else for(const child of [node.left,node.right])if(child.count){node.count+=child.count;include(node.box,child.box);}
  }
 }
 query(i,pad){
  const box=this.boxes[i],out=[];
  const axisIds=this.axes?.candidates(i);
  if(axisIds){
   for(const j of axisIds){this.visits++;if(i!==j&&this.rows[j].alive&&intersects(this.boxes[j],box,pad))out.push(j);}
   this.candidates+=out.length;return out.sort((a,b)=>a-b);
  }
  this.ensureTree();const stack=this.root?[this.root]:[];
  while(stack.length){
   const n=stack.pop();this.visits++;
   if(!n.count||!intersects(n.box,box,pad))continue;
   if(n.ids){for(const j of n.ids)if(i!==j&&this.rows[j].alive&&intersects(this.boxes[j],box,pad))out.push(j);}
   else stack.push(n.right,n.left);
  }
  this.candidates+=out.length;return out.sort((a,b)=>a-b);
 }
}
