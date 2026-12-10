// Preserve the two local-edit control routes, mix other routes with spatial
// trunk segments, genuine closed loops and branches in the same model.
export function mixedFullApplicationModel(count){
 const routes=[],connections=[];let loops=0,branches=0;
 for(let j=0;j<count/1000;j++){
  const id='scale-route-'+j,spec={size:'100',odMm:100,wallThicknessMm:5},nodes=[],segments=[];
  if(j<2){for(let i=0;i<=1000;i++)nodes.push({id:'n'+i,x:i*(j===0?1000:100),y:j*1000,z:0});for(let i=0;i<1000;i++)segments.push({id:'s'+i,from:'n'+i,to:'n'+(i+1),kind:'PIPE'});}
  else{
   const baseY=j*2000,z=j%2?300:600,add=(id,x,y,z)=>{nodes.push({id,x,y,z});return id;},edge=(from,to)=>segments.push({id:'s'+segments.length,from,to,kind:'PIPE'});
   let start=add('root',0,baseY,z);
   // 100 modules x 10 spans, connected trunk with 3D loops and branches.
   for(let i=0;i<100;i++){
    const x=i*1000,a=add(i+'a',x+250,baseY,z),b=add(i+'b',x+500,baseY,z),c=add(i+'c',x+750,baseY,z),d=add(i+'d',x+1000,baseY,z);
    edge(start,a);edge(a,b);edge(b,c);edge(c,d);start=d;
    const l=add(i+'l',x+500,baseY+150,z),m=add(i+'m',x+650,baseY+150,z+100),n=add(i+'n',x+650,baseY,z+100);
    edge(b,l);edge(l,m);edge(m,n);edge(n,b);loops++;
    const q=add(i+'q',x+750,baseY-150,z+100),w=add(i+'w',x+750,baseY-150,z+300);edge(c,q);edge(q,w);branches++;
   }
   // Different routes share an explicit coincident endpoint only at the
   // boundary of each pair, without merging coincident unrelated geometry.
   if(j>2&&j%2===1){
    const previous=routes[j-1],end=previous.nodes.find(n=>n.id==='99d'),root=nodes[0],dx=end.x-root.x,dy=end.y-root.y,dz=end.z-root.z;
    for(const n of nodes){n.x+=dx;n.y+=dy;n.z+=dz;}
    connections.push({id:'scale-link-'+j,a:{routeId:previous.id,nodeId:end.id},b:{routeId:id,nodeId:root.id}});
   }
  }
  routes.push({id,spec,nodes,segments,engineering:[]});
 }
 return {model:{routes,components:[],guides:[],connections},loops,branches};
}
