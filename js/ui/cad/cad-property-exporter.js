import {isMeshEntity,meshTopology,meshMetrics} from '../../../geometry/cad/native-mesh.js';
import {sectionPropertyReport} from '../../../core/geometry/cad-section-properties.js';
import {collectOccurrences,occurrenceIdentity} from '../../../formats/dxf/render/dxf-occurrence.js';
import {occurrenceMetrics} from '../../../core/geometry/cad-occurrence-metrics.js';
import { nativeMeasurementUnits } from '../../../formats/dxf/native-units.js';
import { computeEntityAreaAndPerimeter } from '../../../core/geometry/cad-area-math.js';
/**
 * js/ui/cad/cad-property-exporter.js
 *
 * Generates structured tabular data from CAD entities and provides
 * one-click exports to CSV, JSON, and system clipboard.
 */

import { computeEntityLength, computeEntityArea } from './cad-inspector-adapter.js';

function escCsv(val) {
  if (val == null) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function roundNum(n, decimals = 3) {
  if (n == null || !Number.isFinite(Number(n))) return '';
  return Number(n).toFixed(decimals);
}

export function buildEntityPropertyRecord(entity, cadDoc = null, suppliedMetrics=null) {
  if (!entity || entity.state?.deleted) return null;
  const g = entity.geometry || {};
  const a = entity.attributes || {};
  const s = entity.style || {};

  const handle = entity.handle || (entity.id ? String(entity.id).replace(/^.*:handle:/, '') : '—');
  const type = String(entity.type || 'UNKNOWN').toUpperCase();
  const layer = entity.layerId || entity.layer || '0';
  const color = s.colorIndex != null ? String(s.colorIndex) : (s.colorMode || 'BYLAYER');

  const metrics = suppliedMetrics?null:computeEntityAreaAndPerimeter(entity);
  const length = suppliedMetrics?suppliedMetrics.length:computeEntityLength(entity,metrics);
  const area = suppliedMetrics?suppliedMetrics.area:computeEntityArea(entity,metrics);

  const verts = !isMeshEntity(entity)&&Array.isArray(g.vertices) ? g.vertices : [];
  const startPt = g.start || ((type === 'LEADER' || type === 'LWPOLYLINE' || type === 'POLYLINE') && verts.length ? verts[0] : null) || g.insertionPoint || g.point || null;
  const endPt = g.end || ((type === 'LEADER' || type === 'LWPOLYLINE' || type === 'POLYLINE') && verts.length >= 2 ? verts[verts.length - 1] : null);
  const majorRadius = type === 'ELLIPSE' && g.majorAxis
    ? Math.hypot(g.majorAxis.x??0,g.majorAxis.y??0,g.majorAxis.z??0)
    : null;
  const radiusVal = g.radius ?? majorRadius;
  const angleVal = type === 'LINE' && g.start && g.end
    ? (Math.atan2((g.end.y || 0) - (g.start.y || 0), (g.end.x || 0) - (g.start.x || 0)) * 180) / Math.PI
    : type === 'ELLIPSE' && g.majorAxis
      ? (Math.atan2(g.majorAxis.y || 0, g.majorAxis.x ?? 1) * 180) / Math.PI
      : type === 'HATCH'
        ? (a.angle ?? null)
        : type === 'INSERT'
          ? (g.rotation ?? null)
          : type === 'ARC'
            ? (g.startAngle ?? null)
            : null;
  const scaleVal = type === 'HATCH'
    ? roundNum(a.scale, 3)
    : type === 'ELLIPSE'
      ? roundNum(g.ratio, 3)
      : type === 'INSERT' && g.scale
        ? roundNum(g.scale.x ?? 1, 3)
        : '';
  const patternOrBlock = type === 'HATCH'
    ? String(a.patternName || (a.isSolid ? 'SOLID' : 'ANSI31'))
    : type === 'INSERT'
      ? String(a.blockName || '')
      : type === 'DIMENSION'
        ? `DIM_${(a.dimType ?? 0) & 7}`
        : '';

  const mesh=isMeshEntity(entity)?(suppliedMetrics?.mesh||meshMetrics(meshTopology(entity))):null;
  return {
    meshVertexCount:mesh?.vertexCount??'',meshFaceCount:mesh?.faceCount??'',meshEdgeCount:mesh?.edgeCount??'',meshBoundaryLength:mesh?.boundaryLength??'',meshEdgeLength:mesh?.edgeLength??'',meshClosed:mesh?.closed??'',meshIssues:mesh?mesh.issues.join('; '):'',
    handle,
    type,
    layer,
    color,
    startX: roundNum(startPt?.x),
    startY: roundNum(startPt?.y),
    startZ: roundNum(startPt?.z),
    endX: roundNum(endPt?.x),
    endY: roundNum(endPt?.y),
    endZ: roundNum(endPt?.z),
    centerX: roundNum(g.center?.x),
    centerY: roundNum(g.center?.y),
    radius: roundNum(radiusVal),
    length: mesh&&!mesh.issues.length&&mesh.faceCount?roundNum(mesh.boundaryLength):length > 0 ? roundNum(length) : '',
    area: area > 0 ? roundNum(area) : '',
    text: a.text || a.rawText || '',
    patternOrBlock,
    angle: roundNum(angleVal, 2),
    scale: scaleVal,
    direction:g.direction?JSON.stringify(g.direction):'',
    faceCorners:g.points?JSON.stringify(g.points):'',invisibleEdges:type==='3DFACE'?(a.invisibleEdges??0):'',
    centerZ:roundNum(g.center?.z),unit:nativeMeasurementUnits(cadDoc).unit,
    measurementMethod:['RAY','XLINE'].includes(type)?'unbounded-construction-line':mesh?(mesh.issues.length?'mesh-incomplete':mesh.method):['SPLINE','HATCH','3DFACE','TRACE','SOLID'].includes(type)?(metrics?.method||'unavailable'):'',
  };
}

/** One inventory for CSV, JSON, clipboard and Inspector; root and leaf counts stay separate. */
export function buildPropertyInventory(entities=[],cadDoc=null){
 const {rows,roots,issues}=collectOccurrences(entities,cadDoc);
 const entries=rows.map(row=>{
  const {entity,root,style,matrix,context,role}=row;
  const native=computeEntityAreaAndPerimeter(entity),nativeValues={length:computeEntityLength(entity,native),area:computeEntityArea(entity,native),mesh:native?.mesh};
  const base=buildEntityPropertyRecord(entity,cadDoc,nativeValues);
  if(isMeshEntity(entity)||['SPLINE','HATCH','3DFACE','TRACE','SOLID'].includes(entity.type))base.measurementMethod=native?.method||'unavailable';
  let {length,area}=nativeValues,record=base;
  if(context){
   const m=occurrenceMetrics(entity,matrix,cadDoc),g=m.geometry;
   // Preserve source type/handle and report actual world geometry and effective layer.
   const projected=buildEntityPropertyRecord({...entity,type:m.worldType,layerId:style.layerName,geometry:g},cadDoc,m);
   length=m.length;area=m.area;
   record={...base,...projected,type:entity.type,worldType:m.worldType,layer:style.layerName,color:base.color,
    length:length==null?'':roundNum(length),area:area==null?'':roundNum(area),
    angle:['LINE','ELLIPSE'].includes(m.worldType)?projected.angle:'',scale:m.worldType==='ELLIPSE'?projected.scale:'',
    measurementMethod:m.method};
  }
  const identity=entity.id?occurrenceIdentity(entity,context):null;
  record={...record,rootHandle:root.handle||'',rootEntityId:root.id||'',leafEntityId:entity.id||'',
   occurrenceId:identity?.id||'',instancePath:JSON.stringify(context?.instancePath||[]),rowRole:role,worldType:record.worldType||entity.type,
   sourceLayer:entity.layerId||'0',effectiveColor:style?.colorHex||'',effectiveLineType:style?.lineType||'',visible:style?.visible??true};
  return {record,length,area};
 });
 return {entries,roots,issues};
}
export function buildScheduleSummary(entities = [], cadDoc = null, inventory=null) {
  const {entries,roots,issues}=inventory||buildPropertyInventory(entities,cadDoc);
  const byType = {};
  const byLayer = {};
  let totalLength=0,totalArea=0;
  const {unit,mmPerUnit}=nativeMeasurementUnits(cadDoc);

  const rootByType={},blockReferences={};
  for(const root of roots){rootByType[root.type]=(rootByType[root.type]||0)+1;if(root.type==='INSERT'){const name=root.attributes?.blockName||'';blockReferences[name]=(blockReferences[name]||0)+Math.max(1,root.attributes?.rows??root.attributes?.rowCount??1)*Math.max(1,root.attributes?.columns??root.attributes?.columnCount??1);}}
  for (const {record,length,area} of entries) {
    const type = record.type;
    const layer = record.layer;
    byType[type] = (byType[type] || 0) + 1;
    byLayer[layer] = (byLayer[layer] || 0) + 1;
    totalLength += length??0;
    totalArea += area??0;
  }

  return {
    totalEntities: entries.length,sourceEntityCount:roots.length,rootByType,blockReferences,
    occurrenceCount:entries.filter(x=>x.record.rowRole==='occurrence').length,issues,
    unit,totalLength,totalArea,
    totalLengthMm:mmPerUnit==null?null:totalLength*mmPerUnit,
    totalAreaMm2:mmPerUnit==null?null:totalArea*mmPerUnit**2,
    byType,
    byLayer,
  };
}

export function entitiesToCsvString(entities = [], cadDoc = null) {
  const {entries}=buildPropertyInventory(entities,cadDoc);
  const headers = [
    'Handle', 'Type', 'Layer', 'Color',
    'Start_X', 'Start_Y', 'Start_Z',
    'End_X', 'End_Y', 'End_Z',
    'Center_X', 'Center_Y', 'Radius',
    'Length', 'Area', 'Text',
    'Pattern_Or_Block', 'Angle', 'Scale', 'Center_Z', 'Drawing_Unit', 'Measurement_Method',
    'Root_Handle','Root_Entity_ID','Leaf_Entity_ID','Occurrence_ID','Instance_Path','Row_Role','World_Type','Source_Layer','Effective_Color','Effective_Linetype','Visible','Direction','Face_Corners','Invisible_Edges','Mesh_Vertex_Count','Mesh_Face_Count','Mesh_Edge_Count','Mesh_Boundary_Length','Mesh_Edge_Length','Mesh_Closed','Mesh_Issues',
  ];

  const rows = [headers.join(',')];
  for (const {record:rec} of entries) {
    const values = [
      escCsv(rec.handle),
      escCsv(rec.type),
      escCsv(rec.layer),
      escCsv(rec.color),
      escCsv(rec.startX),
      escCsv(rec.startY),
      escCsv(rec.startZ),
      escCsv(rec.endX),
      escCsv(rec.endY),
      escCsv(rec.endZ),
      escCsv(rec.centerX),
      escCsv(rec.centerY),
      escCsv(rec.radius),
      escCsv(rec.length),
      escCsv(rec.area),
      escCsv(rec.text),
      escCsv(rec.patternOrBlock),
      escCsv(rec.angle),
      escCsv(rec.scale),escCsv(rec.centerZ),escCsv(rec.unit),escCsv(rec.measurementMethod),
      ...['rootHandle','rootEntityId','leafEntityId','occurrenceId','instancePath','rowRole','worldType','sourceLayer','effectiveColor','effectiveLineType','visible','direction','faceCorners','invisibleEdges','meshVertexCount','meshFaceCount','meshEdgeCount','meshBoundaryLength','meshEdgeLength','meshClosed','meshIssues'].map(k=>escCsv(rec[k])),
    ];
    rows.push(values.join(','));
  }

  return rows.join('\r\n');
}

export function entitiesToJsonString(entities = [], cadDoc = null) {
  const inventory=buildPropertyInventory(entities,cadDoc);
  const records=inventory.entries.map(x=>x.record);
  const summary=buildScheduleSummary(entities,cadDoc,inventory);
  return JSON.stringify({ count: records.length, exportedAt: new Date().toISOString(), summary, entities: records }, null, 2);
}

export function downloadBlob(content, filename, mimeType = 'text/plain') {
  if (typeof document === 'undefined' || !document.body || typeof Blob === 'undefined' || typeof URL?.createObjectURL !== 'function') {
    return false;
  }
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      if (a.parentNode) a.parentNode.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    return true;
  } catch (err) {
    console.error('Failed to trigger file download:', err);
    return false;
  }
}

