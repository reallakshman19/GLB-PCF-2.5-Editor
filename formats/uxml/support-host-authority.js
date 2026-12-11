const finite=p=>p&&[p.x,p.y,p.z].every(Number.isFinite);
const validFraction=f=>Number.isFinite(f)&&f>=0&&f<=1;
// Both explicit sources must agree; a malformed or ambiguous declaration
// is not permission to guess another host. Keep standalone geometry editable.
export function resolveImportedSupportHost({station,native,editorRoute,nativeRoute,point,kind}){
 const validKind=typeof kind==='string'&&kind.trim();
 const hasEditor=station!==null&&station!==undefined,hasNative=native!==null&&native!==undefined;
 const validEditor=!!editorRoute&&validFraction(station?.fraction);
 const validNative=!!nativeRoute&&validFraction(native?.fraction);
 if(hasEditor&&hasNative&&(!validEditor||!validNative||editorRoute.id!==nativeRoute.id||Math.abs(station.fraction-native.fraction)>1e-9))return {warning:'Conflicting explicit support host declarations; retained standalone'};
 if(hasEditor&&!validEditor||hasNative&&!validNative)return {warning:'Unresolved explicit support host; retained standalone'};
 const route=hasEditor?editorRoute:nativeRoute,fraction=hasEditor?station?.fraction:native?.fraction;
 if(!route||!validFraction(fraction)||!finite(point)||!validKind)return {};
 const [u,v]=route.nodes;if(!finite(u)||!finite(v))return {warning:'Unresolved support host geometry; retained standalone'};
 const q={x:u.x+(v.x-u.x)*fraction,y:u.y+(v.y-u.y)*fraction,z:u.z+(v.z-u.z)*fraction};
 const offset={x:point.x-q.x,y:point.y-q.y,z:point.z-q.z},mag=Math.hypot(offset.x,offset.y,offset.z),length=Math.hypot(v.x-u.x,v.y-u.y,v.z-u.z);
 const mismatch=()=>({warning:'Support station does not match source point; retained standalone'});
 const declared=station?.offsetMm,nativeDistance=native?.distanceMm;
 if(declared!==undefined&&(!finite(declared)||Math.hypot(declared.x-offset.x,declared.y-offset.y,declared.z-offset.z)>1e-6))return mismatch();
 if(nativeDistance!==undefined&&(!Number.isFinite(nativeDistance)||Math.abs(nativeDistance-mag)>1e-6))return mismatch();
 if(mag<=1e-6)return {route,fraction};
 // Explicitly stated transverse distance or vector must corroborate the
 // measured offset. A wrong longitudinal station cannot become a shoe.
 if(!(length>0)||Math.abs((offset.x*(v.x-u.x)+offset.y*(v.y-u.y)+offset.z*(v.z-u.z))/length)>1e-6||declared===undefined&&nativeDistance===undefined)return mismatch();
 return {route,fraction,offsetMm:offset};
}
