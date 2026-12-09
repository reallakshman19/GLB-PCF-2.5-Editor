import * as THREE from 'three';
// Affine image of the actual unit wall's local AABB. This is equivalent
// to transforming all eight corners, but reads each packed instance matrix
// once, with no per-instance Matrix4, Box3, sphere or vector allocation.
// The resulting enclosing sphere is conservative for the full tessellation.
export function updatePipePageBounds(page,radius){
 const mesh=page.mesh,shape=page.shape.near;
 if(!shape.boundingBox)shape.computeBoundingBox();
 const source=shape.boundingBox,min=source.min,max=source.max;
 const cx=(min.x+max.x)/2,cy=(min.y+max.y)/2,cz=(min.z+max.z)/2;
 const hx=(max.x-min.x)/2,hy=(max.y-min.y)/2,hz=(max.z-min.z)/2;
 const a=mesh.instanceMatrix.array,box=mesh.boundingBox||new THREE.Box3();box.makeEmpty();
 let maxRadius=0;
 for(let i=0;i<page.items.length;i++){
  const k=i*16,x=a[k]*cx+a[k+4]*cy+a[k+8]*cz+a[k+12],y=a[k+1]*cx+a[k+5]*cy+a[k+9]*cz+a[k+13],z=a[k+2]*cx+a[k+6]*cy+a[k+10]*cz+a[k+14];
  const rx=Math.abs(a[k])*hx+Math.abs(a[k+4])*hy+Math.abs(a[k+8])*hz,ry=Math.abs(a[k+1])*hx+Math.abs(a[k+5])*hy+Math.abs(a[k+9])*hz,rz=Math.abs(a[k+2])*hx+Math.abs(a[k+6])*hy+Math.abs(a[k+10])*hz;
  box.min.x=Math.min(box.min.x,x-rx);box.min.y=Math.min(box.min.y,y-ry);box.min.z=Math.min(box.min.z,z-rz);
  box.max.x=Math.max(box.max.x,x+rx);box.max.y=Math.max(box.max.y,y+ry);box.max.z=Math.max(box.max.z,z+rz);
  maxRadius=Math.max(maxRadius,radius(page.items[i].comp));
 }
 // Tiny outward rounding margin in local coordinates prevents loss of an
 // edge hit due to differing floating-point operation ordering.
 if(!box.isEmpty())box.expandByScalar(Number.EPSILON*16*Math.max(1,Math.abs(box.min.x),Math.abs(box.min.y),Math.abs(box.min.z),Math.abs(box.max.x),Math.abs(box.max.y),Math.abs(box.max.z)));
 mesh.boundingBox=box;mesh.boundingSphere=box.getBoundingSphere(mesh.boundingSphere||new THREE.Sphere());page.maxRadius=maxRadius;return box;
}
