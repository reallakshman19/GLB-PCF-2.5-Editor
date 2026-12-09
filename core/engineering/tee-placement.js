import {junctionFrame,junctionFits} from '../../geometry/physical-junction-surfaces.js';
// Validate known circular junction dimensions against the actual authored
// axes, in mm. Unknown walls remain unresolved rather than invented.
export function teePlacementWarning(center,runAxis,branchAxis,runLength,branchLength,dims){
 const offset=(u,d)=>({x:center.x+u.x*d,y:center.y+u.y*d,z:center.z+u.z*d});
 const f=junctionFrame(offset(runAxis,-runLength/2),offset(runAxis,runLength/2),offset(branchAxis,branchLength),center);
 if(!f)return 'Unresolved tee branch axis';
 const R=dims.odMm/2,r=dims.branchOdMm/2,wall=dims.wallThicknessMm,bwall=dims.branchWallThicknessMm;
 if(!(R>0&&r>0))return null;
 if(!junctionFits(f,R,r))return 'Tee outer junction exceeds authored face lengths or diameters';
 if(wall>0&&bwall>0&&!junctionFits(f,R-wall,r-bwall))return 'Tee bore junction exceeds authored face lengths or diameters';
 return null;
}
export function isObliqueBranch(a,b){return Math.abs(a.x*b.x+a.y*b.y+a.z*b.z)>1e-8;}
