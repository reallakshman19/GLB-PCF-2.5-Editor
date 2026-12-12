// Reconcile omitted metric WN dimensions against the exact upstream CSV row.
// No cross-rating, nominal bore, imperial conversion or assumed clock.
const cells=line=>line.split(',').map(x=>x.trim().replace(/^"|"$/g,''));
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&x>0?x:typeof x==='string'&&/^\d+(?:\.\d+)?$/.test(x.trim())&&Number(x)>0?Number(x):null;
const read=(r,k)=>numeric(r.dimensions?.[k]?.value??r.dimensions?.[k]??r[k]);
export function recoverFlangeColumns(row,csv){
 const lines=csv.split(/\r?\n/),header=cells(lines[1]||''),source=row.source??row.provenance?.source,sourceRow=Number(row.sourceRowNumber??row.sourceRow??row.provenance?.sourceRowNumber??row.provenance?.sourceRow);
 if(row.subtype!=='WN'||row.unitSystem!=='METRIC'||!/^docs\/Pipedata\/Database\/Flan\/Flg\d+\.csv$/.test(source||'')||!Number.isInteger(sourceRow)||sourceRow<3||sourceRow>lines.length)return row;
 const values=cells(lines[sourceRow-1]),col=(label)=>{const matches=header.map((x,i)=>x===label?i:-1).filter(i=>i>=0);return matches.length===1?matches[0]:-1;};
 if(values[0]!==String(row.nps)||Number(values[1])!==Number(row.dn))return row;
 const value=label=>numeric(values[col(label)]),od=value('od'),plate=value('thickness'),length=value('wn thk');
 if(!od||!plate||!length||od!==read(row,'flangeOdMm')||plate!==read(row,'flangeThicknessMm')||length!==read(row,'wnLengthMm'))return row;
 const bore=value('WN & long neck id'),base=value('hub-x'),end=value('hub-a'),hole=value('hole size for calc'),pcd=value('pcd');
 if(!(od>base&&base>=end&&end>bore&&bore>0&&length>plate&&pcd&&hole&&pcd-hole>base&&pcd+hole<od))return row;
 const dimensions={...row.dimensions};
 const add=(k,v,label,basis='SOURCE_VALUE',extra={})=>{if(read(row,k)===null)dimensions[k]={value:v,basis,unit:'mm',sourceColumn:label,sourceRow,...extra};};
 add('flangeBoreMm',bore,'WN & long neck id');add('flangeHubBaseOdMm',base,'hub-x');add('flangeHubEndOdMm',end,'hub-a');add('flangeBoltHoleMm',hole,'hole size for calc');
 add('flangeHubLengthMm',length-plate,'wn thk − thickness','DERIVED_SOURCE_AXIAL_SPAN',{sourceInputs:{wnLengthMm:length,flangeThicknessMm:plate},derivation:'wnLengthMm - flangeThicknessMm'});
 return {...row,dimensions};
}
export async function recoverFlangeFamily(rows,readSource){
 const cache=new Map(),out=[];for(const row of rows){const source=row.source??row.provenance?.source;if(row.subtype!=='WN'||row.unitSystem!=='METRIC'||!/^docs\/Pipedata\/Database\/Flan\/Flg\d+\.csv$/.test(source||'')){out.push(row);continue;}if(!cache.has(source))cache.set(source,readSource(source));out.push(recoverFlangeColumns(row,await cache.get(source)));}return out;
}
