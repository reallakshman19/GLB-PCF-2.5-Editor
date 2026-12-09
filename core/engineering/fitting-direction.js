// Explicit radial vector projected into the normal plane of the pipe.
// Invalid explicit input never silently becomes AUTO.
export function parseFittingDirection(value){
 if(value&&[value.x,value.y,value.z].every(Number.isFinite))return {x:value.x,y:value.y,z:value.z};
 const text=String(value??'').trim().replace('−','-').toUpperCase();
 if(/^[XYZ][+-]$/.test(text))return Object.fromEntries(['X','Y','Z'].map(k=>[k.toLowerCase(),text[0]===k?(text[1]==='-'?-1:1):0]));
 const fields=text.split(',');
 if(fields.length===3&&fields.every(v=>v.trim()!==''&&Number.isFinite(Number(v))))return {x:Number(fields[0]),y:Number(fields[1]),z:Number(fields[2])};
 return null;
}
export function radialFittingDirection(axis,value,{allowAuto=false}={}){
 const mag=Math.hypot(axis?.x,axis?.y,axis?.z);if(!(mag>0))return null;
 const a={x:axis.x/mag,y:axis.y/mag,z:axis.z/mag};
 const auto=allowAuto&&String(value??'').trim().toUpperCase()==='AUTO';
 const v=auto?(Math.abs(a.z)<0.9?{x:0,y:0,z:1}:{x:1,y:0,z:0}):parseFittingDirection(value);
 if(!v)return null;
 const size=Math.hypot(v.x,v.y,v.z);if(!(size>0))return null;
 const u={x:v.x/size,y:v.y/size,z:v.z/size},dot=u.x*a.x+u.y*a.y+u.z*a.z;
 const x=u.x-dot*a.x,y=u.y-dot*a.y,z=u.z-dot*a.z,n=Math.hypot(x,y,z);
 return n>1e-10?{x:x/n,y:y/n,z:z/n}:null;
}

function normalizeExplicitTeeAxis(axis,v){
 const len=Math.hypot(axis?.x,axis?.y,axis?.z),m=Math.hypot(v?.x,v?.y,v?.z);
 if(!(len>0&&m>0&&Number.isFinite(len)&&Number.isFinite(m)))return null;
 const a={x:axis.x/len,y:axis.y/len,z:axis.z/len},b={x:v.x/m,y:v.y/m,z:v.z/m};
 const sine=Math.hypot(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
 return sine>1e-8?b:null;
}
 // AXIS: explicitly authors a 3D branch direction. Unprefixed inputs keep
 // the existing radial projection contract (including configurable AUTO).
export function teeBranchDirection(axis,value){
 const match=typeof value==='string'&&value.trim().match(/^AXIS:\s*(.*)$/i);
 if(match)return normalizeExplicitTeeAxis(axis,parseFittingDirection(match[1]));
 return radialFittingDirection(axis,value,{allowAuto:true});
}
