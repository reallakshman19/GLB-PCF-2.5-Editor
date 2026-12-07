// User-authored schema metadata. Existing/imported values are never rewritten
// or rejected because a schema has changed. Applicability and type are advisory
// for existing records, and drive the editable inspector controls.
export const PROPERTY_TYPES=['text','number','boolean','enum'];
export const PROPERTY_TARGETS=['ANY','PIPE','ELBOW','TEE','REDUCER','FLANGE','VALVE','SUPPORT','ROUTE'];
const unsafe=new Set(['__proto__','prototype','constructor','SOURCE','ROUTE_ID','SEGMENT_ID','ENGINEERING_ATTACHMENT_ID','TYPE','SUPPORT-KIND','SUPPORT-NAME','PIPELINE-REFERENCE']);
export function normalizePropertySchema(rows){
 if(!Array.isArray(rows))throw Error('Expected property definitions');
 const used=new Set(),result=[];
 for(const row of rows){
  const key=String(row.key||'').trim(),label=String(row.label||key).trim(),type=row.type;
  if(!key||unsafe.has(key)||used.has(key)||!PROPERTY_TYPES.includes(type))throw Error('Invalid or duplicate property definition: '+key);
  const appliesTo=String(row.appliesTo||'ANY').toUpperCase();if(!PROPERTY_TARGETS.includes(appliesTo))throw Error('Unknown component applicability: '+key);
  const choices=[...new Set((Array.isArray(row.choices)?row.choices:[]).map(v=>String(v).trim()).filter(Boolean))];
  if(type==='enum'&&!choices.length)throw Error('Enter at least one enum value for '+key);
  used.add(key);result.push({key,label,type,unit:String(row.unit||'').trim(),appliesTo,...(type==='enum'?{choices}:{})});
 }
 return result;
}
export function applicableProperties(schema,target){
 const t=String(target||'').toUpperCase(),kind=t.includes('VALVE')?'VALVE':t.includes('REDUCER')?'REDUCER':t.includes('TEE')?'TEE':t.includes('FLANGE')?'FLANGE':t==='BEND'?'ELBOW':t;
 return (schema||[]).filter(d=>d.appliesTo==='ANY'||d.appliesTo===kind);
}
export function propertySchemaWarning(def,value){
 if(!def||value==null||value==='')return null;
 if(def.type==='number'&&(typeof value!=='number'||!Number.isFinite(value)))return 'Existing value is not numeric; retained';
 if(def.type==='boolean'&&typeof value!=='boolean')return 'Existing value is not Boolean; retained';
 if(def.type==='enum'&&!def.choices.includes(String(value)))return 'Existing value is outside the declared choices; retained';
 if(def.type==='text'&&typeof value!=='string')return 'Existing value is not text; retained';
 return null;
}
