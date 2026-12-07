import test from 'node:test';
import assert from 'node:assert/strict';
import {componentQuantities} from '../core/engineering/engineering-quantities.js';
import {EngineeringInventory as QuantityInventory} from '../core/engineering/inventory.js';
test('analytic pipe quantities use explicit OD, wall and densities; unknown and zero remain distinct',()=>{
 const c={type:'PIPE',geometry:{ep1:{x:0,y:0,z:0},ep2:{x:600,y:800,z:0},odMm:200,wallThicknessMm:10},attributes:{'MATERIAL-DENSITY-KG-M3':7850,'FLUID-DENSITY-KG-M3':1000,'INSULATION-THICKNESS':20,'INSULATION-DENSITY-KG-M3':100}};
 const q=componentQuantities(c),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
 near(q.metalVolumeM3,Math.PI*(.1**2-.09**2));near(q.capacityM3,Math.PI*.09**2);near(q.externalAreaM2,Math.PI*.2);near(q.insulationVolumeM3,Math.PI*(.12**2-.1**2));near(q.dryMassKg,q.metalVolumeM3*7850);near(q.operatingMassKg,q.dryMassKg+q.capacityM3*1000+q.insulationVolumeM3*100);
 const missing=componentQuantities({...c,geometry:{...c.geometry,wallThicknessMm:undefined}});assert.equal(missing.dryMassKg,null);assert.equal(missing.operatingMassKg,null);assert.equal(missing.externalAreaM2,q.externalAreaM2);
 const empty=componentQuantities({...c,attributes:{...c.attributes,'FLUID-DENSITY-KG-M3':0,'INSULATION-THICKNESS':0,'INSULATION-DENSITY-KG-M3':undefined}});assert.equal(empty.contentsMassKg,0);assert.equal(empty.insulationMassKg,0);
 assert.equal(componentQuantities({type:'VALVE',attributes:{WEIGHT:123}}).dryMassKg,null);assert.equal(componentQuantities({type:'VALVE',attributes:{'DRY-MASS-KG':123}}).dryMassKg,123);
});
test('inventory quantity coverage and incremental removal are equivalent to clean recomputation',()=>{
 const make=(id,length,wall)=>({id,spec:{size:'150',odMm:200,wallThicknessMm:wall,materialDensityKgM3:7850,fluidDensityKgM3:0,insulationThickness:0},nodes:[{id:'a',x:0,y:0,z:0},{id:'b',x:length,y:0,z:0}],segments:[{id:'s',from:'a',to:'b',kind:'PIPE'}]});
 const a=make('a',1000,10),b=make('b',2000,undefined),c=make('a',3000,10),i=new QuantityInventory();
 i.updateRoute(a);i.updateRoute(b);let r=i.result();assert.equal(r.rows[0].count,2);assert.equal(r.rows[0].known.dryMassKg,1);assert.equal(r.rows[0].known.externalAreaM2,2);assert.equal(r.rows[0].known.contentsMassKg,1);
 i.updateRoute(c);i.removeRoute('b');const fresh=new QuantityInventory();fresh.updateRoute(c);r=i.result();const expected=fresh.result();assert.equal(r.rows[0].known.dryMassKg,1);assert.ok(Math.abs(r.rows[0].dryMassKg-expected.rows[0].dryMassKg)<1e-10);assert.equal(r.rows[0].count,1);i.removeRoute('a');assert.equal(i.result().quantities.dryMassKg.value,null);
});

import {engineeringAttributes} from '../core/engineering/engineering-properties.js';
import {newRouteSpec} from '../core/engineering/project-defaults.js';
import {effectiveSpecification,setRouteSpecificationProperty} from '../core/engineering/specification-registry.js';
test('material substitution cannot silently carry density of a different material',()=>{
 const base={material:'CS',materialDensityKgM3:7850,insulation:'A',insulationDensityKgM3:100};
 assert.equal(engineeringAttributes(base,{material:'SS'})['MATERIAL-DENSITY-KG-M3'],undefined);
 assert.equal(engineeringAttributes(base,{material:'SS',materialDensityKgM3:8000})['MATERIAL-DENSITY-KG-M3'],8000);
 assert.equal(newRouteSpec(base,{material:'SS'}).materialDensityKgM3,undefined);
 assert.equal(effectiveSpecification(base,{insulation:'B'}).insulationDensityKgM3,undefined);
 const r={spec:{...base}};setRouteSpecificationProperty(r,'material','SS');assert.equal(r.spec.materialDensityKgM3,undefined);
});
