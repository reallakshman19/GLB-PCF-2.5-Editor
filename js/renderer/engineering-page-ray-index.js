import * as THREE from 'three';
// Exact physical page bounds, not schematic centerlines. The BVH is a
// derived broad phase only; Three retains all exact ray intersection logic.
// Structure is rebuilt lazily after page insertion/deletion; ordinary
// mutations refit only the changed leaf and its ancestors.
export class EngineeringPageRayIndex{
 constructor(){this.leaves=new Map();this.root=null;this.structureDirty=false;this.stats={builds:0,refits:0,queries:0,visited:0,candidates:0};}
 set(page,box){
  let leaf=this.leaves.get(page);
  if(!leaf){leaf={page,box:box.clone(),parent:null};this.leaves.set(page,leaf);this.structureDirty=true;}
  else{leaf.box.copy(box);if(!this.structureDirty){for(let n=leaf.parent;n;n=n.parent){n.box.copy(n.left.box).union(n.right.box);this.stats.refits++;}}}
 }
 delete(page){if(this.leaves.delete(page))this.structureDirty=true;}
 clear(){this.leaves.clear();this.root=null;this.structureDirty=false;}
 rebuild(){
  const build=(items,parent)=>{
   if(items.length===1){items[0].parent=parent;return items[0];}
   if(!items.length)return null;
   const box=new THREE.Box3();for(const leaf of items)box.union(leaf.box);
   const size=box.getSize(new THREE.Vector3()),axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z';
   items.sort((a,b)=>a.box.min[axis]+a.box.max[axis]-b.box.min[axis]-b.box.max[axis]);
   const node={box,parent},mid=items.length>>1;node.left=build(items.slice(0,mid),node);node.right=build(items.slice(mid),node);return node;
  };
  this.root=build([...this.leaves.values()],null);this.structureDirty=false;this.stats.builds++;
 }
 bounds(){if(this.structureDirty)this.rebuild();return this.root?.box.clone()??null;}
 query(ray,padding=0){
  if(this.structureDirty)this.rebuild();const result=[],box=new THREE.Box3();let visited=0;
  const visit=node=>{if(!node)return;visited++;if(!ray.intersectsBox(box.copy(node.box).expandByScalar(padding)))return;if(node.page)result.push(node.page);else{visit(node.left);visit(node.right);}};
  visit(this.root);this.stats.queries++;this.stats.visited+=visited;this.stats.candidates+=result.length;return result;
 }
}
// Existing batch roots are identity-transformed in the production renderer.
// For externally transformed roots preserve the original exact path.
const identity=new THREE.Matrix4();
export function hasIdentityWorld(group){group.updateWorldMatrix(true,false);return group.matrixWorld.equals(identity);}
