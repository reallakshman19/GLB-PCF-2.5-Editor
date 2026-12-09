import { validateNativeEntity } from '../../../../formats/dxf/writer/dxf-record-writer.js';
import { DxfTableRecord } from '../../../../formats/dxf/model/dxf-table.js';
import { DxfEntity } from '../../../../formats/dxf/model/dxf-entity.js';
import { DxfLayer } from '../../../../formats/dxf/model/dxf-layer.js';

/** Generated resources belong to the source transaction, never to serialization. */
export function addGenerated(document, entity) {
  if (!entity.handle) {
    entity.id = document.id + ':committed:' + document.handles.handseed;
    entity.handle = document.handles.allocate();
  }
  entity.documentId = document.id;
  if(entity.type==='POLYLINE'&&!entity.attributes.subEntities?.length){
    entity.attributes.subEntities=entity.geometry.vertices.map(v=>{
      const handle=document.handles.allocate();v.handle=handle;v.rawTags=[];
      if(!(entity.attributes.flags&8))v.z=0;
      const child=new DxfEntity({id:document.id+':committed:'+handle,handle,type:'VERTEX',ownerHandle:entity.handle,layerId:entity.layerId,space:entity.space,layoutId:entity.layoutId,style:entity.style,geometry:{point:{x:v.x,y:v.y,z:v.z??0},bulge:v.bulge??0,startWidth:v.startWidth??0,endWidth:v.endWidth??0},attributes:{flags:v.flags??0},state:{generated:true,modified:true}});
      child.documentId=document.id;validateNativeEntity(child,document);return child;
    });
    entity.source.seqendHandle=document.handles.allocate();
  }
  validateNativeEntity(entity, document);
  document.addEntity(entity);
}

/**
 * Registers a generated DxfBlock, allocates committed handles for the block, ENDBLK,
 * BLOCK_RECORD, and sub-entities, and validates all nested records before attaching.
 */
export function attachBlockDefinition(document, block) {
  if (!document || !block?.name) return null;
  if (!block.handle) block.handle = document.handles.allocate();
  if (!block.endBlkHandle) block.endBlkHandle = document.handles.allocate();

  // Allocate the BLOCK_RECORD before its owned entities; generated handles are committed once.
  const version=Number(String(document.source?.acadVersion||'').replace('AC',''));
  const brTable=version>=1012?document.tables?.blockRecords:null;
  if(brTable&&!brTable.handle){brTable.handle=block._generatedTableHandle||document.handles.allocate();block._generatedTableHandle=brTable.handle;}
  if(brTable&&!brTable.hasRecord(block.name)){
    const rec=new DxfTableRecord(block.name,{handle:block._blockRecordHandle||document.handles.allocate(),ownerHandle:brTable.handle||null});
    brTable.addRecord(block.name,rec);block._blockRecordHandle=rec.handle;block._addedBlockRecord=rec;
  }
  const owner=block._blockRecordHandle;
  if(owner)block.ownerHandle=owner;
  for(const ent of block.entities||[]){
    if(!ent||ent.state?.deleted)continue;
    if(!ent.handle){ent.id=document.id+':committed:'+document.handles.handseed;ent.handle=document.handles.allocate();}
    ent.documentId=document.id;if(owner)ent.ownerHandle=owner;
    ent.state=ent.state||{};ent.state.generated=true;
    const children=ent.attributes?.attribs||ent.attributes?.subEntities||[];
    for(const [i,child] of children.entries()){
      if(!child.handle){child.id=document.id+':committed:'+document.handles.handseed;child.handle=document.handles.allocate();}
      child.documentId=document.id;child.ownerHandle=ent.handle;
      if(ent.type==='POLYLINE'&&ent.geometry.vertices[i]){
        ent.geometry.vertices[i].handle=child.handle;ent.geometry.vertices[i].rawTags=[];
      }
      validateNativeEntity(child,document);
    }
    if(children.length&&!ent.source.seqendHandle&&!ent.source.seqendRawTags?.length)ent.source.seqendHandle=document.handles.allocate();
    validateNativeEntity(ent,document);
  }
  document.addBlock(block);
  return block;
}

/**
 * Cleanly detaches a command-created DxfBlock and its BLOCK_RECORD entry during Undo.
 */
export function detachBlockDefinition(document, block) {
  if (!document || !block) return;
  const key = String(block.name || '').trim().toUpperCase();
  if (key) document.blocks?.delete?.(key);

  const bIdx = document.blockRecords?.indexOf?.(block) ?? -1;
  if (bIdx >= 0) document.blockRecords.splice(bIdx, 1);

  const remove=e=>{if(e?.id)document.entityIndex?.delete?.(e.id);for(const child of [...(e?.attributes?.attribs||[]),...(e?.attributes?.subEntities||[])])remove(child);};
  for (const ent of block.entities || []) remove(ent);

  const brTable = document.tables?.blockRecords;
  if (block._addedBlockRecord && brTable) {
    brTable.records?.delete?.(key);
    const rIdx = brTable.orderedRecords?.indexOf?.(block._addedBlockRecord) ?? -1;
    if (rIdx >= 0) brTable.orderedRecords.splice(rIdx, 1);
    block._addedBlockRecord = null;
    if(!brTable.orderedRecords.length&&!brTable.source?.headerRawTags?.length)brTable.handle=null;
  }
}

/**
 * Registers a new generated DxfLayer with committed handle allocation.
 */
export function attachLayerDefinition(document, layerOrParams) {
  if (!document) return null;
  const layer = layerOrParams instanceof DxfLayer
    ? layerOrParams
    : new DxfLayer(layerOrParams);
  if (!layer.name || /[\r\n\0]/.test(String(layer.name))) {
    throw new Error('Invalid DXF layer name');
  }
  const version = Number(String(document.source?.acadVersion || '').replace('AC', ''));
  const layerTable = document.tables?.layerTable;
  if (version >= 1012 && layerTable && !layerTable.handle) {
    layerTable.handle = layer._generatedTableHandle || document.handles.allocate();
    layer._generatedTableHandle = layerTable.handle;
  }
  if (!layer.handle) layer.handle = document.handles.allocate();
  if (!layer.ownerHandle && layerTable?.handle) {
    layer.ownerHandle = layerTable.handle;
  }
  document.addLayer(layer);
  return layer;
}

/**
 * Cleanly detaches a command-created DxfLayer during Undo.
 */
export function detachLayerDefinition(document, layer) {
  if (!document || !layer) return;
  const key = String(layer.name || '').trim().toUpperCase();
  if (key) {
    document.tables?.layers?.delete?.(key);
    document.tables?.layerTable?.records?.delete?.(key);
  }
  const lrIdx = document.layerRecords?.indexOf?.(layer) ?? -1;
  if (lrIdx >= 0) document.layerRecords.splice(lrIdx, 1);
  const trIdx = document.tables?.layerTable?.orderedRecords?.indexOf?.(layer) ?? -1;
  if (trIdx >= 0) document.tables.layerTable.orderedRecords.splice(trIdx, 1);
  const layerTable = document.tables?.layerTable;
  if (layerTable && !layerTable.orderedRecords?.length && !layerTable.source?.headerRawTags?.length) {
    layerTable.handle = null;
  }
}
