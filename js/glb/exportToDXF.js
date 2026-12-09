import {serializeEngineeringExport} from '../../formats/engineering/export-snapshot.js';
function download(result,filename){
 const url=URL.createObjectURL(new Blob([result.text],{type:result.mime})),a=document.createElement('a');
 a.href=url;a.download=filename||result.filename;document.body.append(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
 import('../capabilities/capability-registry.js').then(({capabilities})=>capabilities.ready('dxf-export')).catch(()=>{});
 return result;
}
// Compatibility entry points use the same generated conversion contract.
export function exportCegToDXF(graph,filename='scene-ceg.dxf'){return download(serializeEngineeringExport('dxf',{sourceGraph:graph}),filename);}
export function exportToDXF(components,filename='scene.dxf'){return download(serializeEngineeringExport('dxf',{sourceComponents:components}),filename);}
