import {buildCadScene} from '../../renderer/cad-scene-builder.js';
import {axisRotationAffine} from '../../../geometry/cad/axis-rotation.js';

export function createThreeEditPreview(renderer){
  let group=null,source=null,key=null,revision=null;
  function clear(){
    if(!group)return;
    renderer.removeOverlayGroup(group);
    group.traverse(o=>{o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m?.dispose();});
    group.userData?._ownedTextAtlas?.dispose();group=null;source=null;key=null;revision=null;renderer.invalidatePresentation();
  }
  function show(renderModel,ids,intent){
    if(intent.kind==='delete'){clear();return;}
    const THREE=renderer.getThree(),selected=new Set(ids),nextKey=JSON.stringify([...selected].sort());
    if(!group||source!==renderModel||revision!==renderModel.sourceDocument?.revision||key!==nextKey){
    clear();
    const candidates=renderModel.primitivesByEntityId instanceof Map?[...selected].flatMap(id=>renderModel.primitivesByEntityId.get(id)||[]):renderModel.primitives.filter(p=>selected.has(p.sourceEntityId));
    const primitives=candidates.filter(p=>!['text','mtext','attrib','attdef','dimension'].includes(String(p.type).toLowerCase()));
    if(!primitives.length)return;
    group=buildCadScene({...renderModel,primitives},THREE,{labelsVisible:false});source=renderModel;key=nextKey;revision=renderModel.sourceDocument?.revision;
    group.traverse(o=>{
      if(!o.material)return;
      for(const m of Array.isArray(o.material)?o.material:[o.material]){m.transparent=true;m.opacity=.45;m.depthWrite=false;m.color?.set(0x38bdf8);}
      o.raycast=()=>{};
    });
    renderer.addOverlayGroup(group,{cadOnly:true});
    }
    group.matrixAutoUpdate=true;group.position.set(0,0,0);
    if(intent.kind==='rotate'){
      const a=axisRotationAffine(intent.pivot,intent.axis,intent.angle);
      group.matrix.set(...a,0,0,0,1);group.matrixAutoUpdate=false;
    }else group.position.set(intent.delta.x,intent.delta.y,intent.delta.z);
    renderer.invalidatePresentation();
  }
  return {show,clear};
}
