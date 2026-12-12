import {toThree,SCALE} from '../../geometry/pipe-geometry.js';
import {plateDirections,finiteVector} from '../../core/engineering/physical-frame-transform.js';
// Read actual physical preview vertices in world coordinates, not input labels.
// Only explicitly authored rectangular support and axisymmetric valve profiles
// are measured here; other physical forms retain the ordinary preview.
export function measureRenderedProfile(T,root,c){
 const g=c.geometry||{},valve=c.type==='VALVE'&&g.valveProfile==='AXISYMMETRIC',plate=c.type==='SUPPORT'&&g.supportProfile==='RECTANGULAR_PLATE';
 if(!valve&&!plate)return null;
 const frame=plate?plateDirections(g):null;if(plate&&(!frame||!finiteVector(g.origin))||valve&&(!finiteVector(g.ep1)||!finiteVector(g.ep2)))return null;
 const axes=valve?[toThree(g.ep2).sub(toThree(g.ep1)).normalize()]:[toThree(frame.direction).normalize(),toThree(frame.normal).normalize()];
 if(plate)axes.push(axes[1].clone().cross(axes[0]).normalize());
 if(axes.some(a=>!a.lengthSq()))return null;
 const origin=toThree(valve?g.ep1:g.origin),min=axes.map(()=>Infinity),max=axes.map(()=>-Infinity),v=new T.Vector3();let count=0,minRadius=Infinity,maxRadius=0;const radial=new T.Vector3(),rings=[];
 root.updateWorldMatrix(true,true);
 root.traverse(n=>{const a=n.geometry?.getAttribute('position');if(!a||!(valve?n.geometry.userData.physicalWall:n.geometry.userData.physicalSolid))return;
  for(let i=0;i<a.count;i++){v.fromBufferAttribute(a,i).applyMatrix4(n.matrixWorld).sub(origin);count++;for(let k=0;k<axes.length;k++){const q=v.dot(axes[k]);min[k]=Math.min(min[k],q);max[k]=Math.max(max[k],q);}
   if(valve){const axial=v.dot(axes[0]),r=radial.copy(v).addScaledVector(axes[0],-axial).length();minRadius=Math.min(minRadius,r);maxRadius=Math.max(maxRadius,r);rings.push([axial,r]);}
  }
 });
 if(!count)return null;
 const spans=max.map((q,k)=>(q-min[k])/SCALE);
 if(!valve)return {vertices:count,lengthMm:spans[0],thicknessMm:spans[1],widthMm:spans[2]};
 const result={vertices:count,faceToFaceMm:spans[0],bodyOdMm:2*maxRadius/SCALE,boreMm:2*minRadius/SCALE};
 // Resolve the actual maximum-radius plateau only when distinguishable at
 // the mesh's Float32 coordinate resolution.
 const tol=Math.max(1e-8,maxRadius*1e-5,Math.max(Math.abs(origin.x),Math.abs(origin.y),Math.abs(origin.z))*2**-22);
 if(Number.isFinite(g.valveEndOdMm)&&maxRadius-g.valveEndOdMm*SCALE/2>2*tol){let lo=Infinity,hi=-Infinity;for(const [s,r] of rings)if(maxRadius-r<=tol){lo=Math.min(lo,s);hi=Math.max(hi,s);}if(hi>lo)result.bodyLengthMm=(hi-lo)/SCALE;}
 return result;
}
