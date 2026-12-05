import {pushTag,writeCommonEntityTags} from './writer-utils.js';
import {writeMeshTags} from '../../mesh-tags.js';
export const MeshWriter={type:'MESH',write(entity,lines){pushTag(lines,0,'MESH');writeCommonEntityTags(entity,lines);writeMeshTags(entity.geometry,entity.attributes,(c,v)=>pushTag(lines,c,String(v)));}};
