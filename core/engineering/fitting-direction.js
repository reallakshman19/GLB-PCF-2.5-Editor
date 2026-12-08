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
