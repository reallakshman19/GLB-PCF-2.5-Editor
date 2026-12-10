import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createCatalogueLibrary} from '../data/catalogue/library.js';
import {useMatchingPipeEndOds,useMatchingPipeEndWalls} from '../data/catalogue/pipe-end-authority.js';
import {projectCatalogueRow} from '../data/catalogue/project-row.js';
import {PCD_REVISION} from '../data/catalogue/source-pin.js';
const lib=createCatalogueLibrary({read:async name=>JSON.parse(await readFile(new URL('../data/catalogue/snapshot/'+name,import.meta.url),'utf8'))});
const cases=[
 [
  "PIPE",
  "PIPE|NPS2|SCH40",
  "Pipe/PIPE40.csv",
  10,
  [
   [
    "odMm",
    3
   ],
   [
    "wallThicknessMm",
    4
   ],
   [
    "weightKgPerM",
    7
   ]
  ]
 ],
 [
  "FITTING",
  "FITTING|ELBOW_90|NPS2|SCH40|METRIC",
  "Ftbw/90Elbow40.csv",
  10,
  [
   [
    "odMm",
    3
   ],
   [
    "centerToEnd",
    5
   ],
   [
    "weight",
    6
   ]
  ]
 ],
 [
  "FITTING",
  "FITTING|TEE_REDUCING|NPS2x1|SCH40|METRIC",
  "Ftbw/ReducingTee40.csv",
  10,
  [
   [
    "runCenterToEnd",
    4
   ],
   [
    "branchCenterToEnd",
    9
   ],
   [
    "weight",
    48
   ]
  ]
 ],
 [
  "FLANGE",
  "FLANGE|WN|NPS2|CL150|METRIC",
  "Flan/Flg150.csv",
  10,
  [
   [
    "flangeOdMm",
    3
   ],
   [
    "length",
    9
   ],
   [
    "flangeBoltCircleMm",
    19
   ]
  ]
 ],
 [
  "VALVE",
  "VALVE|GATE|FLANGED|NPS2|CL150|RF",
  "Vlfl/VLV1150.csv",
  10,
  [
   [
    "length",
    3
   ],
   [
    "weight",
    11
   ]
  ]
 ],
 [
  "REDUCER",
  "REDUCER|ECCENTRIC|NPS3|NPS2|SCH40",
  "Ftbw/Reducers40.csv",
  12,
  [
   [
    "odMm",
    3
   ],
   [
    "length",
    12
   ],
   [
    "weight",
    51
   ]
  ]
 ],
 [
  "FLANGE",
  "FLANGE|BLIND|NPS2|CL150|METRIC",
  "Flan/Flg150.csv",
  10,
  [
   [
    "length",
    35
   ]
  ]
 ]
];
for(const [family,id,path,row,fields] of cases){
 const record=(await lib.loadFamily(family)).find(r=>r.id===id);assert.ok(record,id);
 const csv=(await readFile(new URL('../.pcd-upstream/docs/Pipedata/Database/'+path,import.meta.url),'utf8')).split(/\r?\n/).map(l=>l.split(','));
 for(const [field,column] of fields)test('IR13 source '+id+' '+field,()=>{const raw=csv[row-1][column-1];assert.ok(raw&&Number.isFinite(Number(raw)));const trace=record.fieldSources[field];assert.equal(record[field],Number(raw));assert.equal(trace.recordId,id);assert.equal(trace.revision,PCD_REVISION);assert.equal(trace.sourceRow,row);assert.ok(trace.source.endsWith(path));console.log('IR13_ORIGINAL_CELL '+JSON.stringify({id,field,path,row,column,value:record[field]}));});
}
test('IR13 real rounded reducer OD can be explicitly reconciled without changing original source',async()=>{const rows=await lib.loadFamily('REDUCER'),r=rows.find(x=>x.id==='REDUCER|ECCENTRIC|NPS3|NPS2|SCH40');assert.equal(r.odMm,89);assert.equal(r.matingPipeEnds.inlet.odMm,88.9);const selected=useMatchingPipeEndWalls(useMatchingPipeEndOds(r));assert.equal(selected.odMm,88.9);assert.equal(selected.reducerSmallOdMm,60.3);assert.equal(selected.wallThicknessMm,5.49);assert.equal(selected.reducerSmallWallThicknessMm,3.91);assert.equal(selected.fieldSources.odMm.previousFittingValue,89);assert.equal(r.odMm,89);assert.equal(r.wallThicknessMm,null);});
test('IR13 BW valve dimensions override contradictory facing field',()=>{const r=projectCatalogueRow({id:'explicit-input',endType:'BW',facing:'RF',faceToFaceRfMm:178,buttWeldLengthMm:216},'VALVE',new Map(),PCD_REVISION);assert.equal(r.length,216);assert.equal(r.fieldSources.length.sourceField,'buttWeldLengthMm');});
