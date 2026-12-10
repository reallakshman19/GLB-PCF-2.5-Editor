import {DraftPickIndex} from './engineering-draft-pick-index.js';
// Direct ownership of authored component roots. Imported GLB/CAD objects may
// not have this index and continue to use the existing tree lookup.
export function treeHasComponent(root,id){
 let found=false;
 root?.traverse?.(node=>{if(node.userData?.compId===id||node.userData?.id===id)found=true;});
 return found;
}
export class ComponentRootIndex{
 constructor(){this.roots=new Map();this.overview=null;this.draftPick=new DraftPickIndex();}
 add(id,root){if(!root)return;if(!this.roots.has(id))this.roots.set(id,new Set());this.roots.get(id).add(root);}
 remove(id,renderer){
  this.overview?.remove(id);renderer._labelPublication?.remove(id);const roots=this.roots.get(id);
  let removed=0;
  if(roots){
   for(const root of roots){
    this.draftPick.remove(root);root.parent?.remove(root);renderer._disposeObjectTree(root);renderer._meshIndex.delete(root.uuid);removed++;
   }
   this.roots.delete(id);
  }else{
   // Preserve imported/nested component behavior.
   for(const group of [renderer._meshGroup,renderer._symbolGroup,renderer._labelGroup]){
    for(const child of [...(group?.children||[])]){
     if(!treeHasComponent(child,id))continue;
     group.remove(child);renderer._disposeObjectTree(child);removed++;
    }
   }
   for(const [uuid,comp] of renderer._meshIndex)if(comp?.id===id)renderer._meshIndex.delete(uuid);
  }
  for(const child of [...(renderer._previewGroup?.children||[])])if(treeHasComponent(child,id)){renderer._previewGroup.remove(child);renderer._disposeObjectTree(child);removed++;}
  renderer._compIndex.delete(id);
  if(renderer._highlighter?.hasEntityId?.(id))renderer.highlight(null);
  return removed;
 }
 clear(){this.overview?.clear();this.draftPick.clear();this.roots.clear();}
}

export function attachComponentRoots(renderer,comp,domain,mesh){
    renderer._renderDirty=true;
    const symbol = domain.buildSymbol(comp);
    const label = domain.buildLabel(comp);
    if (mesh) {
      renderer._meshGroup.add(mesh);
      renderer._meshIndex.set(mesh.uuid, comp);
      renderer._compIndex.set(comp.id, comp);
    }
    if (symbol) {
      renderer._symbolGroup.add(symbol);
      renderer._meshIndex.set(symbol.uuid, comp);
    }
    if (label) {renderer._labelGroup.add(label);renderer._labelPublication?.add(comp.id,label,comp.type);renderer._compIndex.set(comp.id,comp);}
    for(const root of [mesh,symbol,label])renderer._componentRoots.add(comp.id,root);
    if(domain.name==='piping'){if(renderer._visualProfile==='3d')renderer._componentRoots.overview?.add(comp,mesh,symbol,renderer._engineeringSettings?.get());else{renderer._componentRoots.draftPick.add(mesh);renderer._componentRoots.draftPick.add(symbol);}}
    if(renderer._selectedEntityIds?.includes(comp.id))renderer.highlightEntityIds(renderer._selectedEntityIds);
  }