export function exportToCsv(entities, filename = 'cad-properties.csv', cadDoc = null) {
  const csv = entitiesToCsvString(entities,cadDoc);
  downloadBlob(csv, filename, 'text/csv;charset=utf-8;');
  return csv;
}

export function exportToJson(entities, filename = 'cad-properties.json', cadDoc = null) {
  const json = entitiesToJsonString(entities,cadDoc);
  downloadBlob(json, filename, 'application/json');
  return json;
}

export async function copyTableToClipboard(entities, cadDoc = null) {
  const {entries}=buildPropertyInventory(entities,cadDoc);
  const headers = ['Handle', 'Type', 'Layer', 'Length', 'Radius', 'Area', 'Text', 'Drawing_Unit','Root_Handle','Occurrence_ID','Row_Role','World_Type'];
  const rows = [headers.join('\t')];

  for (const {record:rec} of entries) {
    rows.push([rec.handle,rec.type,rec.layer,rec.length,rec.radius,rec.area,rec.text,rec.unit,rec.rootHandle,rec.occurrenceId,rec.rowRole,rec.worldType].join('\t'));
  }

  const tsv = rows.join('\n');
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(tsv);
  }
  return tsv;
}

export function buildSectionPropertyReport(entities,doc,options={}){return sectionPropertyReport(entities,doc,options);}
export function sectionReportRows(report){
 const p=report.properties,u=report.unit,rows=[['Method',report.method,''],['Drawing unit',u,''],['Physical scale',report.mmPerUnit,'mm/drawing unit'],['Unit basis',report.unitBasis,''],['Density',report.densityKgM3,'kg/m³'],['Contour count',report.contourCount,''],['Hole count',report.holeCount,''],['Source entity IDs',JSON.stringify(report.sourceEntityIds),'']];
 if(report.occurrenceLineage)rows.push(['Occurrence lineage',JSON.stringify(report.occurrenceLineage),''],['Excluded annotation occurrences',JSON.stringify(report.excludedAnnotationOccurrences),'']);
 if(!p)return [...rows,['Section area',null,u+'²'],['Diagnostics',report.issues.map(x=>x.code).join('; '),'']];
 rows.push(['Area',p.area,u+'²'],['Perimeter',p.perimeter,u],['Centroid X',p.centroid.x,u],['Centroid Y',p.centroid.y,u],['Width',p.width,u],['Height',p.height,u],['Ixx',p.Ixx,u+'⁴'],['Iyy',p.Iyy,u+'⁴'],['Ixy',p.Ixy,u+'⁴'],['Polar area moment',p.polarMoment,u+'⁴'],['Principal angle (major inertia axis)',p.principalAngleDeg,'deg'],['Principal Imax',p.principalImax,u+'⁴'],['Principal Imin',p.principalImin,u+'⁴']);
 for(const [name,a] of Object.entries(p.axes))rows.push([name+' elastic modulus -',a.elasticNegative,u+'³'],[name+' elastic modulus +',a.elasticPositive,u+'³'],[name+' plastic modulus',a.plasticModulus,u+'³'],[name+' plastic neutral axis offset',a.plasticNeutralAxisOffset,u],[name+' radius of gyration',a.radiusOfGyration,u]);
 if(report.physical){const m=report.physical;rows.push(['Physical area',m.areaMm2,'mm²'],['Physical perimeter',m.perimeterMm,'mm'],['Physical centroid X',m.centroidMm.x,'mm'],['Physical centroid Y',m.centroidMm.y,'mm'],['Physical width',m.widthMm,'mm'],['Physical height',m.heightMm,'mm'],['Physical Ixx',m.IxxMm4,'mm⁴'],['Physical Iyy',m.IyyMm4,'mm⁴'],['Physical Ixy',m.IxyMm4,'mm⁴'],['Physical principal Imax',m.principalImaxMm4,'mm⁴'],['Physical principal Imin',m.principalIminMm4,'mm⁴'],['Mass per metre',m.massKgPerM,'kg/m']);for(const [name,a] of Object.entries(m.axes))rows.push([name+' physical elastic modulus -',a.elasticNegative,'mm³'],[name+' physical elastic modulus +',a.elasticPositive,'mm³'],[name+' physical plastic modulus',a.plasticModulus,'mm³'],[name+' physical plastic neutral axis offset',a.plasticNeutralAxisOffset,'mm'],[name+' physical radius of gyration',a.radiusOfGyration,'mm']);}return rows;
}
export function sectionPropertiesToCsv(report){return [['Property','Value','Unit'],...sectionReportRows(report)].map(r=>r.map(escCsv).join(',')).join('\r\n');}
export function exportSectionProperties(report,format='csv'){const json=format==='json',content=json?JSON.stringify(report,null,2):sectionPropertiesToCsv(report);return {content,downloadInitiated:downloadBlob(content,'cad-section-properties.'+(json?'json':'csv'),json?'application/json':'text/csv;charset=utf-8;')};}
