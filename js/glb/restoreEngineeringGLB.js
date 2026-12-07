import {readEngineeringProject} from '../../formats/gltf/engineering-glb-project.js';
export async function restoreEngineeringGLB(file,workspace){
 if(!workspace?.restoreProject)return false;
 const embedded=await file.arrayBuffer().then(readEngineeringProject).catch(()=>null);
 if(!embedded)return false;
 if(!globalThis.confirm('Open editable piping and saved PCF/UXML references from GLB? Unassociated external GLB meshes are not part of the editable project.'))return false;
 return workspace.restoreProject(embedded);
}
