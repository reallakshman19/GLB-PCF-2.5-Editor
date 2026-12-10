// Drop only stale entries still owned by this queue. Newer replacements for
// the same identity remain scheduled. No geometry is published or fabricated.
export function pruneStaleFittingEntries(pending,isCurrent){
 let count=0;for(const [id,entry] of pending){if(!isCurrent(entry)&&pending.get(id)===entry){pending.delete(id);count++;}}return count;
}

// Select only the next batch; stale entries are discarded as encountered.
// Avoid walking the entire pending map for every small worker batch.
export function takeCurrentFittingEntries(pending,isCurrent,limit){
 const entries=[];if(!(limit>0))return entries;
 for(const [id,entry] of pending){
  if(!isCurrent(entry)){if(pending.get(id)===entry)pending.delete(id);continue;}
  entries.push(entry);if(entries.length>=limit)break;
 }
 return entries;
}
