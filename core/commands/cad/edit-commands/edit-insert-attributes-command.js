import {CadCommand} from '../cad-command.js';
import {ChangeSet,snapshotEntityState,restoreEntityState} from '../change-set.js';
/** Edit through the owning root INSERT; preserve child handles, tags and SEQEND. */
export class EditInsertAttributesCommand extends CadCommand{
 constructor(entityId,updates){super({name:'EDIT_INSERT_ATTRIBUTES',description:'Edit owned INSERT attributes'});this.entityId=entityId;this.updates={...updates};this.beforeSnapshot=null;}
 validateOperands(doc){
  const e=doc.getEntity(this.entityId);if(e?.type!=='INSERT')throw Error('INSERT root required');
  const attrs=e.attributes.attribs||[];
  for(const [tag,text] of Object.entries(this.updates)){
   if(typeof text!=='string'||/[\r\n\0]/.test(text))throw Error('Single-line attribute text required');
   if(attrs.filter(a=>String(a.attributes.tag).toUpperCase()===tag.toUpperCase()).length!==1)throw Error('Attribute tag is missing or ambiguous: '+tag);
  }
 }
 execute(doc){
  this.validate(doc);const e=doc.getEntity(this.entityId),cs=new ChangeSet(this.name);this.beforeSnapshot=snapshotEntityState(e);
  let changed=false;
  for(const [tag,text] of Object.entries(this.updates)){
   const a=e.attributes.attribs.find(a=>String(a.attributes.tag).toUpperCase()===tag.toUpperCase());
   if(a.attributes.text===text)continue;a.attributes.text=text;a.markModified();changed=true;
  }
  if(changed){e.markModified();cs.addModified(e.id,e,this.beforeSnapshot,snapshotEntityState(e));}
  this.executed=true;return cs;
 }
 undo(doc){const e=doc.getEntity(this.entityId),cs=new ChangeSet('UNDO_'+this.name);if(e&&this.beforeSnapshot){restoreEntityState(e,this.beforeSnapshot,doc);doc.adoptEntity(e,e.definitionId);cs.addModified(e.id,e);}this.executed=false;return cs;}
}
