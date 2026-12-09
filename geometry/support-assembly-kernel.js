import {parseAssemblyParts,createAssemblyMaterialAccounting} from './support-assembly-materials.js';
import {orientedClosedIndices} from '../core/engineering/mesh-boolean-output.js';
import {plateDirections,finiteVector} from '../core/engineering/physical-frame-transform.js';
// Authored homogeneous-material orthogonal parts in the support local frame.
// Each row: center length, width, normal offsets; length, width, thickness (mm).
export function supportAssemblyProfile(c){
 const g=c.geometry||{},frame=plateDirections(g);
 if(c.type!=='SUPPORT'||g.supportProfile!=='BOX_ASSEMBLY'||!frame||!finiteVector(g.origin)||typeof g.supportAssemblySections!=='string')return null;
 const boxes=parseAssemblyParts(g.supportAssemblySections,c.attributes);if(!boxes)return null;
 return {origin:g.origin,...frame,boxes};
}
// Coordinate-compressed orthogonal union: occupied cells have one owner,
// regardless of overlapping authored parts. Emit only exposed cell faces.
// Shared grid vertices make conforming boundaries, even at partial face joins.
export function supportAssembly(c,{mesh=false}={}){
 const p=supportAssemblyProfile(c);if(!p)return null;
 const axes=[0,1,2],coords=axes.map(k=>[...new Set(p.boxes.flatMap(b=>[b.lo[k],b.hi[k]]))].sort((a,b)=>a-b));
 const locations=coords.map(a=>new Map(a.map((v,i)=>[v,i]))),cells=new Map(),key=(i,j,k)=>i+','+j+','+k;
 for(const b of p.boxes){
  const lo=axes.map(k=>locations[k].get(b.lo[k])),hi=axes.map(k=>locations[k].get(b.hi[k]));
  for(let i=lo[0];i<hi[0];i++)for(let j=lo[1];j<hi[1];j++)for(let k=lo[2];k<hi[2];k++){
   const id=key(i,j,k),cell=cells.get(id);if(cell)cell.owners.push(b);else cells.set(id,{grid:[i,j,k],owners:[b]});
  }
 }
 const n=p.normal,l=p.direction,w={x:n.y*l.z-n.z*l.y,y:n.z*l.x-n.x*l.z,z:n.x*l.y-n.y*l.x},basis=[l,w,n];
 const positions=[],indices=[],vertices=new Map();
 function vertex(grid){
  const id=key(...grid);if(vertices.has(id))return vertices.get(id);
  const offset=grid.map((v,k)=>coords[k][v]),model=['x','y','z'].map(k=>basis.reduce((sum,axis,j)=>sum+axis[k]*offset[j],0));
  const index=positions.length/3;positions.push(model[1]*.001,model[2]*.001,model[0]*.001);vertices.set(id,index);return index;
 }
 let volume=0,area=0;const accounting=createAssemblyMaterialAccounting();
 for(const {grid:cell,owners} of cells.values()){
  const lengths=axes.map(k=>coords[k][cell[k]+1]-coords[k][cell[k]]);
  const cellVolume=lengths[0]*lengths[1]*lengths[2];volume+=cellVolume;accounting.add(owners,cellVolume*1e-9);
  for(const k of axes)for(const side of [-1,1]){
   const neighbor=cell.slice();neighbor[k]+=side;if(cells.has(key(...neighbor)))continue;
   const u=(k+1)%3,v=(k+2)%3;area+=lengths[u]*lengths[v];if(!mesh)continue;
   const face=cell.slice();if(side>0)face[k]++;
   const b=face.slice(),d=face.slice(),e=face.slice();b[u]++;d[v]++;e[u]++;e[v]++;
   const A=vertex(face),B=vertex(b),C=vertex(e),D=vertex(d);indices.push(...(side>0?[A,B,C,A,C,D]:[A,C,B,A,D,C]));
  }
 }
 const closed=mesh&&orientedClosedIndices(indices);
 return {metalVolumeM3:volume*1e-9,externalAreaM2:area*1e-6,...accounting.result(),...(mesh?{origin:p.origin,positions:new Float32Array(positions),indices:new Uint32Array(indices),closed,basis:'authored orthogonal support assembly; union of boxes, no inferred joints or loads'+(closed?'':'; non-manifold edge contact: display and material volume retained, solid boundary operations unresolved')}:{})};
}
