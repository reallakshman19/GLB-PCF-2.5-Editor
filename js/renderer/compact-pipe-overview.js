// Exact render-only union of consecutive, contiguous, same-route,
 // same-color collinear spans. Never changes the engineering record set,
 // physical picking pages, export, or geometry-derived quantities.
export function compactOverviewRuns(items,origin){
 const positions=[],colors=[];let run=null;
 const append=()=>{if(!run)return;
  const {a,b,r,g,c}=run;
  positions.push(a.y*.001-origin.x,a.z*.001-origin.y,a.x*.001-origin.z,b.y*.001-origin.x,b.z*.001-origin.y,b.x*.001-origin.z);
  colors.push(r,g,c,r,g,c);
 };
 for(const e of items){
  const {ep1:a,ep2:b}=e.comp.geometry,route=e.comp.attributes?.ROUTE_ID,attr=e.page.mesh.instanceColor.array,k=e.slot*3,r=attr[k],g=attr[k+1],c=attr[k+2];
  const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z;
  if(run&&route!=null&&run.route===route&&run.r===r&&run.g===g&&run.c===c&&run.b.x===a.x&&run.b.y===a.y&&run.b.z===a.z&&
   run.dx*dy===run.dy*dx&&run.dx*dz===run.dz*dx&&run.dy*dz===run.dz*dy&&run.dx*dx+run.dy*dy+run.dz*dz>0){
   run.b=b;continue;
  }
  append();run={a,b,route,r,g,c,dx,dy,dz};
 }
 append();return {positions,colors,count:positions.length/6};
}
