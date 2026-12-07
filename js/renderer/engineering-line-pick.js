// Ray intersections with lines are sorted by depth by Three.js. In a plan
// projection neighboring pipes may have the same depth or a tiny Z difference.
// Prefer actual cursor proximity for engineering line views; keep the nearest
// surface hit if it precedes the lines. Exact projected ties retain depth order.
export function rankEngineeringLineHit(intersects,ray){
 const first=intersects[0];if(!first?.object?.isLine||!first.point)return first;
 let best=first,score=ray.distanceSqToPoint(first.point);
 for(let i=1;i<intersects.length;i++){
  const candidate=intersects[i];if(!candidate.object?.isLine||!candidate.point)continue;
  const distance=ray.distanceSqToPoint(candidate.point);
  if(distance<score-1e-10||(Math.abs(distance-score)<=1e-10&&candidate.distance<best.distance)){best=candidate;score=distance;}
 }
 return best;
}
