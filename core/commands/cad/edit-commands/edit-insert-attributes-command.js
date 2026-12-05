import {CadCommand} from '../cad-command.js';
import {ChangeSet,snapshotEntityState,restoreEntityState} from '../change-set.js';
/** Follow only a private affine wrapper with one native INSERT child.
 * Never change attributes through an ordinary shared block definition.
 */
export function resolveOwnedAttributeInsert(root,doc){
 let e=root;const seen=new Set();
 while(e?.type==='INSERT'&&!(e.attributes.attribs||[]).length){
  const name=e.attributes.blockName;if(!/^CAD_AFFINE_/i.test(name||'')||seen.has(name.toUpperCase()))break;
  seen.add(name.toUpperCase());
  const b=doc.getBlock(name),children=(b?.entities||[]).filter(c=>!c.state?.deleted);
  if(children.length!==1||children[0].type!=='INSERT')break;
  const all=[...(doc.entities||[]),...(doc.blockRecords||[]).flatMap(b=>b.entities||[])];
  const refs=all.filter(c=>!c.state?.deleted&&c.type==='INSERT'&&c.attributes.blockName?.toUpperCase()===name.toUpperCase());
  if(refs.length!==1||refs[0]!==e||(e.attributes.rows??1)!==1||(e.attributes.columns??1)!==1)break;
  e=children[0];
 }
 return e;
}
export class EditInsertAttributesCommand extends CadCommand{
 constructor(entityId,updates){super({name:'EDIT_INSERT_ATTRIBUTES',description:'Edit owned INSERT attributes'});this.entityId=entityId;this.updates={...updates};this.beforeSnapshot=null;}
 transactionEntityIds(doc){const root=doc.getEntity(this.entityId),owner=resolveOwnedAttributeInsert(root,doc);return owner&&owner!==root?[owner.id]:[];}
 validateOperands(doc){
  const root=doc.getEntity(this.entityId);if(root?.type!=='INSERT')throw Error('INSERT root required');
  const e=resolveOwnedAttributeInsert(root,doc),attrs=e.attributes.attribs||[];
  for(const [tag,text] of Object.entries(this.updates)){
   if(typeof text!=='string'||/[\r\n\0]/.test(text))throw Error('Single-line attribute text required');
   if(attrs.filter(a=>String(a.attributes.tag).toUpperCase()===tag.toUpperCase()).length!==1)throw Error('Attribute tag is missing or ambiguous: '+tag);
  }
 }
 execute(doc){
  this.validate(doc);const root=doc.getEntity(this.entityId),e=resolveOwnedAttributeInsert(root,doc),cs=new ChangeSet(this.name);
  this.beforeSnapshot=snapshotEntityState(e);let changed=false;
  for(const [tag,text] of Object.entries(this.updates)){
   const a=e.attributes.attribs.find(a=>String(a.attributes.tag).toUpperCase()===tag.toUpperCase());
   if(a.attributes.text===text)continue;
   a.attributes.text=text;if(a.source.affineNativePayload?.length)a.source.affineTextOverride=text;a.markModified();changed=true;
  }
  if(changed){e.markModified();cs.addModified(e.id,e,this.beforeSnapshot,snapshotEntityState(e));if(e!==root){cs.addModified(root.id,root);cs.addResource('block',e.definitionId||root.attributes.blockName);}}
  this.executed=true;return cs;
 }
 undo(doc){
  const root=doc.getEntity(this.entityId),e=resolveOwnedAttributeInsert(root,doc),cs=new ChangeSet('UNDO_'+this.name);
  if(e&&this.beforeSnapshot){restoreEntityState(e,this.beforeSnapshot,doc);doc.adoptEntity(e,e.definitionId);cs.addModified(e.id,e);if(e!==root){cs.addModified(root.id,root);cs.addResource('block',e.definitionId||root.attributes.blockName);}}
  this.executed=false;return cs;
 }
}
