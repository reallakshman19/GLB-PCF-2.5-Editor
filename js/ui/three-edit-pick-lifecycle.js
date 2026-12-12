// Menu continuation is explicit and scoped to the same model publication.
export function createPickReceipt(){
 let sequence=0,last=null;
 return {record(result,family){last={...result,family,sequence:++sequence};return this.read();},read(){return last?{...last,...(last.owners?{owners:[...last.owners]}:{})}:null;},clear(){last=null;}};
}
export function mayContinuePickMenu(origin,revision,current,id,hasOwner){
 return origin==='contextmenu'&&revision===current&&hasOwner(id);
}
