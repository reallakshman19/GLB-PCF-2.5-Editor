// Native coordinate/bore declarations are not nominal size. The existing
// editor uses millimetres; fields ending Mm already carry explicit units.
const factors={MM:1,MILLIMETER:1,MILLIMETERS:1,MILLIMETRE:1,MILLIMETRES:1,CM:10,M:1000,IN:25.4,INCH:25.4,INCHES:25.4,FT:304.8,FEET:304.8,FOOT:304.8};
const scaleFor=u=>typeof u==='string'?factors[u.trim().toUpperCase()]??null:null;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const scaled=(v,s)=>finite(v)&&s!==null?v*s:v;
export function canonicalizeNativeUnits(adapter){
 const units={...adapter.units},issues=[],coords=scaleFor(units.coordinates),bore=scaleFor(units.bore),length=scaleFor(units.length);
 if(coords===null)issues.push('Unknown native coordinate unit '+String(units.coordinates)+'; numeric coordinates retained without conversion; review before engineering use');
 if(bore===null)issues.push('Unknown native bore unit '+String(units.bore)+'; source bore retained as provenance');
 if(length===null)issues.push('Unknown native length unit '+String(units.length)+'; source length not converted');
 for(const a of adapter.anchors||[])if(a.point&&coords!==null){a.point={...a.point};for(const k of ['x','y','z'])a.point[k]=scaled(a.point[k],coords);}
 const byComponent=new Map();
 for(const c of adapter.components||[]){
  const declared=c.boreUnit??units.bore,s=scaleFor(declared);byComponent.set(c.id,s);
  if(s===null&&[c.bore,c.branchBore].some(finite)){issues.push('Unknown bore unit on '+c.id+': '+declared);c.derived={...c.derived,uxmlUnresolvedBore:{bore:c.bore??null,branchBore:c.branchBore??null,unit:declared}};c.bore=null;c.branchBore=null;}
  else if(s!==null){c.bore=scaled(c.bore,s);c.branchBore=scaled(c.branchBore,s);c.boreUnit='MM';}
  // Vendor CEG spreads Derived after the native fields. Do not let an
  // obsolete native bore override a converted explicit value.
  if(c.derived&&Object.hasOwn(c.derived,'bore'))c.derived.bore=c.bore??null;
  if(c.derived&&Object.hasOwn(c.derived,'branchBore'))c.derived.branchBore=c.branchBore??null;
 }
 for(const p of adapter.ports||[]){const s=byComponent.has(p.componentId)?byComponent.get(p.componentId):bore;p.bore=s===null&&finite(p.bore)?null:scaled(p.bore,s);}
 for(const seg of adapter.segments||[]){const s=scaleFor(seg.lengthUnit??units.length);if(s!==null){seg.length=scaled(seg.length,s);seg.lengthUnit='MM';}const bs=byComponent.has(seg.componentId)?byComponent.get(seg.componentId):bore;seg.bore=bs===null&&finite(seg.bore)?null:scaled(seg.bore,bs);}
 adapter.units={...units,...(coords!==null?{coordinates:'MM'}:{}),...(bore!==null?{bore:'MM'}:{}),...(length!==null?{length:'MM'}:{})};
 return {sourceUnits:units,canonicalUnits:{...adapter.units},issues:[...new Set(issues)]};
}
export function retainNativeDocumentMetadata(adapter,graph,units){
 const prior=adapter.header?.engineeringSourceUnits,staged=adapter.header?.engineeringStagedSource;
 if(staged?.sourceFormat==='STAGED-SJSON'&&Array.isArray(staged.sjsonInventory?.rows)&&Array.isArray(staged.sjsonInventory?.branches))graph.document={...graph.document,sourceFormat:'STAGED-SJSON',sjsonInventory:staged.sjsonInventory,...(Array.isArray(staged.topofixRemovals)?{topofixRemovals:staged.topofixRemovals}:{})};
 graph.uxmlDocument={header:{...adapter.header},sourceUnits:prior&&typeof prior==='object'?prior:units.sourceUnits,canonicalUnits:units.canonicalUnits,issues:[...new Set([...(Array.isArray(adapter.header?.engineeringUnitWarnings)?adapter.header.engineeringUnitWarnings:[]),...units.issues])]};
 return graph;
}
export function publishNativeDocumentMetadata(adapter,graph){
 const d=graph.uxmlDocument,source=graph.document;
 if(d)adapter.header={...adapter.header,...d.header,engineeringSourceUnits:d.sourceUnits,engineeringUnitWarnings:d.issues||[]};
 if(source?.sourceFormat==='STAGED-SJSON'&&source.sjsonInventory)adapter.header={...adapter.header,engineeringStagedSource:{sourceFormat:source.sourceFormat,sjsonInventory:source.sjsonInventory,topofixRemovals:source.topofixRemovals||[]}};
 else if(adapter.header?.engineeringStagedSource){adapter.header={...adapter.header};delete adapter.header.engineeringStagedSource;}
 if(!d)return adapter;
 // Non-length process values have not been converted; retain their declared units.
 adapter.units={...adapter.units,...d.canonicalUnits};
 return adapter;
}
