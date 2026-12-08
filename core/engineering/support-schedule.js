// Individual authored supports, including unresolved stations. Do not infer
// load, stiffness, gap, mass or restraint axes from the tag or display symbol.
export function supportScheduleRecord(c){
 if(c.type!=='SUPPORT')return null;
 const a=c.attributes||{},g=c.geometry||{},m=c.metadata||{},p=g.origin,valid=p&&[p.x,p.y,p.z].every(Number.isFinite),anchor=m.attachment;
 const value=(k)=>a[k]===undefined||a[k]===null?'':a[k];
 return {id:c.id,tag:value('SUPPORT-NAME')||value('SUPPORT_NAME')||value('NAME'),routeId:value('ROUTE_ID'),pipeline:value('PIPELINE-REFERENCE'),type:value('SUPPORT-KIND')||value('SUBTYPE'),segmentId:anchor?.segmentId??'',fraction:anchor?.fraction??null,xMm:valid?p.x:null,yMm:valid?p.y:null,zMm:valid?p.z:null,isonote:value('ISONOTE'),restraints:(m.restraints||[]).map(r=>({...r})),warning:(m.warnings||[]).join('; ')||value('ENGINEERING-WARNING')||(!anchor?'No authored pipe station':'')};
}
export const SUPPORT_COLUMNS=[['id','ID'],['tag','Tag'],['routeId','Route'],['pipeline','Pipeline'],['type','Support type'],['segmentId','Host segment'],['fraction','Station fraction'],['xMm','X (mm)'],['yMm','Y (mm)'],['zMm','Z / elevation (mm)'],['isonote','ISONOTE'],['restraints','Restraints'],['warning','Warning']];
export function supportCell(row,k){if(k==='restraints')return row.restraints.map(r=>[r.kind,r.frame,r.direction,r.unilateral?'one-way':'',r.gap==null?'':'gap='+r.gap,r.stiffness==null?'':'stiffness='+r.stiffness].filter(Boolean).join(' / ')).join('; ');return row[k]??'';}
