import {effectiveTolerance,simplifyTolerance} from './adaptive-tolerances.js';
import {verifyFiniteReplacement} from './finite-deviation.js';
import {requiredJunctions,explicitJunctionsPresent,junctionReplacement} from './junction-topology.js';
import {douglasPeucker} from './shape-fitters.js';

// Verify a single candidate while its ordered source path is live.
export function verifyOcrProposal(candidate,path,junctions,byId,opts,stats){
  if(candidate.type==='MTEXT')return candidate;
    const required=requiredJunctions(candidate,junctions.bySource);
    let spec=candidate;
    if(!explicitJunctionsPresent(spec,required)){
      spec=junctionReplacement(candidate,path,required);
      stats.junctionFallbackCount++;
      if(!spec){stats.retainedPathSourceCount+=candidate.sourceIds.length;return null;}
    }
    const tolerance=spec.fitTolerance??effectiveTolerance(spec.type,opts);
    let proof=verifyFiniteReplacement(spec,byId,tolerance);
    if(!proof.ok){
      if(path){
        stats.curveFallbackCount++;
        for(const pts of [douglasPeucker(path.pts,simplifyTolerance(path.opts),path.closed),path.pts]){
          const fallback={...candidate,type:'LWPOLYLINE',category:'POLYLINE',geometry:{vertices:pts.map(p=>({x:p.x,y:p.y,z:p.z??0,bulge:0})),closed:path.closed,elevation:pts[0]?.z??0},attributes:{flags:path.closed?1:0},rmsErr:0,fitTolerance:path.opts.polygonFitTol};
          if(!explicitJunctionsPresent(fallback,required))continue;
          const check=verifyFiniteReplacement(fallback,byId,fallback.fitTolerance);
          if(check.ok){spec=fallback;proof=check;break;}
        }
      }
      if(!proof.ok){stats.retainedPathSourceCount+=candidate.sourceIds.length;return null;}
    }
    spec.continuousDeviation=proof;
    return spec;

}
