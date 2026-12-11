const diff=(a,b)=>[a.x-b.x,a.y-b.y,a.z-b.z],norm=v=>Math.hypot(...v),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const point=(p,v,k)=>({x:p.x+v[0]*k,y:p.y+v[1]*k,z:p.z+v[2]*k});
const positive=v=>Number.isFinite(Number(v))&&Number(v)>0?Number(v):null;
export function bendDimensions(resolved={},payload={}){
 return resolved.id?{centerToEnd:resolved.centerToEnd,expectedAngle:resolved.angle,odMm:resolved.odMm}:{centerToEnd:payload.centerToEnd??resolved.centerToEnd,radiusMm:payload.radiusMm??resolved.radiusMm??payload.length??resolved.length,expectedAngle:payload.angle??resolved.angle,odMm:payload.odMm??resolved.odMm};
}
export function circularBend(a,c,b,dimensions={}){
 const fail=warning=>({warning});
 if(![a,b,c].every(p=>p&&[p.x,p.y,p.z].every(Number.isFinite)))return fail('Bend corner unresolved');
 const u=diff(c,a),v=diff(b,c),l=norm(u),r=norm(v);if(l<=1e-6||r<=1e-6)return fail('Bend spans degenerate');
 const angle=Math.acos(Math.max(-1,Math.min(1,dot(u,v)/(l*r)))),deg=angle*180/Math.PI;
 if(angle<=1e-8||Math.PI-angle<=1e-8)return fail('Bend angle degenerate');
 if(dimensions.expectedAngle!=null&&dimensions.expectedAngle!==''&&Math.abs(deg-Number(dimensions.expectedAngle))>1e-4)return fail('Bend angle differs from actual corner');
 const factor=Math.tan(angle/2),t=positive(dimensions.centerToEnd),radius=positive(dimensions.radiusMm),trim=t??(radius?radius*factor:null);
 if(!(trim>0))return fail('Bend tangent unavailable; enter physical radius or centre-to-end');
 if(t&&radius&&Math.abs(t-radius*factor)>1e-6)return fail('Bend radius and tangent contradict each other');
 if(trim>=Math.min(l,r)-1e-6)return fail('Bend tangent exceeds adjacent pipe');
 const R=trim/factor;if(positive(dimensions.odMm)&&R<=Number(dimensions.odMm)/2)return fail('Bend radius does not accommodate pipe OD');
 return {ep1:point(c,u,-trim/l),ep2:point(c,v,trim/r),cp:{...c},angle:deg,centerToEnd:trim,radiusMm:R,arcLengthMm:R*angle};
}
