import {identityAffine} from '../../../geometry/cad/affine3d.js';
import {projectBlockInstance,occurrenceWorldMatrix} from './dxf-block-renderer.js';
import {resolveEntityStyle} from './dxf-style-resolver.js';
export function occurrenceIdentity(entity, blockContext) {
  const sourceEntityId = blockContext?.rootInsertId || entity.id;
  if (!sourceEntityId || !entity.id) throw new Error('Projection requires document-scoped source identities');
  const instancePath = (blockContext?.instancePath || []).map(step => ({ ...step }));
  return {
    id: `render:${JSON.stringify([sourceEntityId, instancePath, entity.id])}`,
    sourceEntityId,
    occurrence: { rootEntityId: sourceEntityId, leafEntityId: entity.id, instancePath },
  };
}

/** Placed leaf inventory; INSERT roots remain separately countable, not additive geometry. */
export function collectOccurrences(entities,document){
 const rows=[],roots=[],issues=[];
 for(const root of entities||[]){
  if(!root||root.state?.deleted)continue;
  roots.push(root);
  if(root.type!=='INSERT'||!document){
   rows.push({entity:root,root,style:document?resolveEntityStyle(root,document):null,matrix:identityAffine(),context:null,role:'source'});
   continue;
  }
  const before=rows.length;
  projectBlockInstance(root,document,{onUnresolved:(entity,reason,path)=>issues.push({rootEntityId:root.id,entityId:entity.id,block:entity.attributes?.blockName,reason,instancePath:path})},
   (entity,style,transform,context)=>rows.push({entity,root,style,matrix:occurrenceWorldMatrix(transform,context.basePoint),context,role:'occurrence'}));
  if(rows.length===before){
   rows.push({entity:root,root,style:resolveEntityStyle(root,document),matrix:identityAffine(),context:null,role:'unresolved-insert'});
   if(!issues.some(x=>x.rootEntityId===root.id))issues.push({rootEntityId:root.id,entityId:root.id,block:root.attributes?.blockName,reason:'empty-block',instancePath:[]});
  }
 }
 return {rows,roots,issues};
}
