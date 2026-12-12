import {canonicalNps} from './nominal.js';
// Discovery only: no score or alias is ever dimensional authority.
const clean=v=>String(v??'').trim().toUpperCase();
const aliases=[[/\bWELD[ -]?NECK\b/g,'WN'],[/\bSLIP[ -]?ON\b/g,'SO'],[/\bLONG[ -]?RADIUS\b/g,'LR'],[/\bSHORT[ -]?RADIUS\b/g,'SR'],[/\bBUTT[ -]?WELD(?:ED)?\b/g,'BW'],[/\bSCHEDULE\s*/g,'SCH '],[/\bCLASS\s*/g,'CL '],[/\bRAISED[ -]?FACE\b/g,'RF'],[/\bRING[ -]?TYPE[ -]?JOINT\b/g,'RTJ'],[/\bCONC\b/g,'CONCENTRIC'],[/\bECC\b/g,'ECCENTRIC']];
export function discoveryText(v){let s=clean(v);for(const [pattern,replacement] of aliases)s=s.replace(pattern,replacement);return s.replace(/\b(DN|NPS|CL|SCH)\s*(?=\d)/g,'$1 ').replace(/[^A-Z0-9./+ -]/g,' ').replace(/\s+/g,' ').trim();}
const key=(value)=>clean(value).replace(/^(CL|SCH)\s*/,'').replace(/#$/,'');
export function nominalMatches(value,row){const input=clean(value);if(!input)return true;const nps=/^NPS\s*/.test(input)||/"$/.test(input),expected=input.replace(/^(DN|NPS)\s*/,'').replace(/"$/,'').trim();return nps?Boolean(canonicalNps(expected)&&canonicalNps(expected)===canonicalNps(row.nominalNps)):expected===clean(row.size);}
export function contextCompatibility(row,attrs={}){
 const conflicts=[],unknown=[],matches=[];
 const size=attrs.SIZE??attrs.size;
 if(size){if(!row.size&&!row.nominalNps)unknown.push('Nominal size');else (nominalMatches(size,row)?matches:conflicts).push('Nominal size');}
 for(const [field,attr,label] of [['rating','RATING','Pressure class'],['schedule','SCHEDULE','Schedule'],['smallSchedule','SMALL-SCHEDULE','Small-end schedule'],['facing','FACING','Facing'],['endType','END-TYPE','End type'],['branchSize','BRANCH-SIZE','Branch nominal size'],['materialGrade','MATERIAL-GRADE','Material grade']]){
  const value=attrs[attr]??attrs[field];if(!value)continue;
  const actual=field==='materialGrade'?(row.materialGrade??row.grade):row[field];
  if(!actual){unknown.push(label);continue;}
  const normalized=v=>field==='branchSize'?clean(v).replace(/^DN\s*/,''):key(v);
  (normalized(value)===normalized(actual)?matches:conflicts).push(label);
 }
 return {conflicts,unknown,matches};
}
export function createDiscoveryIndex(rows){
 const entries=rows.map(row=>({row,text:discoveryText([row.component,row.subtype,row.id,row.standard,row.nominalNps?'NPS '+row.nominalNps:'',row.size?'DN '+row.size:'',row.rating?'CL '+row.rating:'',row.schedule?'SCH '+row.schedule:'',row.endType,row.facing,row.branchSize,row.angle,row.materialGrade].filter(Boolean).join(' '))}));
 return ({text='',size='',subtype='',context={},compatibleOnly=false,facets={}}={})=>{
  const exactId=entries.some(e=>clean(e.row.id)===clean(text)),tokens=discoveryText(text).split(' ').filter(Boolean),exactTokens=new Set(['WN','SO','LR','SR','BW','RF','RTJ','DN','NPS','CL','SCH','CONCENTRIC','ECCENTRIC']);
  return entries.filter(e=>nominalMatches(size,e.row)&&(!subtype||e.row.subtype===subtype)&&Object.entries(facets).every(([k,v])=>!v||key(e.row[k])===key(v))&&(exactId?clean(e.row.id)===clean(text):tokens.every(t=>/^\d/.test(t)||exactTokens.has(t)?e.text.split(' ').includes(t):e.text.includes(t))))
   .map(({row})=>({row,compatibility:contextCompatibility(row,context)}))
   .filter(x=>!compatibleOnly||!x.compatibility.conflicts.length)
   .sort((a,b)=>a.compatibility.conflicts.length-b.compatibility.conflicts.length||b.compatibility.matches.length-a.compatibility.matches.length||a.compatibility.unknown.length-b.compatibility.unknown.length||a.row.id.localeCompare(b.row.id));
 };
}
