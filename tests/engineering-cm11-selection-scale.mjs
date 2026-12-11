// Exercise the real production batch attributes in the mounted main
// viewport; BufferAttribute.version is incremented by actual upload writes.
export async function runSelectionScale({renderer:r,routeId,probe}){
 const results=[],ids=['s100','s101'].map(id=>'route:'+routeId+':seg:'+id);
 for(const profile of ['draft2d','3d']){
  r.applyVisualProfile(profile);r.renderNow();const batch=r._pipeBatches;
  const entries=ids.map(id=>batch.entries.get(id));if(entries.some(e=>!e))throw Error('Selection fixture absent');
  const attributes=[...new Set(entries.flatMap(e=>profile==='3d'?[e.page.mesh.instanceColor]:e.page.layers.map(l=>l.mesh.geometry.getAttribute('color'))))];
  if(attributes.some(a=>!a))throw Error('Production color buffers absent');
  const version=()=>attributes.reduce((n,a)=>n+a.version,0);
  for(const mode of ['unchanged','changed']){
   batch.select([ids[0]]);batch.setHover(ids[0]);const initial=version(),times=[];
   for(let i=0;i<30;i++){const id=mode==='unchanged'?ids[0]:ids[(i+1)%2],before=version(),t=performance.now();batch.select([id]);batch.setHover(id);times.push(performance.now()-t);
    if(batch.selected.size!==1||!batch.selected.has(id)||batch.hover!==id)throw Error('Selection identity changed');
    if(mode==='unchanged'&&version()!==before)throw Error('Redundant GPU upload');if(mode==='changed'&&version()<=before)throw Error('Changed selection not published');
   }
   const versions=version()-initial;r.renderNow();await probe('selection-'+profile+'-'+mode);results.push({profile,mode,operations:times.length,versions,times});
  }
  batch.select([]);batch.setHover(null);
 }
 r.applyVisualProfile('draft2d');r.setView('plan');r.renderNow();return results;
}
