// Reuse the native DXF circle/OCS authority, not an independent XY redraw.
import {componentArc} from '../formats/dxf/ceg-native-entities.js';
import {ocsAffine,affinePoint} from './cad/affine3d.js';
export function sampleEngineeringArc(g,segments){
 const anchors={a:{role:'EP1',point:g.ep1},c:{role:'CP',point:g.cp||g.center||g.origin},b:{role:'EP2',point:g.ep2}};
 const arc=componentArc({anchorIds:['a','c','b'],derived:g},anchors);
 if(!arc||!Number.isInteger(segments)||segments<1)return [];
 const {center,radius,extrusion,startAngle,endAngle}=arc.geometry,plane=ocsAffine(extrusion),start=startAngle*Math.PI/180;
 const sweep=g.closed?2*Math.PI:((endAngle-startAngle+360)%360)*Math.PI/180;
 if(!(sweep>0))return [];
 return Array.from({length:segments+1},(_,i)=>{
  const t=start+sweep*i/segments;
  return affinePoint({x:center.x+radius*Math.cos(t),y:center.y+radius*Math.sin(t),z:center.z},plane);
 });
}
