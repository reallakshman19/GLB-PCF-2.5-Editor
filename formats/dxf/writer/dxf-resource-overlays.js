import { nativeTags } from '../parser/dxf-source-index.js';
import {encodeNativeValue,encodeNativeTagBlock} from './dxf-native-encoding.js';
import { semantic, same, encodeValue } from './dxf-field-overlays.js';

export function resourceOverlays(before, doc, stream, newline, patches, created, createdBlocks = []) {
  if (doc.source.acadVersion!==before.source.acadVersion || doc.source.encoding!==before.source.encoding || doc.source.newline!==before.source.newline) throw new Error('Unsupported implicit source conversion');
  const old=resourceView(before), next=resourceView(doc);
  validateBlockResourceExtension(before,doc,createdBlocks,newline,patches,stream);
  old.header=next.header;old.units=next.units;old.layers=next.layers;
  delete old.blocks;delete next.blocks;
  if(old.tables)delete old.tables.blockRecords;
  if(next.tables)delete next.tables.blockRecords;
  if(!same(old,next))throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
  if(doc.layerRecords.length<before.layerRecords.length)throw new Error('Unsupported layer topology change');
  for(let i=0;i<before.layerRecords.length;i++) {
    const a=before.layerRecords[i], b=doc.layerRecords[i];
    if(!b || a.id!==b.id)throw new Error('Unsupported layer topology change');
    const expected=semantic(a);
    const flags=(b.flags & ~5)|(b.frozen?1:0)|(b.locked?4:0);
    const color=b.off?-Math.abs(b.colorIndex):Math.abs(b.colorIndex);
    for(const [key,code,value,prior] of [['flags',70,flags,a.flags],['colorIndex',62,color,a.off?-Math.abs(a.colorIndex):a.colorIndex],
      ['lineType',6,b.lineType,a.lineType],['lineWeight',370,b.lineWeight,a.lineWeight],['trueColor',420,b.trueColor,a.trueColor]]) {
      if(value!==prior) tagPatch(a.source.rawTags,code,value);
      expected[key]=semantic(b[key]);
    }
    for(const k of ['frozen','locked','off'])expected[k]=b[k];
    if(!same(expected,b))throw new Error('Unsupported layer resource mutation');
  }
  const createdLayers=doc.layerRecords.slice(before.layerRecords.length);
  if(createdLayers.length)emitNewLayers(before,doc,createdLayers,newline,patches,stream);
  const header=before.raw.sectionRecords.find(s=>s.name==='HEADER');
  const vars=new Map();let name;
  for(const t of header?.rawTags || []) {
    if(t.code===9){name=t.value;vars.set(name,[]);}
    else if(name && t.code!==0)vars.get(name).push(t);
  }
  const changes=new Map(doc.header);
  for(const [key,field,code] of [['$INSUNITS','insunits',70],['$MEASUREMENT','measurement',70]]) {
    if(doc.units[field]!==before.units[field])changes.set(key,[{code,value:doc.units[field]}]);
  }
  if(created.length || createdBlocks.length || createdLayers.length)changes.set('$HANDSEED',[{code:5,value:doc.committedHandleSeed ?? doc.handles.handseed}]);
  for(const key of before.header.keys())if(!changes.has(key))throw new Error('Unsupported header deletion');
  for(const [key,value] of changes) {
    if(same(value,before.header.get(key)))continue;
    const tags=vars.get(key), values=Array.isArray(value)?value:[{code:tags?.[0]?.code,value}];
    if(tags) {
      if(tags.length!==values.length)throw new Error('Ambiguous header field structure');
      for(let i=0;i<tags.length;i++) {
        if(values[i].code!==tags[i].code)throw new Error('Header group-code conversion is unsupported');
        patches.push({start:tags[i].valueStart,end:tags[i].valueEnd,bytes:encodeNativeValue(tags[i].code,values[i].value,stream)});
      }
    } else {
      if(values.some(t=>!Number.isInteger(t.code)))throw new Error('New HEADER fields require explicit group codes');
      const text=9+newline+key+newline+values.map(t=>t.code+newline+String(t.value)+newline).join('');
      if(header) {
        const at=header.rawTags.findLast(t=>t.code===0).start;patches.push({start:at,end:at,bytes:encodeNativeTagBlock(text,stream)});
      } else {
        const at=before.raw.tokens[0]?.start || 0;patches.push({start:at,end:at,bytes:encodeNativeTagBlock('0'+newline+'SECTION'+newline+'2'+newline+'HEADER'+newline+text+'0'+newline+'ENDSEC'+newline,stream)});
      }
    }
  }
  function tagPatch(tags,code,value) {
    if(value===null || value===undefined)throw new Error('Unsupported nullable resource removal');
    const found=nativeTags(tags).filter(t=>t.code===code);
    if(found.length>1)throw new Error('Ambiguous resource field');
    if(found.length)patches.push({start:found[0].valueStart,end:found[0].valueEnd,bytes:encodeNativeValue(code,value,stream)});
    else {
      const at=tags.find(t=>t.code>=1000)?.start ?? tags.at(-1).end;
      patches.push({start:at,end:at,bytes:encodeNativeTagBlock(code+newline+String(value)+newline,stream)});
    }
  }
}
function emitNewLayers(before, doc, newLayers, newline, patches, stream) {
  const endTabAt = before.tables?.layerTable?.source?.endTabRawTags?.[0]?.start;
  const version = Number(String(doc.source.acadVersion).replace('AC', ''));
  const modern = Number.isFinite(version) && version >= 1012;
  const emitHandles = modern || before.header.has('$HANDSEED') || before.raw.tokens.some((t) => t.code === 5);
  const rows = [];
  for (const layer of newLayers) {
    if (!layer || layer.source?.rawTags?.length || !layer.name || /[\r\n\0]/.test(String(layer.name))) {
      throw new Error('Unsupported layer topology change');
    }
    if (modern && (!layer.handle || !doc.handles.has(layer.handle))) {
      throw new Error('Modern LAYER record requires a committed handle');
    }
    const flags = (layer.flags & ~5) | (layer.frozen ? 1 : 0) | (layer.locked ? 4 : 0);
    const color = layer.off ? -Math.abs(layer.colorIndex ?? 7) : Math.abs(layer.colorIndex ?? 7);
    rows.push(0 + newline + 'LAYER' + newline);
    if (emitHandles && layer.handle) rows.push(5 + newline + layer.handle + newline);
    if (emitHandles && layer.ownerHandle) rows.push(330 + newline + layer.ownerHandle + newline);
    if (modern) {
      rows.push(100 + newline + 'AcDbSymbolTableRecord' + newline);
      rows.push(100 + newline + 'AcDbLayerTableRecord' + newline);
    }
    rows.push(2 + newline + layer.name + newline);
    rows.push(70 + newline + String(flags) + newline);
    rows.push(62 + newline + String(color) + newline);
    rows.push(6 + newline + String(layer.lineType || 'CONTINUOUS') + newline);
    if (layer.lineWeight != null && layer.lineWeight !== -3) rows.push(370 + newline + String(layer.lineWeight) + newline);
    if (layer.trueColor != null && version >= 1018) rows.push(420 + newline + String(layer.trueColor) + newline);
  }
  if (Number.isInteger(endTabAt)) {
    patches.push({ start: endTabAt, end: endTabAt, bytes: encodeNativeTagBlock(rows.join(''), stream) });
    return;
  }
  const layerTable = doc.tables?.layerTable;
  if (modern && (!layerTable?.handle || !doc.handles.has(layerTable.handle))) {
    throw new Error('Missing committed LAYER table handle');
  }
  const header = modern
    ? [0, 'TABLE', 2, 'LAYER', 5, layerTable.handle, 100, 'AcDbSymbolTable', 70, doc.layerRecords.length]
    : [0, 'TABLE', 2, 'LAYER', 70, doc.layerRecords.length];
  const tableText = header.join(newline) + newline + rows.join('') + [0, 'ENDTAB'].join(newline) + newline;
  const section = before.raw.sectionRecords.find((s) => s.name === 'TABLES');
  if (section) {
    const at = section.rawTags.findLast((t) => t.code === 0).start;
    patches.push({ start: at, end: at, bytes: encodeNativeTagBlock(tableText, stream) });
    return;
  }
  const next = before.raw.sectionRecords.find((s) => s.name === 'BLOCKS' || s.name === 'ENTITIES');
  const at = next?.rawTags?.[0]?.start ?? before.raw.tokens.findLast((t) => t.code === 0 && t.value === 'EOF')?.start;
  if (!Number.isInteger(at)) {
    throw new Error('Absent native LAYER table insertion boundary');
  }
  patches.push({
    start: at,
    end: at,
    bytes: encodeNativeTagBlock([0, 'SECTION', 2, 'TABLES'].join(newline) + newline + tableText + [0, 'ENDSEC'].join(newline) + newline, stream),
  });
}

