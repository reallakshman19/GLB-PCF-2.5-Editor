import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {componentFromUserData} from '../../core/component-model.js';
import {glbReferenceBytes} from '../../core/engineering/glb-reference.js';
export class GlbReferenceScene{
 constructor(renderer){this.renderer=renderer;this.root=null;this.epoch=0;}
 index(){
  if(!this.root)return;
  const r=this.renderer;
  this.root.traverse(node=>{
   if(!node.isMesh)return;
   const data=node.userData||{},original=data.originalCompId||data.compId||node.name||'mesh';
   if(!data.glbReference){data.originalCompId=original;data.compId='glb-ref:'+node.uuid;data.glbReference=true;node.userData=data;}
   const comp=data.originalCompId&&data.type?componentFromUserData(data)||{}:{type:'REFERENCE_MESH',geometry:{},attributes:{}};
   // Never expose authored route/attachment identity from a foreign GLB.
   const attrs={...comp.attributes,SOURCE:'glb-reference',REFERENCE_NAME:this.root.name};
   for(const key of ['ROUTE_ID','SEGMENT_ID','ENGINEERING_ATTACHMENT_ID'])delete attrs[key];
   const metadata={source:{type:'glb-reference',originalCompId:original}};
   r._meshIndex.set(node.uuid,{...comp,id:data.compId,attributes:attrs,metadata});r._compIndex.set(data.compId,r._meshIndex.get(node.uuid));
  });
 }
 attach(){if(this.root){this.renderer._meshGroup.add(this.root);this.index();}}
 detach(){this.root?.parent?.remove(this.root);}
 clear(){
  this.epoch++;
  if(!this.root)return;
  const r=this.renderer;this.root.traverse(n=>{r._meshIndex.delete(n.uuid);if(n.userData?.glbReference)r._compIndex.delete(n.userData.compId);});
  this.detach();r._disposeObjectTree(this.root);this.root=null;r._renderDirty=true;
 }
 async load(ref){
  const epoch=++this.epoch,bytes=glbReferenceBytes(ref);
  const scene=await new Promise((resolve,reject)=>new GLTFLoader().parse(bytes.buffer,'',gltf=>resolve(gltf.scene),reject));
  if(epoch!==this.epoch){this.renderer._disposeObjectTree(scene);return false;}
  this.clear();this.root=scene;this.root.name=ref.name;this.root.userData.engineeringReference=true;
  this.attach();this.renderer._renderDirty=true;return true;
 }
}
