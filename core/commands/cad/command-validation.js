import {requiresAffineOccurrence,validateAffineOccurrence} from './edit-commands/affine-occurrence-wrap.js';
import {transformPolylineCenterline,polylineHasWidth} from '../../../geometry/cad/polyline-affine.js';
import { transformConic, scaleAffine } from '../../../geometry/cad/affine3d.js';
import {validateRemoval} from './native-reference-validation.js';
import {validateEditing} from './edit-commands/edit-validation.js';
/** Validate the entire source operand plan before the first mutation. */
const supported = new Set(['MOVE','ROTATE','SCALE','COPY','MIRROR','ARRAY','CREATE_BLOCK','DELETE','CHANGE_LAYER','CREATE_LAYER','CHANGE_PROPERTIES','MATCH_PROPERTIES','EDIT_TEXT','EDIT_GEOMETRY','GRIP_EDIT','TRIM','EXTEND','OFFSET','FILLET','CHAMFER','EXPLODE','JOIN','BREAK','AUTO_TEE','AUTO_BEND_POLYLINE','ADD_ENTITY','OCR_CONVERT']);
const geometric = new Set(['LINE','RAY','XLINE','POINT','CIRCLE','ARC','ELLIPSE','LWPOLYLINE','POLYLINE','SPLINE','TEXT','MTEXT','ATTRIB','INSERT','DIMENSION','LEADER','HATCH','SOLID','TRACE','3DFACE','MESH']);
function finite(value,seen=new Set()) {
  if(typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite command operand');
  if(value && typeof value === 'object' && !seen.has(value)) {seen.add(value);for(const [key,v] of Object.entries(value))if(!['source','rawTags','stream'].includes(key))finite(v,seen);}
}
export function validateCommand(command, document, context = null) {
  if (!document || document.readOnly) throw new Error('Editable source document required');
  const ctx = context || { plannedLayers: new Set(['0']) };
  if (command.commands) {
    for (const child of command.commands) {
      validateCommand(child, document, ctx);
      if (child?.name === 'CREATE_LAYER') {
        const layerKey = String(child.layerName || child.layer?.name || child.layerParams?.name || '').trim().toUpperCase();
        if (layerKey) ctx.plannedLayers.add(layerKey);
      }
    }
    return;
  }
  if(!supported.has(command.name) && typeof command.validateOperands !== 'function') throw new Error('Unsupported command plan');
  // OCR validates each source group against its exact current basis;
  // invalid groups are retained, not allowed to block unrelated groups.
  if(command.name==='OCR_CONVERT'){command.validateOperands(document);return;}
  const ids = command.entityIds || command.sourceEntityIds || [command.entityId,command.entity1Id,command.entity2Id].filter(Boolean);
  if(new Set(ids).size !== ids.length) throw new Error('Duplicate command operands');
  const entities = ids.map(id => {
    const e=document.getEntity(id);
    const definitionId=command.name==='EDIT_GEOMETRY'?command.updates?.blockDefinitionId:null;
    const definition=definitionId?document.blockRecords.find(b=>b.id===definitionId):null;
    const definitionLine=definition&&['LINE','CIRCLE','ARC','INSERT'].includes(e?.type)&&e.definitionId===definition.id&&definition.entities.includes(e)&&!String(definition.name).startsWith('*');
    if(!e || e.state.deleted || (definitionId?!definitionLine:!document.entities.includes(e))) throw new Error('Missing or non-root source operand: '+id);
    const layer=document.getLayer(e.layerId);
    if(layer?.locked || layer?.frozen) throw new Error('Layer is locked or frozen');
    return e;
  });
  for(const point of [command.basePoint,command.clickPoint,command.pickPoint,command.sidePoint,command.point1,command.point2])if(point && (!Number.isFinite(point.x) || !Number.isFinite(point.y)))throw new Error('Finite source point required');
  for(const key of ['dx','dy','dz','angleDeg','sx','sy','sz','basePoint','newPoint','updates','properties','radius','distance','dist1','dist2','clickPoint','pickPoint','sidePoint','point1','point2']) finite(command[key]);
  if(['MOVE','COPY','ROTATE','SCALE'].includes(command.name)) for(const e of entities) {
    if(!geometric.has(e.type)) throw new Error('Unsupported native transform: '+e.type);
    const n=e.geometry.extrusion || e.attributes.extrusion;
    const conic=['CIRCLE','ARC','ELLIPSE'].includes(e.type);
    const spatialTranslation=['MOVE','COPY'].includes(command.name)&&((e.type==='INSERT'&&!e.attributes?.attribs?.length)||['LINE','SPLINE','3DFACE','MESH'].includes(e.type)||(e.type==='POLYLINE'&&Boolean(e.attributes?.flags&88)));
    if(!conic && !spatialTranslation && !(command.name==='SCALE'&&requiresAffineOccurrence(e,scaleAffine(command.basePoint,command.sx,command.sy,command.sz))) && !['LWPOLYLINE','RAY','XLINE'].includes(e.type) && n && (n.x || n.y || n.z !== 1)) throw new Error('Tilted OCS transform requires a native basis conversion');
    if(command.name==='COPY' && (e.attributes.subEntities?.length || e.attributes.attribs?.length || e.source.rawTags.some(t=>[102,340,350,360].includes(t.code)))) throw new Error('Copy of an owned compound or reference closure is not supported');
    if(command.name==='SCALE') {
      if(command.sx<=0 || command.sy<=0 || command.sz<=0) throw new Error('Scale must be positive');
      const version=Number(String(document.source?.acadVersion||'').replace('AC',''));
      if(conic && version>0 && version<1012 && e.type!=='ELLIPSE' && transformConic(e,scaleAffine(command.basePoint,command.sx,command.sy,command.sz)).type==='ELLIPSE')throw new Error('Legacy DXF requires explicit version conversion for elliptical geometry');
      if(requiresAffineOccurrence(e,scaleAffine(command.basePoint,command.sx,command.sy,command.sz))){validateAffineOccurrence(e,document);}
      else if(e.type==='LWPOLYLINE'){
        const pieces=transformPolylineCenterline(e,scaleAffine(command.basePoint,command.sx,command.sy,command.sz));
        if(pieces.some(p=>p.type==='ELLIPSE')&&version>0&&version<1012)throw Error('Legacy DXF requires explicit version conversion for elliptical geometry');
      }else if(command.sx!==command.sy && (['TEXT','MTEXT','ATTRIB','INSERT','DIMENSION'].includes(e.type) || e.geometry.vertices?.some(v=>v.bulge))) throw new Error('Unsupported nonuniform native curve or annotation scale');
    }
  }
  if (command.name === 'CHANGE_LAYER') {
    const target = document.getLayer(command.targetLayer);
    const key = String(command.targetLayer || '').trim().toUpperCase();
    if (!target) {
      if (!ctx.plannedLayers?.has(key)) throw new Error('Unavailable target layer');
    } else if (target.locked || target.frozen) {
      throw new Error('Unavailable target layer');
    }
  }
  if(command.name==='EDIT_TEXT') {
    if(entities.some(e=>!['TEXT','MTEXT','ATTRIB','DIMENSION'].includes(e.type))) throw new Error('Text entity required');
    if(command.updates.height!=null && command.updates.height<=0) throw new Error('Text height must be positive');
    if(command.updates.styleName) {
      const styleKey = String(command.updates.styleName).trim();
      if (styleKey.toUpperCase() !== 'STANDARD' && !document.tables.textStyles.getRecord?.(styleKey)) {
        throw new Error('Unknown text style');
      }
    }
  }
  if(command.name==='CHANGE_PROPERTIES') {
    const p=command.properties;
    if(p.lineType && !['BYLAYER','BYBLOCK','CONTINUOUS'].includes(p.lineType.toUpperCase()) && !document.tables.lineTypes.hasRecord(p.lineType)) throw new Error('Unknown line type');
    if(p.colorIndex!=null && (!Number.isInteger(p.colorIndex) || p.colorIndex<0 || p.colorIndex>256)) throw new Error('Invalid indexed color');
    if(p.trueColor!=null && (!Number.isInteger(p.trueColor) || p.trueColor<0 || p.trueColor>0xffffff)) throw new Error('Invalid true color');
    if(p.lineWeight!=null && (!Number.isInteger(p.lineWeight) || p.lineWeight< -3 || p.lineWeight>211)) throw new Error('Invalid line weight');
  }
  if(command.name==='GRIP_EDIT') {
    const e=entities[0],g=e.geometry,k=command.gripKey;
    const valid=e.type==='LINE' ? [0,1,'start','end'].includes(k) : ['CIRCLE','ARC'].includes(e.type) ? ['center','radius',0,1,2,3,4].includes(k) : ['LWPOLYLINE','POLYLINE'].includes(e.type) ? Number.isInteger(Number(k)) && Number(k)>=0 && Number(k)<g.vertices.length : ['POINT','TEXT','MTEXT','INSERT'].includes(e.type);
    if(!valid)throw new Error('Unsupported native grip');
    if(g.vertices && !(e.attributes.flags&8) && command.newPoint.z!=null && command.newPoint.z!==(g.elevation ?? g.vertices[0].z ?? 0))throw new Error('2D grip must retain native elevation');
    if(!Number.isFinite(command.newPoint.x) || !Number.isFinite(command.newPoint.y))throw new Error('Finite grip coordinates required');
  }
  if(['TRIM','EXTEND','OFFSET','FILLET','EXPLODE','JOIN','BREAK','AUTO_TEE','AUTO_BEND_POLYLINE'].includes(command.name))validateEditing(command,entities,document);
  if(['DELETE','JOIN','EXPLODE'].includes(command.name))validateRemoval(document,entities);
  command.validateOperands?.(document,entities);
}

export function validateResult(changeSet,document) {for(const id of changeSet.affectedIds){const e=document.entityIndex.get(id);if(e){finite(e.geometry);finite(e.style);}}}
