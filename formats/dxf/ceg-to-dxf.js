/*
 * formats/dxf/ceg-to-dxf.js
 *
 * Serializes a Canonical Edit Graph back to a DXF string.
 * Only ENTITIES section is emitted (no HEADER/TABLES/BLOCKS).
 * Component types covered: LINE/PIPE, ARC, BLOCK_COMPONENT,
 * ANNOTATION, PROXY_DXF_ENTITY, and any unknown type.
 */

/**
 * Convert a CEG to a DXF file string.
 *
 * @param {Object} graph Canonical Edit Graph.
 * @returns {string} DXF file contents.
 */
import {physicalDxfMesh,wantsPhysicalDxfMesh,appendDxfMesh} from './engineering-mesh-export.js';
import {normalizeRuntimeSettings} from '../../core/engineering/runtime-settings.js';
export function cegToDxf(graph,{engineering=false,policy={},warnings=[],metrics=null}={}) {
  policy=normalizeRuntimeSettings(policy);
  const lines = [];
  if(engineering||Object.values(graph.components).some(c=>c.type==='DERIVED-SOLID')||policy.exportDxfFittingMeshes||policy.exportDxfPipeMeshes)lines.push('0','SECTION','2','HEADER','9','$ACADVER','1','AC1027','9','$INSUNITS','70','4','0','ENDSEC');
  lines.push('0', 'SECTION', '2', 'ENTITIES');

  for (const compId of Object.keys(graph.components)) {
    const comp    = graph.components[compId];
    const anchors = graph.anchors;
    const layer   = comp.layerId || '0';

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
      case 'PIPE': {
        const [a1Id, a2Id] = comp.anchorIds || [];
        const a1 = anchors[a1Id]; const a2 = anchors[a2Id];
        if (!a1 || !a2) break;
        lines.push('0','LINE','8',layer,
          '10', fmt(a1.point.x), '20', fmt(a1.point.y), '30', fmt(a1.point.z),
          '11', fmt(a2.point.x), '21', fmt(a2.point.y), '31', fmt(a2.point.z));
        break;
      }
      case 'ARC': {
        const [ep1Id, cpId, ep2Id] = comp.anchorIds || [];
        const ep1 = anchors[ep1Id]; const cp = anchors[cpId]; const ep2 = anchors[ep2Id];
        if (!ep1 || !cp || !ep2) break;
        const radius     = comp.derived?.radius || dist2D(cp.point, ep1.point);
        const startAngle = angleDeg(cp.point, ep1.point);
        const endAngle   = angleDeg(cp.point, ep2.point);
        lines.push('0','ARC','8',layer,
          '10', fmt(cp.point.x), '20', fmt(cp.point.y), '30', fmt(cp.point.z),
          '40', fmt(radius), '50', fmt(startAngle), '51', fmt(endAngle));
        break;
      }
      case 'GUIDE': {
        const pts=(comp.anchorIds||[]).map(id=>anchors[id]?.point).filter(p=>p&&[p.x,p.y,p.z].every(Number.isFinite));
        for(let i=1;i<pts.length;i++){const a=pts[i-1],b=pts[i];lines.push('0','LINE','8',layer,'10',fmt(a.x),'20',fmt(a.y),'30',fmt(a.z),'11',fmt(b.x),'21',fmt(b.y),'31',fmt(b.z));}break;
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
        const [aId] = comp.anchorIds || [];
        const a = anchors[aId];
        if (!a) break;
        const blockName = comp.attributes?.blockName || comp.type;
        lines.push('0','INSERT','8',layer,'2',blockName,
          '10', fmt(a.point.x), '20', fmt(a.point.y), '30', fmt(a.point.z));
        break;
      }
      case 'ANNOTATION': {
        const [aId] = comp.anchorIds || [];
        const a = anchors[aId];
        if (!a) break;
        lines.push('0','TEXT','8',layer,
          '10', fmt(a.point.x), '20', fmt(a.point.y), '30', fmt(a.point.z),
          '1', String(comp.attributes?.text || ''));
        break;
      }
      case 'PROXY_DXF_ENTITY':
        lines.push('0','TEXT','8',layer,'10','0','20','0','30','0','1',`PROXY:${comp.id}`);
        break;
      default:
        if(engineering){if(metrics)metrics.omitted=(metrics.omitted||0)+1;warnings.push(comp.id+': no native DXF representation for '+comp.type+'; use Save project to retain source');break;}
        lines.push('0','TEXT','8',layer,'10','0','20','0','30','0','1',`UNSUPPORTED:${comp.id}`);
        break;
    }
  }

  lines.push('0','ENDSEC','0','EOF','');
  return lines.join('\n');
}

function dist2D(a, b) {
  const dx = (a.x || 0) - (b.x || 0);
  const dy = (a.y || 0) - (b.y || 0);
  return Math.sqrt(dx * dx + dy * dy);
}

function angleDeg(center, point) {
  let a = Math.atan2((point.y || 0) - (center.y || 0), (point.x || 0) - (center.x || 0)) * (180 / Math.PI);
  if (a < 0) a += 360;
  return a;
}

function fmt(num) {
  const n = Number(num) || 0;
  return n.toFixed(6).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
