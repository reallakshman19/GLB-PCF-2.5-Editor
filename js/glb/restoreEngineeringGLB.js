import {readEngineeringProject} from '../../formats/gltf/engineering-glb-project.js';
export async function restoreEngineeringGLB(file,workspace){
 if(!workspace?.restoreProject)return false;
 const embedded=await file.arrayBuffer().then(buffer=>workspace.readGlbProject?workspace.readGlbProject(buffer):readEngineeringProject(buffer)).catch(()=>null);
 if(!embedded)return false;
 if(!globalThis.confirm('Open editable piping and saved reference geometry from GLB?'))return false;
 return workspace.restoreProject(embedded);
}
