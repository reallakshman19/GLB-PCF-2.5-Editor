// Serialize durable asynchronous edits at capture time, not just at worker
// dispatch. This prevents queued commands from capturing the same old route.
// Preview cancellation is scoped to the caller; edits are never latest-wins.
export class OrderedEngineeringMutations{
 constructor(){this.tail=Promise.resolve();this.closed=false;this.pending=0;this.epoch=0;}
 run(task,isCurrent=()=>true){
  if(this.closed)return Promise.reject(Error('Engineering session closed'));
  const epoch=this.epoch,immediate=this.pending===0;this.pending++;
  const current=()=>!this.closed&&epoch===this.epoch&&isCurrent();
  const run=async()=>current()?task(current):null;
  const result=immediate?run():this.tail.then(run,run);
  this.tail=result.then(()=>{},()=>{});
  return result.finally(()=>this.pending--);
 }
 invalidate(){this.epoch++;}
 dispose(){this.closed=true;this.invalidate();}
}
