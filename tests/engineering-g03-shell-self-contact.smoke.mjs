import test from 'node:test';
import assert from 'node:assert/strict';
import {closedShellGroups} from '../core/engineering/closed-shell-containment.js';
import {materialShells} from '../core/engineering/material-shell-topology.js';
import {solidMeshBoolean} from '../core/engineering/solid-mesh-boolean.js';
import {signedShellIntersectionVolume} from '../core/engineering/signed-shell-intersection.js';
import {convexIntersectionVolume} from '../core/engineering/convex-solid-intersection.js';
function box(){const p=[[0,0,0],[2,0,0],[2,2,0],[0,2,0],[0,0,2],[2,0,2],[2,2,2],[0,2,2]],f=[[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];return {p,f};}
const fixture=(fold=false,offset=0)=>{const {p,f}=box();if(fold)p[6]=[1,1,-1];return f.map(ids=>({points:ids.map(i=>p[i].map((v,k)=>v+(k===0?offset:0)))}));};
test('G03D3 CF01 edge-manifold but folded shell cannot declare material or Boolean volume',async()=>{
 const a=fixture(true),b=fixture(false,5),groups=closedShellGroups(a);assert.equal(groups.length,1);
 assert.throws(()=>materialShells(groups,{eps:1e-7,consume(){}}),/self-intersection/);
 const result=solidMeshBoolean(a,b,'union');assert.equal(result.complete,false);assert.match(result.warning,/self-intersection/);
 assert.equal(await signedShellIntersectionVolume(a,b),null);assert.equal(convexIntersectionVolume(a,b),null);
});
test('G03D3 GF01 valid shell retains exact volume and disjoint union, no adjacent-face false positive',()=>{
 const a=fixture(),b=fixture(false,5),result=solidMeshBoolean(a,b,'union');assert.equal(result.complete,true,result.warning);assert.ok(Math.abs(result.volumeM3-16)<1e-8);
 assert.ok(Math.abs(materialShells(closedShellGroups(a),{eps:1e-7,consume(){}}).volume-8)<1e-8);
});

import {incidentTrianglesCross} from '../core/engineering/incident-triangle-intersection.js';
test('G03D4 incident crossing predicate distinguishes real shared vertex and edge from interior intersection',()=>{const a=[[0,0,0],[2,0,0],[0,2,0]];for(const [name,b,expected] of [["CF01 coplanar overlapping edge",[[0,0,0],[2,0,0],[1,1,0]],true],["CF02 shared vertex transverse intersection",[[0,0,0],[1,1,-1],[1,1,1]],true],["CF03 valid shared fold",[[0,0,0],[2,0,0],[0,0,2]],false],["GF01 opposite coplanar faces",[[0,0,0],[2,0,0],[0,-2,0]],false],["GF02 shared point only",[[0,0,0],[-1,0,1],[0,-1,1]],false]])assert.equal(incidentTrianglesCross(a,b,1e-7),expected,name);});

test('G03D4 acute coplanar adjacent triangles and noncoplanar shared edge do not create false crossings',()=>{
 const a=[[0,0,0],[1,0,0],[1,1e-5,0]],b=[[0,0,0],[1,0,0],[1,-1e-5,0]],c=[[0,0,0],[1,0,0],[1,1e-5,1e-6]];assert.equal(incidentTrianglesCross(a,b,1e-7),false);assert.equal(incidentTrianglesCross(a,c,1e-7),false);
 const overlap=[[0,0,0],[1,0,0],[.5,5e-6,0]];assert.equal(incidentTrianglesCross(a,overlap,1e-7),true);
});

test('ROI-A incident crossings below former eight-weld halo, both orders and translated origin',()=>{
 const eps=1e-7,a=[[0,0,0],[2e-6,0,0],[0,2e-6,0]];
 for(const b of [[[0,0,0],[3e-7,3e-7,1e-6],[3e-7,3e-7,-1e-6]],[[0,0,0],[5e-7,0,1e-6],[5e-7,0,-1e-6]]]){
  assert.equal(incidentTrianglesCross(a,b,eps),true);
  assert.equal(incidentTrianglesCross(b,a,eps),true);
  const move=t=>t.map(p=>p.map((v,i)=>v+[100,200,300][i]));
  assert.equal(incidentTrianglesCross(move(a),move(b),eps),true);
 }
 const acute=[[0,0,0],[1,1e-5,0],[1,2e-5,0]],other=[[0,0,0],[1,-1e-5,0],[1,-2e-5,0]];
 assert.equal(incidentTrianglesCross(acute,other,eps),false);
});
test('ROI-A collapsed authored face is not silently discarded from a closed source shell',()=>{
 const rows=fixture();assert.equal(closedShellGroups(rows).length,1);
 assert.equal(closedShellGroups([...rows,{points:[[0,0,0],[0,0,0],[1,0,0]]}]),null);
 assert.equal(solidMeshBoolean([...rows,{points:[[0,0,0],[0,0,0],[1,0,0]]}],fixture(false,5),'union').complete,false);
});
