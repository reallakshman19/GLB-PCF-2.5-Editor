// Physical plate geometry is based only on explicitly authored dimensions,
// signed center elevation offset and plan azimuth. The support tag is not
// evidence of dimensions or restraint capacity.
import {plateDirections} from './physical-frame-transform.js';
const known=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
export function supportPlateProfile(c){
 const g=c.geometry||{},p=g.origin;
 if(c.type!=='SUPPORT'||g.supportProfile!=='RECTANGULAR_PLATE'||!p||![p.x,p.y,p.z].every(Number.isFinite))return null;
 const length=known(g.supportPlateLengthMm),width=known(g.supportPlateWidthMm),thickness=known(g.supportPlateThicknessMm),offset=known(g.supportPlateOffsetMm),azimuth=known(g.supportPlateAzimuthDeg);
 const frame=plateDirections(g);if(!(length>0&&width>0&&thickness>0)||offset===null||!frame)return null;
 const {normal,direction}=frame;return {length,width,thickness,azimuth,normal,direction,center:{x:p.x+normal.x*offset,y:p.y+normal.y*offset,z:p.z+normal.z*offset}};
}
