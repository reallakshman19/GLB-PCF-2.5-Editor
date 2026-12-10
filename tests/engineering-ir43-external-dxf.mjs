import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DocumentAuthority} from '../runtime/cad/document-authority.js';
import {EditGeometryCommand,GripEditCommand} from '../core/commands/cad/index.js';
const dir=process.argv[2],ledger=JSON.parse(readFileSync(join(dir,'ledger.json'),'utf8'));
for(const [i,pair] of ledger.entries()){
 const a=new DocumentAuthority();a.open({source:readFileSync(join(dir,'ir43-'+i+'-external.dxf')),documentId:'IR43-'+i});
 assert.equal(a.document.readOnly,false);
 for(const {handle,type} of pair){const e=a.document.entities.find(e=>e.handle===handle);assert.equal(e.type,type);const g=e.geometry;let command;
  if(type==='LINE'){assert.equal(g.end.x,125);command=new EditGeometryCommand(e.id,{end:{x:150}});}
  else if(type==='CIRCLE'){assert.equal(g.radius,30);command=new EditGeometryCommand(e.id,{radius:35});}
  else if(type==='ARC'){assert.equal(g.endAngle,105);command=new EditGeometryCommand(e.id,{endAngle:120});}
  else if(type==='INSERT'){assert.equal(g.rotation,15);assert.equal(g.scale.x,1.5);command=new EditGeometryCommand(e.id,{rotation:30,scale:{x:2}});}
  else{assert.equal(g.vertices[1].x,125);command=new GripEditCommand(e.id,1,{x:150,y:g.vertices[1].y,z:g.vertices[1].z??g.elevation??0});}
  a.executeLocalCommand(command);
 }
 const bytes=a.save().bytes;writeFileSync(join(dir,'ir43-'+i+'-app.dxf'),bytes);
 const reopened=new DocumentAuthority();reopened.open({source:bytes,documentId:'IR43-'+i});assert.equal(reopened.document.readOnly,false);assert.deepEqual(reopened.document.entities.map(e=>e.handle),a.document.entities.map(e=>e.handle));console.log('IR43_APP_REOPEN',i,'PASS');
}
