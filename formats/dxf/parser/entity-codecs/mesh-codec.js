import {DxfEntity} from '../../model/dxf-entity.js';
import {parseCommonFields} from './codec-utils.js';
import {decodeMeshTags} from '../../mesh-tags.js';
export const MeshCodec={type:'MESH',decode(tags,order){return new DxfEntity({...parseCommonFields(tags),type:'MESH',...decodeMeshTags(tags),source:{order,rawTags:tags}});}};
