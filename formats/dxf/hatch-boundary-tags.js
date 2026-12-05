/** Native HATCH payload grammar. Preserve raw angular convention and pattern/gradient tail. */
export function decodeHatchPayload(tags){
 const ix=tags.findIndex(t=>t.code===91),head=ix<0?tags:tags.slice(0,ix),val=(c,d)=>head.find(t=>t.code===c)?.value??d;
 const elevation=Number(val(30,0)),attributes={patternName:String(val(2,'SOLID')),isSolid:Number(val(70,1))===1,associative:Number(val(71,0))===1,angle:0,scale:1};
 const boundaries=[];let i=ix+1;
 const take=(code,optional=false)=>{if(tags[i]?.code===code)return tags[i++].value;if(optional)return undefined;throw Error('Expected HATCH group '+code+' at '+i);};
 const num=(c,opt=false)=>{const v=take(c,opt);if(v===undefined)return undefined;const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid HATCH number');return n;};
 const count=c=>{const n=num(c);if(!Number.isInteger(n)||n<0||n>tags.length)throw Error('Invalid HATCH count '+c);return n;};
 const point=(c,z=elevation)=>({x:num(c),y:num(c+10),z});
 try{
 if(ix<0)throw Error('Missing HATCH boundary count');
 const n=Number(tags[ix].value);if(!Number.isInteger(n)||n<0||n>tags.length)throw Error('Invalid HATCH path count');
 for(let j=0;j<n;j++){
  const flags=num(92),b={flags,sourceHandles:[]};
  if(flags&2){
   b.kind='polyline';b.hasBulge=Boolean(num(72));b.closed=Boolean(num(73));b.points=[];
   const k=count(93);for(let x=0;x<k;x++){const p=point(10),bulge=num(42,true);if(bulge!==undefined)p.bulge=bulge;b.points.push(p);}
  }else{
   b.kind='edges';b.closed=true;b.edges=[];
   const k=count(93);for(let x=0;x<k;x++){
    const type=num(72),e={type};
    if(type===1){e.start=point(10);e.end=point(11);}
    else if(type===2||type===3){e.center=point(10);if(type===3)e.majorAxis=point(11,0);e[type===2?'radius':'ratio']=num(40);e.startAngle=num(50);e.endAngle=num(51);e.ccw=Boolean(num(73));}
    else if(type===4){
     e.degree=num(94);e.rational=Boolean(num(73));e.periodic=Boolean(num(74));const nk=count(95),nc=count(96);e.knots=[];e.controlPoints=[];e.weights=[];
     for(let q=0;q<nk;q++)e.knots.push(num(40));
     for(let q=0;q<nc;q++){e.controlPoints.push(point(10));const w=num(42,true);if(e.rational||w!==undefined)e.weights.push(w??1);}
     // R2010+ writes fit count; older records may omit it. Distinguish final path ref count.
     if(tags[i]?.code===97&&(tags[i+1]?.code===11||tags[i+1]?.code===97||tags[i+1]?.code===12||tags[i+1]?.code===13||tags[i+1]?.code===72)){
      const nf=count(97);e.fitPoints=[];for(let q=0;q<nf;q++)e.fitPoints.push(point(11));
      if(tags[i]?.code===12)e.startTangent=point(12,0);if(tags[i]?.code===13)e.endTangent=point(13,0);
     }
    }else throw Error('Unknown HATCH edge '+type);
    b.edges.push(e);
   }
  }
  if(tags[i]?.code===97){const nr=count(97);for(let q=0;q<nr;q++)b.sourceHandles.push(String(take(330)));}
  boundaries.push(b);
 }
 const tail=tags.slice(i).map(t=>({code:t.code,value:String(t.value)}));
 attributes.hatchTail=tail;attributes.hatchStyle=Number(tail.find(t=>t.code===75)?.value??0);
 attributes.angle=Number(tail.find(t=>t.code===52)?.value??0);attributes.scale=Number(tail.find(t=>t.code===41)?.value??1);
 return {geometry:{elevation,boundaries},attributes};
 }catch(error){
  // Retain original native payload for unsupported or malformed paths. Never replace it with guessed polygon.
  attributes.hatchPayloadError=String(error.message);attributes.hatchRawPayload=tags.slice(Math.max(0,ix)).map(t=>({code:t.code,value:String(t.value)}));
  return {geometry:{elevation,boundaries},attributes};
 }
}
export function writeHatchPaths(boundaries,add){
 add(91,boundaries.length);
 const point=(c,p)=>{add(c,p.x);add(c+10,p.y);};
 for(const b of boundaries){
  const edges=b.kind==='edges',flags=b.flags??(edges?0:2);add(92,edges?flags&~2:flags|2);
  if(!edges){const pts=b.points||[],bulge=pts.some(p=>p.bulge);add(72,bulge?1:0);add(73,b.closed===false?0:1);add(93,pts.length);for(const p of pts){point(10,p);if(bulge)add(42,p.bulge??0);}}
  else{
   add(93,b.edges.length);
   for(const e of b.edges){add(72,e.type);
    if(e.type===1){point(10,e.start);point(11,e.end);}
    else if(e.type===2||e.type===3){point(10,e.center);if(e.type===3)point(11,e.majorAxis);add(40,e.type===2?e.radius:e.ratio);add(50,e.startAngle);add(51,e.endAngle);add(73,e.ccw?1:0);}
    else if(e.type===4){add(94,e.degree);add(73,e.rational?1:0);add(74,e.periodic?1:0);add(95,e.knots.length);add(96,e.controlPoints.length);e.knots.forEach(k=>add(40,k));e.controlPoints.forEach((p,i)=>{point(10,p);if(e.rational||e.weights?.length)add(42,e.weights?.[i]??1);});if(e.fitPoints){add(97,e.fitPoints.length);e.fitPoints.forEach(p=>point(11,p));}if(e.startTangent)point(12,e.startTangent);if(e.endTangent)point(13,e.endTangent);}
   }
  }
  const refs=b.sourceHandles||[];add(97,refs.length);refs.forEach(h=>add(330,h));
 }
}

/** Identify only native loop-source pointers, not the HATCH owner or opaque application data. */
export function hatchAssociationReferenceTags(tags){
 const native=[];let depth=0;for(const t of tags){if(t.code===102){if(String(t.value).trim().startsWith('{'))depth++;else if(String(t.value).trim()==='}')depth=Math.max(0,depth-1);continue;}if(!depth&&t.code<1000)native.push(t);}
 const decoded=decodeHatchPayload(native);if(decoded.attributes.hatchPayloadError)return new Set();
 const out=new Set(),start=native.findIndex(t=>t.code===91);if(start<0)return out;
 for(let i=start+1;i<native.length;i++){const t=native[i];if(t.code===75)break;if(t.code!==97)continue;const n=Number(t.value);if(!Number.isInteger(n)||n<=0||i+n>=native.length)continue;const next=native.slice(i+1,i+1+n);if(next.every(x=>x.code===330)){for(const x of next)out.add(x);i+=n;}}
 return out;
}
