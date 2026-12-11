import {fixedCollectionChange,fixedCollectionPredecessor} from '../../editor/fixed-collection-change.js';
// Immutable fixed-position collection edits already carry a trusted change
// witness. Reuse it for the existing recovery writer; arbitrary reorder,
// append and deletion retain full ID reconciliation.
const orders=new WeakMap();
export function recoveryCollectionOrder(rows){
 let order=orders.get(rows);if(order)return order;
 const before=fixedCollectionPredecessor(rows);
 order=(before&&orders.get(before))||Object.freeze(rows.map(v=>v.id));
 orders.set(rows,order);return order;
}
export function visitRecoveryCollectionChanges(before,after,visit){
 if(before===after)return;
 const positions=fixedCollectionChange(before,after);
 if(positions){for(const i of positions)if(before[i]!==after[i])visit(after[i].id,before[i],after[i]);return;}
 const old=new Map(before.map(v=>[v.id,v])),next=new Map(after.map(v=>[v.id,v]));
 for(const [id,v] of next)if(old.get(id)!==v)visit(id,old.get(id),v);
 for(const id of old.keys())if(!next.has(id))visit(id,old.get(id),null);
}
