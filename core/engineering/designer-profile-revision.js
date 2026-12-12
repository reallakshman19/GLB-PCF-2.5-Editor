import {VALVE_BODY_FIELDS,SUPPORT_BODY_FIELDS} from './catalogue-body-authoring.js';
// Edit only a designer-authored occurrence field. Keep the pinned catalogue
// definition immutable and keep the effective override trace synchronized.
export function reviseDesignerProfileField(record,key,value){
 const payload=record?.payload,fields=record?.type==='VALVE'?VALVE_BODY_FIELDS:record?.type==='SUPPORT'?SUPPORT_BODY_FIELDS:null;
 if(!fields||!Object.hasOwn(fields,key)||!Object.hasOwn(payload?.catalogueOverrides||{},key)||Object.hasOwn(payload?.catalogueFieldSources||{},key))throw Error('This field is not an existing designer-authored profile dimension');
 if(typeof value!=='number'||!Number.isFinite(value)||(key!=='supportPlateOffsetMm'&&value<=0))throw Error('Enter a finite physical dimension; dimensions must be positive except signed offset');
 payload.catalogueOverrides={...payload.catalogueOverrides,[key]:value};
}
