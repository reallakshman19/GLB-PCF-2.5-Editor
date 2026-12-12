import {captureCadRenderPublication} from './cad-render-publication.js';
// Reuse stable native primitive identities, falling back for ambiguous IDs and atlas ownership.
const textTypes=new Set(['text','mtext','attrib','attdef']);
export function planCadPrimitiveReconcile(before,after){
 const index=rows=>{const map=new Map();for(const p of rows||[]){if(!p?.id||map.has(p.id)||textTypes.has(p.type))return null;map.set(p.id,p);}return map;};
 const a=index(before),b=index(after);if(!a||!b)return null;
 const remove=[],create=[],keep=[];
 for(const [id,p] of a){const q=b.get(id);if(!q||(p!==q&&JSON.stringify(p)!==JSON.stringify(q)))remove.push(id);else keep.push(id);}
 const retained=new Set(keep);for(const [id,p] of b)if(!retained.has(id))create.push(p);
 return {remove,create,keep,order:[...b.keys()]};
}
export function reconcileCadScene(renderer,renderModel,THREE,buildCadScene){
 const root=renderer._meshGroup.children.find(c=>c.name==='cad-scene-root'),plan=root&&planCadPrimitiveReconcile(renderer._lastCadModel?.primitives,renderModel.primitives);
 if(!plan||root.children.length!==renderer._lastCadModel.primitives.length)return null;
 const byId=new Map(root.children.map(c=>[c.userData?.primitiveId,c]));if(byId.size!==root.children.length||plan.remove.some(id=>!byId.has(id))||plan.keep.some(id=>!byId.has(id)))return null;
 const changed=buildCadScene({primitives:plan.create},THREE,{theme:renderer._theme,labelsVisible:renderer._labelsVisible,textAtlas:renderer._cadTextAtlas});
 if(changed.children.length!==plan.create.length){renderer._disposeObjectTree(changed);return null;}
 renderer._hoverHighlighter?.clear();renderer._highlighter?.clear();
 for(const id of plan.remove){const node=byId.get(id);root.remove(node);renderer._disposeObjectTree(node);byId.delete(id);}
 for(const node of [...changed.children]){root.add(node);byId.set(node.userData.primitiveId,node);}
 const ordering=new Map(plan.order.map((id,i)=>[id,i]));root.children.sort((a,b)=>ordering.get(a.userData.primitiveId)-ordering.get(b.userData.primitiveId));
 renderer._meshIndex.clear();renderer._compIndex.clear();root.traverse(n=>{if(n.userData?.sourceEntityId){renderer._meshIndex.set(n.uuid,n.userData);renderer._compIndex.set(n.userData.sourceEntityId,n.userData);}});
 renderer._lastCadModel=captureCadRenderPublication(renderModel);renderer.updateGrid();if(renderer._selectedEntityIds?.length)renderer._highlighter?.highlightEntityIds(renderer._meshGroup,renderer._selectedEntityIds);renderer.renderNow();return root;
}
