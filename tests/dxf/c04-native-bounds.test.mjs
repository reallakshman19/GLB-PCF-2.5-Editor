import test from 'node:test';
import assert from 'node:assert/strict';
import { inverseAffine, multiplyAffine, identityAffine, affinePoint, affineMetrics, conicBasis, conicPoint } from '../../geometry/cad/affine3d.js';
import { computeItemBounds, computePolylineBounds } from '../../formats/dxf/spatial/entity-bounds.js';
import { sourcePaths, pathBoundsPoints } from '../../formats/dxf/spatial/native-selection-geometry.js';
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),a+' != '+b);
const point=(x,y,z=0)=>({x,y,z});
test('affine inverse handles shear reflection translation and unequal small scales',()=>{
 const m=[2,0.3,0,5,0,-3,0.2,-2,0,0,0.5,7];
 const inv=inverseAffine(m);
 for(const v of [multiplyAffine(m,inv),multiplyAffine(inv,m)])v.forEach((n,i)=>near(n,identityAffine()[i]));
 const p=point(2,3,4),q=affinePoint(affinePoint(p,m),inv);
 for(const k of ['x','y','z'])near(q[k],p[k]);
 assert.throws(()=>inverseAffine([1,0,0,0,0,0,0,0,0,0,1,0]));
 assert.equal(affineMetrics([1e-9,0,0,0,0,2e-9,0,0,0,0,1,0]).similarity,false);
});
test('tilted partial ellipse bounds share exact native selection extrema',()=>{
 const e={type:'ELLIPSE',geometry:{center:point(5,6,7),majorAxis:point(3,0,4),extrusion:point(-4,0,3),ratio:0.2,startParam:0,endParam:Math.PI/2}};
 const b=computeItemBounds(e),basis=conicBasis(e),pts=sourcePaths(e).flatMap(pathBoundsPoints);
 assert.ok(b.valid);
 for(const k of ['x','y','z']){near(b.min[k],Math.min(...pts.map(p=>p[k])));near(b.max[k],Math.max(...pts.map(p=>p[k])));}
 near(b.min.x,5);near(b.max.x,8);near(b.min.y,6);near(b.max.y,7);near(b.min.z,7);near(b.max.z,11);
 for(let i=0;i<=1000;i++){const p=conicPoint(basis,i*Math.PI/2000);for(const k of ['x','y','z'])assert.ok(p[k]>=b.min[k]-1e-9&&p[k]<=b.max[k]+1e-9);}
});
test('signed bulge bounds include extrema between samples and single vertex',()=>{
 const a=point(0,0),b=point(2,1);
 const e={type:'LWPOLYLINE',geometry:{vertices:[{...a,bulge:-1},b],closed:false}};
 const box=computeItemBounds(e),raw=computePolylineBounds(e.geometry.vertices);
 near(box.max.y,raw.max.y);near(box.max.y,0.5+Math.sqrt(5)/2);
 const single=computePolylineBounds([point(8,9,2)]);assert.ok(single.valid);near(single.min.x,8);
});
test('spline conservative bounds use control points rather than fit points',()=>{
 const b=computeItemBounds({type:'SPLINE',geometry:{controlPoints:[point(0,0),point(4,10),point(8,0)],fitPoints:[point(0,0),point(8,0)]}});
 near(b.max.y,10);
});

test('degenerate conics remain readable without breaking selection',()=>{
 const e={type:'CIRCLE',geometry:{center:point(2,3,4),radius:0}};
 const p=sourcePaths(e);assert.equal(p.length,1);near(p[0].a.x,2);
 assert.equal(sourcePaths({type:'ELLIPSE',geometry:{center:point(0,0),majorAxis:point(1,0),ratio:0}}).length,0);
});
