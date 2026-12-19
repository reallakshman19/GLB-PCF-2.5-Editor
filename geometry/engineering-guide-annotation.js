// Non-associative authored drafting geometry in mm; no pressure topology.
const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z}),add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),mul=(p,s)=>({x:p.x*s,y:p.y*s,z:p.z*s}),len=p=>Math.hypot(p.x,p.y,p.z),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z,mid=(a,b)=>mul(add(a,b),.5);
export const ANNOTATION_KINDS=['DIM_LINEAR','DIM_ALIGNED','DIM_ELEVATION','DIM_RADIUS','MTEXT','LEADER','HATCH'];
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function polygon(points){
 if(points.length<3||points.length>1000||points.some(p=>p.z!==points[0].z))throw Error('Hatch requires a simple horizontal polygon, 3–1000 vertices');
 const rows=points.map(p=>sub(p,points[0])),n=rows.length;
 for(let i=0;i<n;i++){const a=rows[i],b=rows[(i+1)%n];if(len(sub(a,b))<=1e-6)throw Error('Duplicate boundary point');for(let j=i+1;j<n;j++){if(j===i+1||i===0&&j===n-1)continue;const c=rows[j],d=rows[(j+1)%n],box=(p,q,r)=>r.x>=Math.min(p.x,q.x)&&r.x<=Math.max(p.x,q.x)&&r.y>=Math.min(p.y,q.y)&&r.y<=Math.max(p.y,q.y);
 const x=cross(a,b,c),y=cross(a,b,d),z=cross(c,d,a),w=cross(c,d,b);if(x*y<0&&z*w<0||x===0&&box(a,b,c)||y===0&&box(a,b,d)||z===0&&box(c,d,a)||w===0&&box(c,d,b))throw Error('Self-intersecting hatch boundary');}}
 let twice=0;for(let i=0;i<n;i++){const a=rows[i],b=rows[(i+1)%n];twice+=a.x*b.y-a.y*b.x;}if(Math.abs(twice)<=1e-6)throw Error('Zero hatch area');return Math.abs(twice)/2;
}
export function createGuideAnnotation(kind,points,options={}){
 if(!ANNOTATION_KINDS.includes(kind)||!Array.isArray(points)||!points.length||!points.every(finite))throw Error('Enter finite annotation coordinates');
 const definition=points.map(p=>({...p}));let segments=[],text='',labelPoint=null,value=null,boundary=null;const [a,b,c]=definition,height=options.height;
 if(kind!=='HATCH'&&(!Number.isFinite(height)||height<=0))throw Error('Enter positive text height in mm');
 if(kind==='HATCH'){value=polygon(definition);boundary=definition;segments=definition.map((p,i)=>[p,definition[(i+1)%definition.length]]);}
 else if(kind==='MTEXT'||kind==='LEADER'){
  if(kind==='MTEXT'&&definition.length!==1||kind==='LEADER'&&definition.length<2)throw Error('Text needs one point; leader needs at least two vertices');
  if(typeof options.text!=='string'||!options.text.trim()||options.text.length>10000)throw Error('Enter annotation text');
  text=options.text;labelPoint=definition.at(-1);if(kind==='LEADER'){segments=definition.slice(1).map((p,i)=>[definition[i],p]);if(segments.some(([p,q])=>len(sub(p,q))<=1e-6))throw Error('Leader has duplicate consecutive vertices');}
 }else if(kind==='DIM_ELEVATION'){
  if(definition.length!==3)throw Error('Elevation dimension needs two measured XYZ points and a label placement point');
  value=Math.abs(b.z-a.z);
  if(!Number.isFinite(value)||value<=1e-6)throw Error('Elevation dimension needs distinct elevations');
  const p={x:c.x,y:c.y,z:a.z},q={x:c.x,y:c.y,z:b.z};
  const from=len(sub(p,a)),to=len(sub(q,b));
  if(!Number.isFinite(from)||!Number.isFinite(to)||Math.max(from,to)<=1e-6)throw Error('Place elevation dimension away from the measured line in XY');
  segments=[[a,p],[b,q],[p,q]].filter(([x,y])=>len(sub(x,y))>1e-6);
  labelPoint={x:c.x,y:c.y,z:a.z+(b.z-a.z)/2};
  text=String(Number(value.toFixed(6)))+' mm';
 }else if(kind==='DIM_RADIUS'){
  if(definition.length!==2||a.z!==b.z||!(len(sub(b,a))>0))throw Error('Choose XY centre and radius point');
  value=len(sub(b,a));segments=[[a,b]];labelPoint=mid(a,b);text='R'+String(Number(value.toFixed(6)))+' mm';
 }else{
  if(definition.length!==3||definition.some(p=>p.z!==a.z)||!(len(sub(b,a))>0))throw Error('Dimension needs two distinct XY points and a dimension-line location');
  const d=sub(b,a),u=kind==='DIM_LINEAR'?({x:1,y:0,z:0}):mul(d,1/len(d)),n={x:-u.y,y:u.x,z:0},off=dot(sub(c,a),n),p=add(a,mul(n,off)),q=add(b,mul(n,off-dot(d,n)));
  value=kind==='DIM_LINEAR'?Math.abs(d.x):len(d);if(!(value>0))throw Error('Dimension has zero measured length');segments=[[a,p],[b,q],[p,q]].filter(([x,y])=>len(sub(x,y))>1e-6);labelPoint=mid(p,q);text=String(Number(value.toFixed(6)))+' mm';
 }return {kind,definition,...(kind==='HATCH'?{boundary,value}:{height,text,labelPoint,...(value!==null?{value}:{})}),segments};
}
export function annotationPoints(a){return a.segments.length?a.segments.flat():[a.labelPoint];}
export function transformGuideAnnotation(a,map,scale=1){return createGuideAnnotation(a.kind,a.definition.map(map),{height:a.height*scale,text:a.text});}
