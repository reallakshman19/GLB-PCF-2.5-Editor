import {DxfEntity} from '../../model/dxf-entity.js';
import {parseCommonFields,parseNumber} from './codec-utils.js';
function make(type){return {type,decode(tags,order){
 const common=parseCommonFields(tags),point=c=>({x:parseNumber(tags.find(t=>t.code===c)?.value),y:parseNumber(tags.find(t=>t.code===c+10)?.value),z:parseNumber(tags.find(t=>t.code===c+20)?.value)});
 return new DxfEntity({...common,type,geometry:{point:point(10),direction:point(11)},source:{order,rawTags:tags}});
}};}
export const RayCodec=make('RAY'),XlineCodec=make('XLINE');
