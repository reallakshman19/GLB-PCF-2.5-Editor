// Drop only stale entries still owned by this queue. Newer replacements for
// the same identity remain scheduled. No geometry is published or fabricated.
export function pruneStaleFittingEntries(pending,isCurrent){
 let count=0;for(const [id,entry] of pending){if(!isCurrent(entry)&&pending.get(id)===entry){pending.delete(id);count++;}}return count;
}