function validateBlockResourceExtension(before, doc, createdBlocks, newline, patches, stream) {
  if (doc.blockRecords.length < before.blockRecords.length) {
    throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
  }
  const stripEntities = ({ entities, ...rest }) => semantic(rest);
  for (let i = 0; i < before.blockRecords.length; i++) {
    if (!same(stripEntities(before.blockRecords[i]), stripEntities(doc.blockRecords[i]))) {
      throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
    }
  }
  const oldBr = before.tables?.blockRecords?.orderedRecords || [];
  const nextBr = doc.tables?.blockRecords?.orderedRecords || [];
  if (nextBr.length < oldBr.length) {
    throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
  }
  for (let i = 0; i < oldBr.length; i++) {
    if (!same(semantic(oldBr[i]), semantic(nextBr[i]))) {
      throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
    }
  }
  const addedBr = nextBr.slice(oldBr.length);
  if (!addedBr.length) return;
  const newBlockNames = new Set((createdBlocks || []).map((b) => String(b.name || '').trim().toUpperCase()));
  const endTabAt = before.tables?.blockRecords?.source?.endTabRawTags?.[0]?.start;
  const version = Number(String(doc.source.acadVersion).replace('AC', ''));
  const modern = Number.isFinite(version) && version >= 1012;
  const rows = [];
  for (const rec of addedBr) {
    if (!rec || rec.source?.rawTags?.length || !rec.name || !newBlockNames.has(String(rec.name).trim().toUpperCase())) {
      throw new Error('Unsupported resource topology/reference edit needs an explicit resource plan');
    }
    if (modern && (!rec.handle || !doc.handles.has(rec.handle))) {
      throw new Error('Modern BLOCK_RECORD requires a committed handle');
    }
    rows.push(0 + newline + 'BLOCK_RECORD' + newline);
    if (rec.handle) rows.push(5 + newline + rec.handle + newline);
    if (rec.ownerHandle) rows.push(330 + newline + rec.ownerHandle + newline);
    if (modern) {
      rows.push(100 + newline + 'AcDbSymbolTableRecord' + newline);
      rows.push(100 + newline + 'AcDbBlockTableRecord' + newline);
    }
    rows.push(2 + newline + rec.name + newline);
    rows.push(70 + newline + '0' + newline);
  }
  if (Number.isInteger(endTabAt)) {
    patches.push({ start: endTabAt, end: endTabAt, bytes: encodeNativeTagBlock(rows.join(''), stream) });
    const count=nativeTags(before.tables.blockRecords.source.headerRawTags||[]).find(t=>t.code===70);
    if(count)patches.push({start:count.valueStart,end:count.valueEnd,bytes:encodeNativeValue(70,nextBr.length,stream)});
  }else if(modern){
    const table=doc.tables.blockRecords;if(!table.handle||!doc.handles.has(table.handle))throw Error('Missing committed BLOCK_RECORD table handle');
    const tableText=[0,'TABLE',2,'BLOCK_RECORD',5,table.handle,100,'AcDbSymbolTable',70,nextBr.length].join(newline)+newline+rows.join('')+[0,'ENDTAB'].join(newline)+newline;
    const section=before.raw.sectionRecords.find(s=>s.name==='TABLES');
    if(section){const at=section.rawTags.findLast(t=>t.code===0).start;patches.push({start:at,end:at,bytes:encodeNativeTagBlock(tableText,stream)});}
    else{const next=before.raw.sectionRecords.find(s=>s.name==='BLOCKS'||s.name==='ENTITIES'),at=next?.rawTags?.[0]?.start??before.raw.tokens.findLast(t=>t.code===0&&t.value==='EOF')?.start;if(!Number.isInteger(at))throw Error('Missing TABLES insertion boundary');
      patches.push({start:at,end:at,bytes:encodeNativeTagBlock([0,'SECTION',2,'TABLES'].join(newline)+newline+tableText+[0,'ENDSEC'].join(newline)+newline,stream)});}
  }
}

function resourceView(doc) {
  const tables=Object.fromEntries(Object.entries(doc.tables).filter(([k])=>!['layers','layerTable'].includes(k)));
  return semantic({header:[...doc.header],units:doc.units,tables,layers:doc.layerRecords,
    blocks:doc.blockRecords.map(({entities,...block})=>block),objects:doc.objects,classes:doc.classes});
}
