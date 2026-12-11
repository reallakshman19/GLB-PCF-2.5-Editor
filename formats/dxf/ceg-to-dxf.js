/*
 * formats/dxf/ceg-to-dxf.js
 *
 * Serializes a Canonical Edit Graph back to a DXF string.
 * Generated engineering conversion; native CAD Save owns source resources.
 * Component types covered: LINE/PIPE, ARC, BLOCK_COMPONENT,
 * ANNOTATION, PROXY_DXF_ENTITY, and any unknown type.
 */

/**
 * Convert a CEG to a DXF file string.
 *
 * @param {Object} graph Canonical Edit Graph.
 * @returns {string} DXF file contents.
 */
import {networkMapping} from './connected-network-occurrence.js';
import {appendOccurrenceBlock} from './engineering-occurrence-blocks.js';
import {physicalDxfMesh,wantsPhysicalDxfMesh,appendDxfMesh} from './engineering-mesh-export.js';
import {appendNativeArc,appendNativeGuide,appendNativeLine,finitePoint} from './ceg-native-entities.js';
import {TextWriter} from './writer/entity-writers/text-writer.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
export function cegToDxf(graph,{engineering=false,policy={},warnings=[],metrics=null,occurrenceBlocks=new Map(),writtenOccurrences=[],connectedNetworkBlock=false}={}) {
  policy=normalizeRuntimeSettings(policy);
  const lines = [],blocks=[];
  lines.push('0','SECTION','2','HEADER','9','$ACADVER','1','AC1027','9','$INSUNITS','70','4','0','ENDSEC');
  lines.push('0', 'SECTION', '2', 'ENTITIES');
  const entityStart=lines.length;

  for (const compId of Object.keys(graph.components)) {
    const comp    = graph.components[compId];
    const anchors = graph.anchors;
    const layer   = String(comp.layerId || '0').replace(/[\r\n]/g,' ');
    const warn=message=>warnings.push(comp.id+': '+message);

    const start=lines.length,block=occurrenceBlocks.get(compId);
    try{
    if(wantsPhysicalDxfMesh(comp,policy)){
      const mesh=physicalDxfMesh(comp,graph,policy);
      if(mesh){appendDxfMesh(lines,mesh,layer);if(metrics)metrics.meshes++;if(mesh.warning)warnings.push(comp.id+': '+mesh.warning);continue;}
      warnings.push(comp.id+': physical mesh unresolved; retained available centerline or point representation');
      if(metrics)metrics.unresolved++;
    }
    switch (comp.type) {
      case 'DERIVED-SOLID': {
        const origin=(comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role==='ORIGIN')?.point;
        if(origin)lines.push('0','POINT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z));
        break;
      }
      case 'LINE':
      case 'PIPE':
      case 'NOZZLE':
      case 'EQUIPMENT-SHELL': {
        const [a1Id, a2Id] = comp.anchorIds || [];
        const a1 = anchors[a1Id]; const a2 = anchors[a2Id];
        if (!a1 || !a2) break;
        if(!appendNativeLine(lines,a1.point,a2.point,layer))warn('Invalid line coordinates; omitted');
        break;
      }
      case 'ARC': {
        if(!appendNativeArc(lines,comp,anchors,layer,warn)){
          const pts=(comp.anchorIds||[]).map(id=>anchors[id]?.point).filter(finitePoint);
          if(!appendNativeGuide(lines,pts,layer)&&metrics)metrics.omitted=(metrics.omitted||0)+1;
        }
        break;
      }
      case 'GUIDE': {
        const pts=(comp.anchorIds||[]).map(id=>anchors[id]?.point).filter(finitePoint);
        if(!appendNativeGuide(lines,pts,layer,comp.derived?.closed===true)){warn('Guide has insufficient valid points');if(metrics)metrics.omitted=(metrics.omitted||0)+1;}
        else if(!['LINE','POLYLINE','3DPOLYLINE'].includes(String(comp.attributes?.guideType||'').toUpperCase()))warn('Guide exported as 3D control/fit polygon, not an exact spline');
        break;
      }
      case 'CHECK-VALVE':
      case 'CONTROL-VALVE':
      case 'SAFETY-VALVE':
      case 'EQUAL-TEE':
      case 'REDUCING-TEE':
      case 'REDUCER-CONCENTRIC':
      case 'REDUCER-ECCENTRIC':
      case 'CONCENTRIC-REDUCER':
      case 'ECCENTRIC-REDUCER':
      case 'VALVE':
      case 'GASKET':
      case 'OLET':
      case 'LINE_BLANK':
      case 'BLIND-FLANGE':
      case 'FLANGE':
      case 'TEE':
      case 'REDUCER':
      case 'ELBOW':
      case 'BEND':
      case 'SUPPORT': {
        // Engineering conversion uses actual XYZ anchor positions, not
        // fabricated XY circles or unsupported text at the origin.
        const role = name => (comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role===name)?.point;
        const a=role('EP1'),b=role('EP2'),center=role('CP')||((a&&b)?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2}:null);
        const branch=role('BRANCH_OUT'),origin=role('SUPPORT_ORIGIN')||role('ORIGIN')||center||a||b;
        const line=(p,q)=>lines.push('0','LINE','8',layer,'10',fmt(p.x),'20',fmt(p.y),'30',fmt(p.z),'11',fmt(q.x),'21',fmt(q.y),'31',fmt(q.z));
        if(a&&b){if((comp.type==='ELBOW'||comp.type==='BEND')&&center){line(a,center);line(center,b);}else line(a,b);}
        if(center&&branch)line(center,branch);
        if(origin){
          lines.push('0','POINT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z));
          const text=String(comp.attributes?.['SUPPORT-NAME']||comp.attributes?.NAME||comp.type).replace(/[\r\n]/g,' ');
          lines.push('0','TEXT','8',layer,'10',fmt(origin.x),'20',fmt(origin.y),'30',fmt(origin.z),'40','10','1',text);
        }
        break;
      }
      case 'BLOCK_COMPONENT': {
        const a=(comp.anchorIds||[]).map(id=>anchors[id]).find(a=>a?.role==='ORIGIN')||anchors[comp.anchorIds?.[0]];
        // CEG does not own a native BLOCK definition or INSERT transform.
        // Keep the actual location, not a dangling INSERT or fabricated shape.
        warn('Block definition/transform not available in CEG; use native CAD Save for block fidelity; retained insertion point');
        if(finitePoint(a?.point))lines.push('0','POINT','8',layer,'10',fmt(a.point.x),'20',fmt(a.point.y),'30',fmt(a.point.z));
        else if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        break;
      }
      case 'ANNOTATION': {
        const [aId] = comp.anchorIds || [];
        const a = anchors[aId];
        if (!a) break;
        const height=Number(comp.attributes?.dxfTextHeight??comp.attributes?.height);
        if(!finitePoint(a.point)||!(height>0&&Number.isFinite(height))){
          warn('Annotation height or position unresolved; retained available insertion point');
          if(finitePoint(a.point))lines.push('0','POINT','8',layer,'10',fmt(a.point.x),'20',fmt(a.point.y),'30',fmt(a.point.z));
          else if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        }else TextWriter.write({layerId:layer,geometry:{insertionPoint:a.point},attributes:{height,text:comp.attributes?.text,rotation:comp.attributes?.dxfTextRotation}},lines);
        break;
      }
      case 'PROXY_DXF_ENTITY':
      default:
        if(metrics)metrics.omitted=(metrics.omitted||0)+1;
        warn('No native DXF representation for '+comp.type+'; use native Save or Save project to retain source');
        break;
    }
    }finally{if(block&&appendOccurrenceBlock(lines,start,blocks,block,layer))writtenOccurrences.push([compId,block]);}
  }
  if(connectedNetworkBlock&&appendOccurrenceBlock(lines,entityStart,blocks,networkMapping[1],'0'))writtenOccurrences.push([...networkMapping]);
  if(blocks.length)lines.splice(14,0,'0','SECTION','2','BLOCKS',...blocks,'0','ENDSEC');

  lines.push('0','ENDSEC','0','EOF','');
  return lines.join('\n');
}

function fmt(num) { return String(num); }
