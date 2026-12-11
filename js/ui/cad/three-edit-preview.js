import {buildCadScene} from '../../renderer/cad-scene-builder.js';
import {axisRotationAffine} from '../../../geometry/cad/axis-rotation.js';

export function createThreeEditPreview(renderer){
  let group=null;
  function clear(){
    if(!group)return;
    renderer.removeOverlayGroup(group);
    group.traverse(o=>{o.geometry?.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m?.dispose();});
    group=null;renderer.renderNow();
  }
  function show(renderModel,ids,intent){
    clear();
    if(intent.kind==='delete')return;
    const THREE=renderer.getThree(),selected=new Set(ids);
    const primitives=renderModel.primitives.filter(p=>selected.has(p.sourceEntityId)&&!['TEXT','MTEXT','ATTRIB','DIMENSION'].includes(p.type));
    if(!primitives.length)return;
    group=buildCadScene({...renderModel,primitives},THREE,{labelsVisible:false});
    group.traverse(o=>{
      if(!o.material)return;
      for(const m of Array.isArray(o.material)?o.material:[o.material]){m.transparent=true;m.opacity=.45;m.depthWrite=false;m.color?.set(0x38bdf8);}
      o.raycast=()=>{};
    });
    if(intent.kind==='rotate'){
      const a=axisRotationAffine(intent.pivot,intent.axis,intent.angle);
      group.matrix.set(...a,0,0,0,1);group.matrixAutoUpdate=false;
    }else group.position.set(intent.delta.x,intent.delta.y,intent.delta.z);
    renderer.addOverlayGroup(group,{cadOnly:true});renderer.renderNow();
  }
  return {show,clear};
}
