import {pushTag,writeCommonEntityTags} from './writer-utils.js';
function make(type){return {type,write(e,lines){
 pushTag(lines,0,type);writeCommonEntityTags(e,lines);
 for(const [c,p] of [[10,e.geometry.point],[11,e.geometry.direction]])for(const [axis,i] of [['x',0],['y',10],['z',20]]){const v=p[axis]??0;if(!Number.isFinite(v))throw Error('Invalid construction line coordinate');pushTag(lines,c+i,String(v));}
}};}
export const RayWriter=make('RAY'),XlineWriter=make('XLINE');
