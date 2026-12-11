import {canonicalNps} from '../../data/catalogue/nominal.js';
// Exact project class intent, not physical dimensional authority.
const clean=v=>String(v??'').trim().toUpperCase();
const fields=new Set(['subtype','schedule','smallSchedule','rating','facing','endType','materialGrade']);
const families=new Set(['PIPE','ELBOW','TEE','VALVE','FLANGE','REDUCER','GASKET','LINE_BLANK','OLET','SUPPORT','FITTING']);
export function classNominal(value){
 const s=clean(value);if(!s)return '';
 if(/^NPS\s*/.test(s)){const n=canonicalNps(s);return n?'NPS '+n:'';}
 if(/^(?:DN\s*)?\d+$/.test(s))return 'DN '+s.replace(/^DN\s*/,'');
 return '';
}
export function normalizeCatalogueRules(source=[]){
 if(!Array.isArray(source))throw Error('Catalogue rules must be a JSON array');
 return source.map((r,i)=>{
  const component=clean(r?.component),size=classNominal(r?.size),branchSize=r?.branchSize==null||r.branchSize===''?'':classNominal(r.branchSize),angle=r?.angle==null?null:Number(r.angle);
  if(!families.has(component)||!size||(r?.branchSize&&!branchSize)||(angle!==null&&!(angle>0&&angle<180)))throw Error('Invalid exact component, nominal size, branch or angle in rule '+(i+1));
  if(!r.fields||typeof r.fields!=='object'||Array.isArray(r.fields))throw Error('Class rule '+(i+1)+' requires fields');
  const out={};for(const [k,v] of Object.entries(r.fields)){if(!fields.has(k)||!['string','number'].includes(typeof v)||!clean(v))throw Error('Unsupported or empty class field '+k+' in rule '+(i+1));out[k]=clean(v);}
  if(!Object.keys(out).length)throw Error('Class rule '+(i+1)+' has no fields');
  return {component,size,...(branchSize?{branchSize}:{}),...(angle!==null?{angle}:{}),fields:out};
 });
}
export function resolveCatalogueClassRule(spec={},query={}){
 let rules;try{rules=normalizeCatalogueRules(spec.catalogueRules||[]);}catch(e){return {fields:{},warnings:[e.message]};}
 const size=classNominal(query.size),branch=classNominal(query.branchSize),angle=query.angle==null||query.angle===''?null:Number(query.angle);
 const matches=rules.filter(r=>r.component===clean(query.component)&&r.size===size&&(!r.branchSize||r.branchSize===branch)&&(r.angle==null||r.angle===angle));
 if(!matches.length)return {fields:{},warnings:[]};
 const specificity=r=>Number(!!r.branchSize)+Number(r.angle!=null),result={},conflicts=new Set(),levels=new Map();
 for(const r of matches)for(const [k,v] of Object.entries(r.fields)){
  const level=specificity(r),previous=levels.get(k)??-1;
  if(level>previous){levels.set(k,level);result[k]=v;conflicts.delete(k);}
  else if(level===previous&&result[k]!==v)conflicts.add(k);
 }
 for(const k of conflicts)delete result[k];
 return {fields:result,warnings:[...conflicts].map(k=>'Conflicting class rules for '+k+'; choose explicitly')};
}
export function applyCatalogueClassRule(spec,query,explicit={}){
 const resolved=resolveCatalogueClassRule(spec,query),fields={...query},warnings=[...resolved.warnings];
 for(const [k,v] of Object.entries(resolved.fields)){
  if(Object.hasOwn(explicit,k)&&explicit[k]!==null&&explicit[k]!==''&&explicit[k]!==undefined){fields[k]=explicit[k];if(clean(explicit[k])!==v)warnings.push('Explicit '+k+' retained; differs from class rule');}
  else fields[k]=v;
 }
 return {fields,warnings};
}

// Aliases are supplied only from pinned catalogue authority, never an inferred DN/NPS conversion.
// Conflicting equivalent-size rules require explicit selection rather than silent precedence.
export function resolveCatalogueNominalAliases(spec,query,nominalNps){
 const base=resolveCatalogueClassRule(spec,query);
 if(!canonicalNps(nominalNps)||classNominal(query.size).startsWith('NPS '))return base;
 const alternate=resolveCatalogueClassRule(spec,{...query,size:'NPS '+nominalNps}),fields={...base.fields},warnings=[...base.warnings,...alternate.warnings];
 for(const [key,value] of Object.entries(alternate.fields)){
  if(Object.hasOwn(fields,key)&&fields[key]!==value){delete fields[key];warnings.push('Conflicting DN/NPS class rules for '+key+'; choose explicitly');}
  else fields[key]=value;
 }
 return {fields,warnings:[...new Set(warnings)]};
}
