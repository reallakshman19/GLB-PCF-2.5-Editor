import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeMasterRow,toVisibleRow} from '../data/masterdb-normalize.js';
import {createMasterDbStore} from '../data/masterdb-store.js';
const fields=["length","weight","angle","centerToEnd","tangentLength","runCenterToEnd","branchCenterToEnd","odMm","wallThicknessMm","branchOdMm","branchWallThicknessMm","flangeOdMm","flangeThicknessMm","flangeBoreMm","flangeHubBaseOdMm","flangeHubEndOdMm","flangeHubLengthMm","flangeBoltCircleMm","flangeBoltHoleMm","flangeBoltCount","flangeBoltClockDeg","valveBodyOdMm","valveBoreMm","valveEndOdMm","valveBodyLengthMm","valveEndLengthMm","faceToFaceMm","reducerSmallOdMm","reducerSmallWallThicknessMm"];
test('IR: all numeric engineering fields survive the contract and visible roundtrip',()=>{
 const values=Object.fromEntries(fields.map((k,i)=>[k,i+1]));
 const row={id:'IR-PHYSICAL',component:'FLANGE',size:'100',valveProfile:'GATE',...values};
 const normalized=normalizeMasterRow(row),round=normalizeMasterRow(toVisibleRow(normalized));
 for(const key of fields){assert.equal(normalized[key],values[key],key);assert.equal(round[key],values[key],key);}
 assert.equal(round.valveProfile,'GATE');
 const store=createMasterDbStore();store.replaceRows([row],{persist:false});
 for(const key of fields)assert.equal(store.getRows()[0][key],values[key],key);
});
test('IR: source flange dimensions and absent values are distinguished',()=>{
 const row=normalizeMasterRow({id:'IR-NPS4',component:'FLANGE',size:'100',rating:'150',flangeBoltCircleMm:190.5,flangeBoltHoleMm:19.05,flangeBoltCount:8,flangeBoreMm:null,flangeBoltClockDeg:0});
 assert.equal(row.flangeBoltCircleMm,190.5);assert.equal(row.flangeBoltHoleMm,19.05);assert.equal(row.flangeBoltCount,8);assert.equal(row.flangeBoreMm,null);assert.equal(row.flangeBoltClockDeg,0);
 assert.equal(normalizeMasterRow({...row,flangeBoltHoleMm:'not numeric'}).flangeBoltHoleMm,null);
});
