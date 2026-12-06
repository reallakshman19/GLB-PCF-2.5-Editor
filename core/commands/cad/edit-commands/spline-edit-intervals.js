import {nativeSplineSubcurve,projectNativeSpline,nativeSplineBezierSpans} from '../../../../geometry/cad/native-curves.js';
function domain(e){
 const g=e.geometry,spans=nativeSplineBezierSpans(g);
 const lo=spans[0].lo,hi=spans.at(-1).hi;
 return {g,lo,hi,eps:(hi-lo)*1e-9,closed:Boolean(e.attributes?.flags&1)};
}
function piece(e,d,a,b){
 return {type:'SPLINE',geometry:nativeSplineSubcurve(d.g,a,b),attributes:{...e.attributes,flags:((e.attributes?.flags??0)&~3)|(d.g.weights?.length?4:0)}};
}
function kept(e,d,intervals){return intervals.filter(([a,b])=>b-a>d.eps).map(([a,b])=>piece(e,d,a,b));}
function pick(d,q){return projectNativeSpline(d.g,q,{projectXY:true,tolerance:Math.max(1e-10,Math.hypot(...['x','y'].map(k=>Math.max(...d.g.controlPoints.map(p=>p[k]))-Math.min(...d.g.controlPoints.map(p=>p[k]))))*1e-9)}).parameter;}
export function planSplineTrim(e,hits,q){
 const d=domain(e),{lo,hi,eps,closed}=d,cut=[];
 for(const h of hits){
  let t=Number.isFinite(h.parameterA)?h.parameterA:pick(d,h);
  if(closed&&Math.abs(t-hi)<=eps)t=lo;
  if(t<lo-eps||t>hi+eps||(!closed&&(t<=lo+eps||t>=hi-eps)))continue;
  if(!cut.some(x=>Math.abs(x-t)<=eps))cut.push(t);
 }
 cut.sort((a,b)=>a-b);
 if(!cut.length)return [];
 const x=pick(d,q);
 if(closed){
  if(cut.length<2)return [];
  const i=cut.findIndex((t,j)=>j<cut.length-1&&x>=t&&x<cut[j+1]);
  return i<0?kept(e,d,[[cut[0],cut.at(-1)]]):kept(e,d,[[lo,cut[i]],[cut[i+1],hi]]);
 }
 const bounds=[lo,...cut,hi],i=bounds.findIndex((t,j)=>j<bounds.length-1&&x>=t&&(x<bounds[j+1]||j===bounds.length-2));
 return i<0?[]:kept(e,d,[[lo,bounds[i]],[bounds[i+1],hi]]);
}
export function planSplineBreak(e,first,second=null){
 const d=domain(e),{lo,hi,eps,closed}=d,a=pick(d,first),b=second?pick(d,second):a;
 if(closed){
  if(!second||Math.abs(a-b)<=eps||Math.abs(Math.abs(a-b)-(hi-lo))<=eps)throw Error('Closed spline break needs two distinct curve points');
  return a<b?kept(e,d,[[lo,a],[b,hi]]):kept(e,d,[[b,a]]);
 }
 const l=Math.min(a,b),r=Math.max(a,b);
 if(!second&&(l<=lo+eps||l>=hi-eps))throw Error('Split point must lie inside spline');
 if(l<=lo+eps&&r>=hi-eps)throw Error('Break gap would erase entire spline');
 return kept(e,d,[[lo,l],[r,hi]]);
}
