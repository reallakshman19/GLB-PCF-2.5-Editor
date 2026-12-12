// Reproducible snapshot of upstream runtime packs; no copied hand-authored catalogue.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {recoverFlangeFamily} from './pcd-flange-source-columns.mjs';
import {PCD_REVISION,PCD_REPOSITORY,PCD_FAMILIES} from '../data/catalogue/source-pin.js';
const source=resolve(process.argv[2]||'.pcd-upstream');
const target=resolve(process.argv[3]||'data/catalogue/snapshot');
const head=execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(head!==PCD_REVISION)throw Error('PipeComponentData revision mismatch: '+head);
const {canonicalCatalogRows,catalogIdentityConflicts}=await import(pathToFileURL(join(source,'src/db/runtimeCatalog.js')).href);
const json=async p=>JSON.parse(await readFile(join(source,p),'utf8'));
const db=await json('pipetools/data/db-index.json');
const publicIndex=await json('data/indexes/component-search.index.json');
const publicIds=new Set(publicIndex.entries.map(e=>e.id));
const manifest={schema:'editor-pcd-snapshot/v1',repository:PCD_REPOSITORY,revision:head,families:[],publicEntries:publicIndex.entries.length,publicUnique:publicIds.size,publicDuplicateEntries:publicIndex.entries.length-publicIds.size};
const allIds=new Set();
await mkdir(target,{recursive:true});
for(const family of PCD_FAMILIES){
 const entry=db.families.find(x=>x.family===family);
 if(!entry)throw Error('Missing upstream family '+family);
 const packs=await Promise.all(entry.repositoryPaths.map(json));
 const raw=packs.flatMap(p=>p.rows);
 const canonical=canonicalCatalogRows(raw),rows=family==='FLANGE'?await recoverFlangeFamily(canonical,p=>readFile(join(source,p),'utf8')):canonical;
 const conflicts=catalogIdentityConflicts(raw);
 const conflictIds=new Set(conflicts.map(c=>c.id));
 for(const row of rows){if(!row.id||allIds.has(row.id))throw Error('Invalid or cross-family duplicate ID: '+row.id);allIds.add(row.id);}
 const data={family,revision:head,rows,conflicts:conflicts.map(c=>({id:c.id,differences:c.differences}))};
 const serialized=JSON.stringify(data);
 const file=family.toLowerCase()+'.json';
 await writeFile(join(target,file),serialized);
 manifest.families.push({family,file,rowCount:rows.length,advertisedRows:entry.rowCount,sourceRows:raw.length,publicMatches:rows.filter(r=>publicIds.has(r.id)).length,conflictingIds:conflictIds.size,sha256:createHash('sha256').update(serialized).digest('hex')});
}
manifest.rows=allIds.size;
manifest.runtimeOnly=[...allIds].filter(id=>!publicIds.has(id)).length;
manifest.publicOnlyIds=[...publicIds].filter(id=>!allIds.has(id));
manifest.publicOnly=manifest.publicOnlyIds.length;
await writeFile(join(target,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('CATALOGUE_SNAPSHOT '+JSON.stringify(manifest));
